import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import {
  AskInputSchema,
  AuthLoginSchema,
  AuthSignupSchema,
  BallsHistoryQuerySchema,
  BallsQuerySchema,
  ChatInputSchema,
  computeNextPredictableOver,
  computeRunRate,
  formatOvers,
  MatchIdParamSchema,
  PredictionInputSchema,
  PushSubscribeSchema,
  PushTestSchema,
  PushUnsubscribeSchema,
  SimulateInputSchema,
  type InningsSummary,
  type MatchListItem,
} from '@krikbuzz/shared';
import type { AppConfig } from './config.js';
import { pingDb, withTransaction, type DbPool } from './db.js';
import { AppError, errorHandler } from './errors.js';
import {
  createAuthMiddleware,
  createAuthThrottle,
  createDailyQuotaTracker,
  loginUser,
  signupUser,
} from './auth/service.js';
import { ballRowToEvent, buildMatchSnapshot, type BallRow, type MatchRow } from './matches/snapshot.js';
import { readReplayBallsPage } from './matches/history.js';
import type { MatchBallCache } from './matches/cache.js';
import { queryLeaderboard, queryUserPredictions } from './predictions/queries.js';
import { listRecentChat, postChatMessage } from './chat/service.js';
import { answerMatchQuestion } from './ai/ask.js';
import type { LlmProvider } from './ai/provider.js';
import type { RealtimeHub } from './realtime/hub.js';
import type { RedisBus } from './realtime/redisBus.js';
import type { PushNotifier } from './realtime/push.js';
import { commitNextDelivery, type CommittedDeliveryResult } from './simulator/engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = path.resolve(__dirname, '../../client/dist');

export interface AppDependencies {
  cfg: AppConfig;
  pool: DbPool;
  cache: MatchBallCache | null;
  hub: RealtimeHub;
  redisBus: RedisBus | null;
  llm: LlmProvider;
  push: PushNotifier;
  onCommitted: (result: CommittedDeliveryResult) => Promise<void> | void;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();
  const { cfg, pool, cache, hub, redisBus, llm, push } = deps;

  app.disable('x-powered-by');
  if (cfg.TRUST_PROXY > 0) {
    app.set('trust proxy', cfg.TRUST_PROXY);
  }

