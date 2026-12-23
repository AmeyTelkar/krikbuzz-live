import http from 'node:http';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { logger } from './logger.js';
import { runMigrations } from './migrate.js';
import { runSeed } from './seed.js';
import { LlmProvider } from './ai/provider.js';
import { CommentaryWorker } from './ai/commentary.js';
import { MatchBallCache } from './matches/cache.js';
import { ballRowToEvent, type BallRow } from './matches/snapshot.js';
import { RealtimeHub } from './realtime/hub.js';
import { RedisBus } from './realtime/redisBus.js';
import { PushNotifier } from './realtime/push.js';
import { MatchScheduler } from './simulator/scheduler.js';
import type { CommittedDeliveryResult } from './simulator/engine.js';

async function warmBallCache(
  pool: ReturnType<typeof createPool>,
  cache: MatchBallCache,
  matchId: string,
  keepHotGames: number,
): Promise<void> {
  const cyclesRes = await pool.query<{ cycle_id: number }>(
    `SELECT cycle_id
     FROM match_cycles
     WHERE match_id = $1
     ORDER BY cycle_id DESC
     LIMIT $2`,
    [matchId, keepHotGames + 1],
  );
  for (const row of cyclesRes.rows.reverse()) {
    const cycleId = Number(row.cycle_id);
    const ballsRes = await pool.query<BallRow>(
      `SELECT * FROM balls
       WHERE match_id = $1 AND cycle_id = $2
       ORDER BY seq ASC`,
      [matchId, cycleId],
    );
    if (ballsRes.rows.length > 0) {
      cache.seedCycle(matchId, cycleId, ballsRes.rows.map(ballRowToEvent));
    }
  }
}