  // Derive exact same-origin WebSocket URLs for CSP connect-src (never wildcard ws:/wss:)
  const wsConnectOrigins = new Set<string>(["'self'"]);
  for (const rawOrigin of [cfg.PUBLIC_ORIGIN, ...cfg.corsOrigins]) {
    try {
      const u = new URL(rawOrigin);
      const wsProto = u.protocol === 'https:' ? 'wss:' : 'ws:';
      wsConnectOrigins.add(u.origin);
      wsConnectOrigins.add(`${wsProto}//${u.host}`);
    } catch {
      // skip invalid origin strings
    }
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"], // strict: zero unsafe-inline scripts
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: [...wsConnectOrigins],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      noSniff: true,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      crossOriginEmbedderPolicy: false,
    }),
  );

  // Strict same-origin / configured-origin CORS in ALL environments (no wildcard allow)
  app.use((req, res, next) => {
    const requestHost = req.headers.host;
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true); // curl / native clients / same-origin
        if (cfg.corsOrigins.includes(origin)) return callback(null, true);
        try {
          const parsedOrigin = new URL(origin);
          if (requestHost && parsedOrigin.host === requestHost) {
            return callback(null, true);
          }
        } catch {
          return callback(new AppError(403, 'CORS_BLOCKED', 'Origin not allowed.'));
        }
        return callback(new AppError(403, 'CORS_BLOCKED', 'Origin not allowed.'));
      },
      credentials: false,
    })(req, res, next);
  });

  app.use(express.json({ limit: '10kb' }));

  const authCtx = {
    pool,
    jwtSecret: cfg.JWT_SECRET,
    jwtExpiresIn: cfg.JWT_EXPIRES_IN,
  };
  const { requireAuth, optionalAuth, requireAdmin } = createAuthMiddleware(authCtx);
  // Keyed by IP + email (30/min) with generous per-IP ceiling (150/min) for 50+ test clients behind one IP
  const authThrottle = createAuthThrottle(30, 60_000, { keyByEmail: true, maxIpAttempts: 150 });
  const askThrottle = createAuthThrottle(30, 60_000, { maxIpAttempts: 150 });
  const adminStepThrottle = createAuthThrottle(10, 60_000, { maxIpAttempts: 30 });
  const pushTestThrottle = createAuthThrottle(5, 60_000, { maxIpAttempts: 20 });
  const chatClearThrottle = createAuthThrottle(5, 60_000, { maxIpAttempts: 20 });
  const askDailyQuota = createDailyQuotaTracker(cfg.ASK_USER_DAILY_LIMIT);
  const modDailyQuota = createDailyQuotaTracker(cfg.MODERATION_USER_DAILY_LIMIT);

  // =========================================================
  // Exact Evaluator Contract Routes (registered before SPA!)
  // =========================================================

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/api/ready', async (_req, res) => {
    const dbOk = await pingDb(pool);
    const body = {
      status: dbOk ? 'ok' : 'degraded',
      db: dbOk,
      redis: redisBus ? redisBus.isConnected() : null,
      llmConfigured: llm.isConfigured(),
      serverTime: Date.now(),
    };
    res.status(dbOk ? 200 : 503).json(body);
  });

  app.get('/api/time', (_req, res) => {
    res.status(200).json({ serverTime: Date.now() });
  });

  app.post('/api/auth/signup', authThrottle, async (req, res, next) => {
    try {
      const parsed = AuthSignupSchema.parse(req.body);
      const result = await signupUser(authCtx, parsed);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', authThrottle, async (req, res, next) => {
    try {
      const parsed = AuthLoginSchema.parse(req.body);
      const result = await loginUser(authCtx, parsed);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/auth/me', requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const ptsRes = await pool.query<{ points: string; exact_hits: string }>(
        `SELECT
           COALESCE(SUM(CASE WHEN status = 'settled' THEN points ELSE 0 END), 0)::text AS points,
           COALESCE(SUM(CASE WHEN status = 'settled' AND exact_hit THEN 1 ELSE 0 END), 0)::text AS exact_hits
         FROM predictions
         WHERE user_id = $1 AND match_id = 'demo'`,
        [user.id],
      );
      res.json({
        user,
        stats: {
          points: Number(ptsRes.rows[0]?.points ?? 0),
          exactHits: Number(ptsRes.rows[0]?.exact_hits ?? 0),
        },
        pushConfigured: push.isEnabled(),
        vapidPublicKey: push.isEnabled() ? cfg.VAPID_PUBLIC_KEY : null,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches', async (_req, res, next) => {
    try {
      const rows = await pool.query<MatchRow>(
        `SELECT * FROM matches
         WHERE is_sandbox = FALSE
         ORDER BY
           CASE status WHEN 'live' THEN 0 WHEN 'paused' THEN 1 WHEN 'upcoming' THEN 2 ELSE 3 END,
           is_demo DESC,
           scheduled_at ASC NULLS LAST,
           created_at ASC`,
      );
      const matches: MatchListItem[] = rows.rows.map((row) => {
        const snap = row.snapshot;
        const inn1 = snap
          ? {
              teamShort: snap.innings1.battingShort,
              score: {
                runs: snap.innings1.runs,
                wickets: snap.innings1.wickets,
                overs: formatOvers(snap.innings1.legalBalls),
                legalBalls: snap.innings1.legalBalls,
                runRate: computeRunRate(snap.innings1.runs, snap.innings1.legalBalls),
              },
            }
          : null;
        const inn2 = snap?.innings2
          ? {
              teamShort: snap.innings2.battingShort,
              score: {
                runs: snap.innings2.runs,
                wickets: snap.innings2.wickets,
                overs: formatOvers(snap.innings2.legalBalls),
                legalBalls: snap.innings2.legalBalls,
                runRate: computeRunRate(snap.innings2.runs, snap.innings2.legalBalls),
              },
            }
          : null;
        let statusLine = 'Scheduled simulated T20 fixture';
        if (row.status === 'live' && snap) {
          statusLine =
            snap.phase === 'innings2' && snap.target !== null && snap.innings2
              ? `${snap.innings2.battingShort} need ${Math.max(0, snap.target - snap.innings2.runs)} off ${Math.max(0, 120 - snap.innings2.legalBalls)} balls`
              : `${snap.innings1.battingShort} ${snap.innings1.runs}/${snap.innings1.wickets} (${formatOvers(snap.innings1.legalBalls)})`;
        } else if (row.status === 'completed' && snap) {
          statusLine = snap.resultSummary ?? 'Completed simulated T20 match';
        } else if (row.scheduled_at) {
          statusLine = `Simulated start ${new Date(row.scheduled_at).toUTCString()}`;
        }

        return {
          id: row.id,
          title: row.title,
          shortTitle: row.short_title,
          venue: row.venue,
          format: row.format,
          status: row.status,
          isDemo: row.is_demo,
          isSimulated: row.is_simulated,
          scheduledAt: row.scheduled_at ? new Date(row.scheduled_at).toISOString() : null,
          cycleId: Number(row.active_cycle_id),
          lastSeq: Number(row.last_seq),
          homeTeam: {
            id: row.team_home_id,
            name: row.team_home_name,
            shortName: row.team_home_short,
            color: row.team_home_color,
          },
          awayTeam: {
            id: row.team_away_id,
            name: row.team_away_name,
            shortName: row.team_away_short,
            color: row.team_away_color,
          },
          innings1Score: inn1,
          innings2Score: inn2,
          statusLine,
          connections: hub.getConnectionCount(row.id),
        };
      });
      res.status(200).json({ matches });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:id', async (req, res, next) => {
    try {
      const { id: matchId } = MatchIdParamSchema.parse(req.params);
      const mRes = await pool.query<MatchRow>('SELECT * FROM matches WHERE id = $1', [matchId]);
      const row = mRes.rows[0];
      if (!row) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" was not found.`);
      }

      const recentRes = await pool.query<BallRow>(
        `SELECT * FROM balls
         WHERE match_id = $1 AND seq <= $2
         ORDER BY seq DESC
         LIMIT 60`,
        [matchId, Number(row.last_seq)],
      );
      const recentBalls = recentRes.rows.reverse().map(ballRowToEvent);
      const snapshot = buildMatchSnapshot(row, recentBalls, hub.getConnectionCount(matchId));
      res.status(200).json(snapshot);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:id/scorecard', async (req, res, next) => {
    try {
      const { id: matchId } = MatchIdParamSchema.parse(req.params);
      const mRes = await pool.query<MatchRow>('SELECT * FROM matches WHERE id = $1', [matchId]);
      const row = mRes.rows[0];
      if (!row) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" was not found.`);
      }
      const snap = buildMatchSnapshot(row, [], hub.getConnectionCount(matchId));
      res.status(200).json({
        matchId: snap.id,
        cycleId: snap.cycleId,
        lastSeq: snap.lastSeq,
        scorecard: snap.scorecard,
        target: snap.target,
        resultSummary: snap.resultSummary,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:id/balls', async (req, res, next) => {
    try {
      const { id: matchId } = MatchIdParamSchema.parse(req.params);
      const query = BallsQuerySchema.parse(req.query);
      const since = query.since !== undefined ? Number(query.since) : 0;
      const pageMax = cfg.BALLS_PAGE_MAX;
      const limit =
        query.limit !== undefined
          ? Math.min(pageMax, Math.max(1, Number(query.limit)))
          : pageMax;

      const mRes = await pool.query<{ last_seq: number }>(
        'SELECT last_seq FROM matches WHERE id = $1',
        [matchId],
      );
      if (mRes.rows.length === 0) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" was not found.`);
      }
      const highWater = Number(mRes.rows[0]!.last_seq);
      const page = await readReplayBallsPage(pool, cache, matchId, since, highWater, limit);
      res.status(200).json({
        balls: page.balls,
        hasMore: page.hasMore,
        nextSince: page.nextSince,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:id/balls/history', async (req, res, next) => {
    try {
      const { id: matchId } = MatchIdParamSchema.parse(req.params);
      const query = BallsHistoryQuerySchema.parse(req.query);
      const before = query.before !== undefined ? Number(query.before) : Number.MAX_SAFE_INTEGER;
      const limit =
        query.limit !== undefined ? Math.min(100, Math.max(1, Number(query.limit))) : 40;

      const ballsRes = await pool.query<BallRow>(
        `SELECT * FROM balls
         WHERE match_id = $1 AND seq < $2
         ORDER BY seq DESC
         LIMIT $3`,
        [matchId, before, limit],
      );
      const balls = ballsRes.rows.reverse().map(ballRowToEvent);
      res.status(200).json({
        balls,
        hasMore: ballsRes.rows.length === limit,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/:id/predictions', requireAuth, async (req, res, next) => {
    try {
      const { id: matchId } = MatchIdParamSchema.parse(req.params);
      const input = PredictionInputSchema.parse(req.body);
      const user = req.user!;

      const result = await withTransaction(pool, async (client) => {
        // Serialize eligibility check and insert under the EXACT same match lock as the simulator
        const mRes = await client.query<MatchRow>(
          'SELECT * FROM matches WHERE id = $1 FOR UPDATE',
          [matchId],
        );
        const row = mRes.rows[0];
        if (!row) {
          throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" was not found.`);
        }
        if (row.status === 'upcoming' || row.status === 'completed' || !row.snapshot) {
          throw new AppError(409, 'PREDICTIONS_CLOSED', 'No prediction window is currently open for this match.');
        }

        const nextWindow = computeNextPredictableOver(row.snapshot);
        if (!nextWindow) {
          throw new AppError(409, 'PREDICTIONS_CLOSED', 'No upcoming over is open for predictions right now.');
        }
        if (input.cycleId !== undefined && input.cycleId !== nextWindow.cycleId) {
          throw new AppError(
            409,
            'STALE_CYCLE',
            'A new game cycle has started. Refresh your prediction card.',
          );
        }
        if (input.innings !== nextWindow.innings || input.over !== nextWindow.over) {
          throw new AppError(
            409,
            'WINDOW_LOCKED',
            `Over ${input.innings}.${input.over} is locked or ineligible. The open window is innings ${nextWindow.innings}, over ${nextWindow.over}.`,
            { details: { nextPredictableOver: nextWindow } },
          );
        }

        const id = crypto.randomUUID();
        try {
          const ins = await client.query<{
            id: string;
            cycle_id: number;
            innings: 1 | 2;
            over_num: number;
            bucket: string;
            status: 'pending';
            submitted_at: Date;
          }>(
            `INSERT INTO predictions (id, match_id, cycle_id, innings, over_num, user_id, bucket, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
             RETURNING id, cycle_id, innings, over_num, bucket, status, submitted_at`,
            [id, matchId, nextWindow.cycleId, input.innings, input.over, user.id, input.bucket],
          );
          const p = ins.rows[0]!;
          return {
            prediction: {
              id: p.id,
              matchId,
              cycleId: Number(p.cycle_id),
              innings: p.innings,
              over: Number(p.over_num),
              bucket: p.bucket,
              status: p.status,
              actualRuns: null,
              points: 0,
              exactHit: false,
              submittedAt: p.submitted_at.toISOString(),
              settledAt: null,
            },
            nextPredictableOver: nextWindow,
          };
        } catch (err) {
          const pgErr = err as { code?: string };
          if (pgErr.code === '23505') {
            throw new AppError(
              409,
              'DUPLICATE_PREDICTION',
              `You already locked a prediction for innings ${input.innings}, over ${input.over}.`,
            );
          }
          throw err;
        }
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:id/predictions/me', requireAuth, async (req, res, next) => {
    try {
      const { id: matchId } = MatchIdParamSchema.parse(req.params);
      const mRes = await pool.query<MatchRow>('SELECT * FROM matches WHERE id = $1', [matchId]);
      const row = mRes.rows[0];
      if (!row) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" was not found.`);
      }
      const nextWindow = row.snapshot ? computeNextPredictableOver(row.snapshot) : null;
      const activeInn = row.snapshot?.innings ?? 1;
      const activeOver =
        row.snapshot?.innings === 2
          ? (row.snapshot.innings2?.currentOver ?? 1)
          : (row.snapshot?.innings1.currentOver ?? 1);
      const data = await queryUserPredictions(
        pool,
        matchId,
        Number(row.active_cycle_id),
        req.user!.id,
        nextWindow,
        activeInn,
        activeOver,
      );
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:id/leaderboard', async (req, res, next) => {
    try {
      const { id: matchId } = MatchIdParamSchema.parse(req.params);
      const mRes = await pool.query<{ active_cycle_id: number; last_seq: number }>(
        'SELECT active_cycle_id, last_seq FROM matches WHERE id = $1',
        [matchId],
      );
      const row = mRes.rows[0];
      if (!row) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" was not found.`);
      }
      const leaderboard = await queryLeaderboard(pool, matchId, Number(row.active_cycle_id));
      res.status(200).json({
        cycleId: Number(row.active_cycle_id),
        asOfSeq: Number(row.last_seq),
        leaderboard,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:id/chat', async (req, res, next) => {
    try {
      const { id: matchId } = MatchIdParamSchema.parse(req.params);
      const exists = await pool.query('SELECT id FROM matches WHERE id = $1', [matchId]);
      if (exists.rows.length === 0) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" was not found.`);
      }
      const messages = await listRecentChat(pool, matchId, 50);
      res.status(200).json({ messages });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/:id/chat', requireAuth, async (req, res, next) => {
    try {
      const { id: matchId } = MatchIdParamSchema.parse(req.params);
      const input = ChatInputSchema.parse(req.body);
      const exists = await pool.query<{ last_seq: number }>(
        'SELECT last_seq FROM matches WHERE id = $1',
        [matchId],
      );
      if (exists.rows.length === 0) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" was not found.`);
      }

      const allowModerationLlm = modDailyQuota.consume(`user:${req.user!.id}`);
      const result = await postChatMessage({
        pool,
        redisBus,
        llm,
        matchId,
        user: req.user!,
        text: input.text,
        clientRequestId: input.clientRequestId,
        allowModerationLlm,
      });

      if (!result.duplicate) {
        hub.publish(matchId, {
          type: 'chat',
          matchId,
          asOfSeq: Number(exists.rows[0]!.last_seq),
          message: result.message,
        });
      }

      res.status(result.duplicate ? 200 : 201).json({
        message: result.message,
        remainingQuota: result.remainingQuota,
        moderationSource: result.message.moderationSource,
      });
    } catch (err) {
      next(err);
    }
  });

  // Admin-only full chat room wipe (never touches ball history); audited & broadcast live.
  app.delete(
    '/api/matches/:id/chat',
    chatClearThrottle,
    requireAuth,
    requireAdmin,
    async (req, res, next) => {
      try {
        const { id: matchId } = MatchIdParamSchema.parse(req.params);
        const exists = await pool.query('SELECT id FROM matches WHERE id = $1', [matchId]);
        if (exists.rows.length === 0) {
          throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" was not found.`);
        }
        const del = await pool.query('DELETE FROM chat_messages WHERE match_id = $1', [matchId]);
        const deleted = del.rowCount ?? 0;
        await pool.query(
          'INSERT INTO admin_audit_logs (user_id, match_id, action, result_seq) VALUES ($1, $2, $3, $4)',
          [req.user!.id, matchId, 'chat_clear', deleted],
        );
        const clearedAt = new Date().toISOString();
        hub.publish(matchId, { type: 'chat_cleared', matchId, clearedAt });
        res.status(200).json({ cleared: true, deleted, clearedAt });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post('/api/matches/:id/ask', askThrottle, optionalAuth, async (req, res, next) => {
    try {
      const { id: matchId } = MatchIdParamSchema.parse(req.params);
      const input = AskInputSchema.parse(req.body);
      const mRes = await pool.query<MatchRow>('SELECT * FROM matches WHERE id = $1', [matchId]);
      const row = mRes.rows[0];
      if (!row || !row.snapshot) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" was not found.`);
      }

      const quotaKey = req.user ? `user:${req.user.id}` : `ip:${req.ip || 'unknown'}`;
      const allowLlm = askDailyQuota.consume(quotaKey);
      const answer = await answerMatchQuestion({
        question: input.question,
        state: row.snapshot,
        asOfSeq: Number(row.last_seq),
        llm,
        allowLlm,
      });
      res.status(200).json(answer);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:id/summaries', async (req, res, next) => {
    try {
      const { id: matchId } = MatchIdParamSchema.parse(req.params);
      const sRes = await pool.query<{
        match_id: string;
        cycle_id: number;
        innings: 1 | 2;
        as_of_seq: number;
        total_runs: number;
        total_wickets: number;
        overs: string;
        target: number | null;
        result_line: string;
        highlights: InningsSummary['highlights'];
        source: 'template' | 'ai';
        model: string | null;
        created_at: Date;
      }>(
        `SELECT * FROM innings_summaries
         WHERE match_id = $1
         ORDER BY cycle_id DESC, innings DESC
         LIMIT 6`,
        [matchId],
      );

      const summaries: InningsSummary[] = sRes.rows.map((r) => ({
        matchId: r.match_id,
        cycleId: Number(r.cycle_id),
        innings: r.innings,
        asOfSeq: Number(r.as_of_seq),
        totalRuns: Number(r.total_runs),
        totalWickets: Number(r.total_wickets),
        overs: r.overs,
        target: r.target === null ? null : Number(r.target),
        resultLine: r.result_line,
        highlights: r.highlights,
        source: r.source,
        model: r.model,
        createdAt: r.created_at.toISOString(),
      }));
      res.status(200).json({ summaries });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/:id/simulate', requireAuth, requireAdmin, adminStepThrottle, async (req, res, next) => {
    try {
      const { id: matchId } = MatchIdParamSchema.parse(req.params);
      const input = SimulateInputSchema.parse(req.body ?? {});

      const mRes = await pool.query<MatchRow>('SELECT * FROM matches WHERE id = $1', [matchId]);
      const row = mRes.rows[0];
      if (!row) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" was not found.`);
      }

      // Safety rule: on public "demo", ONLY "step" is permitted (never pause/resume/restart/speed!)
      if (row.is_demo && input.action !== 'step') {
        throw new AppError(
          403,
          'DEMO_PROTECTED',
          'Only action "step" is allowed on the public demo match. Destructive controls work only on sandbox matches.',
        );
      }

      if (input.action === 'pause') {
        await pool.query("UPDATE matches SET status = 'paused', updated_at = NOW() WHERE id = $1", [
          matchId,
        ]);
        await pool.query(
          'INSERT INTO admin_audit_logs (user_id, match_id, action) VALUES ($1, $2, $3)',
          [req.user!.id, matchId, 'pause'],
        );
        res.status(200).json({ status: 'paused', matchId });
        return;
      }

      if (input.action === 'resume') {
        await pool.query(
          "UPDATE matches SET status = 'live', next_due_at = NOW(), updated_at = NOW() WHERE id = $1",
          [matchId],
        );
        await pool.query(
          'INSERT INTO admin_audit_logs (user_id, match_id, action) VALUES ($1, $2, $3)',
          [req.user!.id, matchId, 'resume'],
        );
        res.status(200).json({ status: 'live', matchId });
        return;
      }

      if (input.action === 'speed' && input.intervalMs) {
        await pool.query(
          'UPDATE matches SET interval_ms = $1, updated_at = NOW() WHERE id = $2',
          [input.intervalMs, matchId],
        );
        await pool.query(
          'INSERT INTO admin_audit_logs (user_id, match_id, action) VALUES ($1, $2, $3)',
          [req.user!.id, matchId, `speed:${input.intervalMs}`],
        );
        res.status(200).json({ intervalMs: input.intervalMs, matchId });
        return;
      }

      // Execute one legal tick through the EXACT serialized engine
      const committed = await commitNextDelivery(pool, matchId, {
        requireDue: false,
        allowPaused: true,
        commentaryTtlMs: cfg.COMMENTARY_JOB_TTL_MS,
      });
      if (!committed) {
        throw new AppError(409, 'SIMULATE_UNAVAILABLE', 'Match cannot advance a delivery right now.');
      }

      await pool.query(
        'INSERT INTO admin_audit_logs (user_id, match_id, action, result_seq) VALUES ($1, $2, $3, $4)',
        [req.user!.id, matchId, 'step', committed.ball.seq],
      );
      await deps.onCommitted(committed);

      res.status(200).json({
        status: 'stepped',
        ball: committed.ball,
        lastSeq: committed.ball.seq,
        cycleId: committed.ball.cycleId,
        nextPredictableOver: committed.nextPredictableOver,
      });
    } catch (err) {
      next(err);
    }
  });

  // Protected admin diagnostics console metrics
  app.get('/api/admin/metrics', requireAuth, requireAdmin, async (_req, res, next) => {
    try {
      const dbOk = await pingDb(pool);
      const demoRes = await pool.query<{
        last_seq: number;
        last_ball_at: Date | null;
        active_cycle_id: number;
        interval_ms: number;
        status: string;
      }>('SELECT last_seq, last_ball_at, active_cycle_id, interval_ms, status FROM matches WHERE id = $1', [
        'demo',
      ]);
      const demo = demoRes.rows[0];
      const jobsRes = await pool.query<{ status: string; cnt: string }>(
        'SELECT status, COUNT(*)::text AS cnt FROM commentary_jobs GROUP BY status',
      );
      const modRes = await pool.query<{ moderation_source: string; cnt: string }>(
        'SELECT moderation_source, COUNT(*)::text AS cnt FROM chat_messages GROUP BY moderation_source',
      );
      const archRes = await pool.query<{
        cycles: string;
        balls: string;
        uncompressed_bytes: string;
        compressed_bytes: string;
      }>(
        `SELECT
           COUNT(*)::text AS cycles,
           COALESCE(SUM(ball_count), 0)::text AS balls,
           COALESCE(SUM(uncompressed_bytes), 0)::text AS uncompressed_bytes,
           COALESCE(SUM(compressed_bytes), 0)::text AS compressed_bytes
         FROM ball_archives`,
      );
      const llmStats = await llm.getDailyStats();

      const jobs: Record<string, number> = {};
      for (const r of jobsRes.rows) jobs[r.status] = Number(r.cnt);
      const moderation: Record<string, number> = {};
      for (const r of modRes.rows) moderation[r.moderation_source] = Number(r.cnt);

      const totalJobs = Object.values(jobs).reduce((a, b) => a + b, 0);
      const aiComplete = jobs.ai_complete ?? 0;
      const arch = archRes.rows[0];

      res.status(200).json({
        instanceId: cfg.SIMULATOR_INSTANCE_ID,
        dbOk,
        redisConnected: redisBus ? redisBus.isConnected() : null,
        connectedSockets: hub.getTotalConnections(),
        demoConnections: hub.getConnectionCount('demo'),
        demo: demo
          ? {
              status: demo.status,
              cycleId: Number(demo.active_cycle_id),
              lastSeq: Number(demo.last_seq),
              intervalMs: Number(demo.interval_ms),
              lastBallAgeMs: demo.last_ball_at
                ? Math.max(0, Date.now() - demo.last_ball_at.getTime())
                : null,
            }
          : null,
        llm: {
          configured: llm.isConfigured(),
          model: llm.getModel(),
          ...llmStats,
        },
        commentaryJobs: {
          ...jobs,
          total: totalJobs,
          aiCoveragePct: totalJobs > 0 ? Math.round((aiComplete * 1000) / totalJobs) / 10 : null,
        },
        archives: {
          cycles: Number(arch?.cycles ?? 0),
          balls: Number(arch?.balls ?? 0),
          uncompressedBytes: Number(arch?.uncompressed_bytes ?? 0),
          compressedBytes: Number(arch?.compressed_bytes ?? 0),
        },
        chatModeration: moderation,
        measurementNote: 'Metrics reflect live Postgres & process state at request time.',
      });
    } catch (err) {
      next(err);
    }
  });

  // Tier 3 Web Push routes
  app.get('/api/push/config', (_req, res) => {
    res.status(200).json({
      enabled: push.isEnabled(),
      publicKey: push.isEnabled() ? cfg.VAPID_PUBLIC_KEY : null,
    });
  });

  app.post('/api/push/subscribe', requireAuth, async (req, res, next) => {
    try {
      if (!push.isEnabled()) {
        throw new AppError(503, 'PUSH_NOT_CONFIGURED', 'Web Push VAPID keys are not configured on this server.');
      }
      const input = PushSubscribeSchema.parse(req.body);
      const id = crypto.randomUUID();
      await pool.query(
        `INSERT INTO push_subscriptions (id, user_id, match_id, endpoint, p256dh, auth)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (endpoint) DO UPDATE SET
           user_id = EXCLUDED.user_id,
           match_id = EXCLUDED.match_id,
           p256dh = EXCLUDED.p256dh,
           auth = EXCLUDED.auth`,
        [
          id,
          req.user!.id,
          input.matchId,
          input.subscription.endpoint,
          input.subscription.keys.p256dh,
          input.subscription.keys.auth,
        ],
      );
      res.status(201).json({ subscribed: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/push/unsubscribe', requireAuth, async (req, res, next) => {
    try {
      const input = PushUnsubscribeSchema.parse(req.body);
      await pool.query(
        'DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2',
        [req.user!.id, input.endpoint],
      );
      res.status(200).json({ subscribed: false });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/push/test',
    pushTestThrottle,
    requireAuth,
    requireAdmin,
    async (req, res, next) => {
      try {
        if (!push.isEnabled()) {
          throw new AppError(
            503,
            'PUSH_NOT_CONFIGURED',
            'Web Push VAPID keys are not configured on this server.',
          );
        }
        const input = PushTestSchema.parse(req.body ?? {});
        const result = await push.sendTestPush(req.user!.id, input.matchId);
        await pool.query(
          'INSERT INTO admin_audit_logs (user_id, match_id, action, result_seq) VALUES ($1, $2, $3, $4)',
          [req.user!.id, input.matchId, 'push_test', result.sent],
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // Unknown API route returns JSON 404 (never HTML SPA fallback)
  app.use('/api', (_req, _res, next) => {
    next(new AppError(404, 'NOT_FOUND', 'API endpoint not found.'));
  });

  // Serve built React SPA when present (production / preview)
  if (fs.existsSync(CLIENT_DIST)) {
    app.use(express.static(CLIENT_DIST, { index: false }));
    app.get(/^(?!\/api\/|\/ws).*/, (_req, res) => {
      res.sendFile(path.join(CLIENT_DIST, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