async function bootstrap(): Promise<void> {
  const cfg = loadConfig();
  const pool = createPool(cfg.DATABASE_URL, cfg.PG_POOL_MAX, {
    mode: cfg.PG_SSL,
    rejectUnauthorized: cfg.PG_SSL_REJECT_UNAUTHORIZED,
  });

  // 1. Run idempotent SQL migrations (advisory-locked across concurrent nodes)
  const applied = await runMigrations(pool);
  logger.info({ applied }, 'Migrations verified');

  // 2. Seed demo match, simulated completed fixtures, upcoming fixtures, and disposable users
  await runSeed(pool, cfg);

  // 3. Warm hot in-memory ball cache (active game + last 5 completed games)
  const cache = new MatchBallCache(cfg.ARCHIVE_KEEP_HOT_GAMES + 1);
  await warmBallCache(pool, cache, 'demo', cfg.ARCHIVE_KEEP_HOT_GAMES).catch((err) => {
    logger.warn({ err }, 'Initial ball cache warm skipped');
  });

  // 4. Optional Redis pub/sub bus (for G1 two-instance scale mode)
  let redisBus: RedisBus | null = null;
  if (cfg.REDIS_URL.trim().length > 0) {
    redisBus = new RedisBus(cfg.REDIS_URL, cfg.SIMULATOR_INSTANCE_ID);
  }

  const hub = new RealtimeHub({
    pool,
    cache,
    redisBus,
    corsOrigins: cfg.corsOrigins,
    isProduction: cfg.NODE_ENV === 'production',
    trustProxy: cfg.TRUST_PROXY,
    maxConnectionsPerIp: cfg.WS_MAX_CONNECTIONS_PER_IP,
    heartbeatMs: cfg.WS_HEARTBEAT_MS,
    maxBufferedBytes: cfg.WS_MAX_BUFFERED_BYTES,
  });

  if (redisBus) {
    try {
      await redisBus.connect((msg) => {
        if (msg.event.type === 'ball') {
          cache.appendBall(msg.event);
        } else if (msg.event.type === 'commentary') {
          cache.patchCommentary(
            msg.matchId,
            msg.event.ballSeq,
            msg.event.commentary,
            msg.event.commentarySource,
          );
        }
        hub.publish(msg.matchId, msg.event, false);
      });
    } catch (err) {
      logger.warn({ err }, 'Redis connection failed — continuing in single-instance mode');
      redisBus = null;
    }
  }

  const llm = new LlmProvider(pool, {
    baseUrl: cfg.LLM_BASE_URL,
    apiKey: cfg.LLM_API_KEY,
    model: cfg.LLM_MODEL,
    dailyBudget: cfg.LLM_DAILY_BUDGET,
    commentaryDailyBudget: cfg.LLM_COMMENTARY_DAILY_BUDGET,
    reservedDailyBudget: cfg.LLM_RESERVED_DAILY_BUDGET,
    timeoutMs: cfg.LLM_TIMEOUT_MS,
  });

  const push = new PushNotifier(pool, {
    publicKey: cfg.VAPID_PUBLIC_KEY,
    privateKey: cfg.VAPID_PRIVATE_KEY,
    subject: cfg.VAPID_SUBJECT,
  });

  const onCommitted = async (committed: CommittedDeliveryResult): Promise<void> => {
    // 1. Update hot cache + immediately broadcast committed ball (never wait for AI or push!)
    cache.appendBall(committed.ball);
    hub.publish(committed.matchId, committed.ball);

    // 2. Mark outbox event published
    void pool
      .query('UPDATE outbox_events SET published_at = NOW() WHERE dedupe_key = $1', [
        `ball:${committed.matchId}:${committed.ball.seq}`,
      ])
      .catch(() => {});

    // 3. Emit prediction state & leaderboard updates if changed
    if (committed.settledWindow || committed.cycleRotated) {
      hub.publish(committed.matchId, {
        type: 'prediction_state',
        matchId: committed.matchId,
        cycleId: committed.ball.cycleId,
        asOfSeq: committed.ball.seq,
        nextPredictableOver: committed.nextPredictableOver,
        settledWindow: committed.settledWindow,
      });
    }
    if (committed.leaderboard) {
      hub.publish(committed.matchId, {
        type: 'leaderboard',
        matchId: committed.matchId,
        cycleId: committed.ball.cycleId,
        asOfSeq: committed.ball.seq,
        leaderboard: committed.leaderboard,
      });
    }
    if (committed.inningsSummary) {
      hub.publish(committed.matchId, {
        type: 'innings_summary',
        matchId: committed.matchId,
        asOfSeq: committed.ball.seq,
        summary: committed.inningsSummary,
      });
    }

    // 4. Fire-and-forget live wicket Web Push (never blocks broadcast)
    if (committed.ball.wicket && push.isEnabled()) {
      void push.notifyWicket(committed.ball);
    }
  };

  const app = createApp({
    cfg,
    pool,
    cache,
    hub,
    redisBus,
    llm,
    push,
    onCommitted,
  });

  const server = http.createServer(app);
  hub.attach(server);

  // Durable commentary background worker (runs even with ZERO viewers, newest-first, TTL-bounded)
  const commentaryWorker = new CommentaryWorker({
    pool,
    llm,
    onPatch: (matchId, ballSeq, commentary, model) => {
      cache.patchCommentary(matchId, ballSeq, commentary, 'ai');
      hub.publish(matchId, {
        type: 'commentary',
        matchId,
        ballSeq,
        commentary,
        commentarySource: 'ai',
        model,
      });
    },
    batchMax: cfg.LLM_BATCH_MAX,
    batchWaitMs: cfg.LLM_BATCH_WAIT_MS,
  });
  commentaryWorker.start();

  // Recovery sweep for any outbox event committed before a previous crash
  const outboxTimer = setInterval(() => {
    void pool
      .query<{ id: string; match_id: string; payload: CommittedDeliveryResult['ball'] }>(
        `SELECT id, match_id, payload
         FROM outbox_events
         WHERE published_at IS NULL
           AND created_at < NOW() - interval '2 seconds'
         ORDER BY id ASC
         LIMIT 50`,
      )
      .then(async (res) => {
        for (const row of res.rows) {
          cache.appendBall(row.payload);
          hub.publish(row.match_id, row.payload);
          await pool.query('UPDATE outbox_events SET published_at = NOW() WHERE id = $1', [row.id]);
        }
      })
      .catch(() => {});
  }, 5000);
  outboxTimer.unref?.();

  let scheduler: MatchScheduler | null = null;
  if (cfg.SIMULATOR_ENABLED) {
    scheduler = new MatchScheduler({
      pool,
      matchId: 'demo',
      intervalMs: cfg.SIMULATOR_INTERVAL_MS,
      keepHotGames: cfg.ARCHIVE_KEEP_HOT_GAMES,
      commentaryTtlMs: cfg.COMMENTARY_JOB_TTL_MS,
      instanceId: cfg.SIMULATOR_INSTANCE_ID,
      onCommitted,
    });
    await scheduler.start();
  }

  server.listen(cfg.PORT, cfg.HOST, () => {
    logger.info(
      {
        port: cfg.PORT,
        host: cfg.HOST,
        env: cfg.NODE_ENV,
        simulator: cfg.SIMULATOR_ENABLED,
        llmConfigured: llm.isConfigured(),
        redis: Boolean(redisBus?.isConnected()),
      },
      'Krikbuzz Live server listening',
    );
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down gracefully');
    scheduler?.stop();
    commentaryWorker.stop();
    clearInterval(outboxTimer);
    await hub.close();
    await redisBus?.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error({ err }, 'Fatal startup failure');
  process.exit(1);
});
