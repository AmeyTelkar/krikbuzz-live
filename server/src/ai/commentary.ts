import { z } from 'zod';
import type { BallEvent } from '@krikbuzz/shared';
import type { DbPool } from '../db.js';
import { logger } from '../logger.js';
import { ballRowToEvent, type BallRow } from '../matches/snapshot.js';
import type { LlmProvider } from './provider.js';

const APPROVED_PLACEHOLDERS = new Set([
  '{batter}',
  '{bowler}',
  '{nonStriker}',
  '{runs}',
  '{batRuns}',
  '{extraRuns}',
  '{overs}',
  '{score}',
  '{wicketKind}',
  '{dismissed}',
]);

const BatchCommentaryResponseSchema = z.object({
  items: z.array(
    z.object({
      seq: z.number().int().min(1),
      template: z.string().min(6).max(200),
      eventType: z.enum([
        'dot',
        'single',
        'runs',
        'four',
        'six',
        'wide',
        'noball',
        'bye',
        'legbye',
        'wicket',
      ]),
    }),
  ),
});

function expectedEventType(ball: BallEvent): string {
  if (ball.wicket) return 'wicket';
  if (ball.extras.type === 'wide') return 'wide';
  if (ball.extras.type === 'noball') return 'noball';
  if (ball.extras.type === 'bye') return 'bye';
  if (ball.extras.type === 'legbye') return 'legbye';
  if (ball.batRuns === 6) return 'six';
  if (ball.batRuns === 4) return 'four';
  if (ball.batRuns === 0) return 'dot';
  if (ball.batRuns === 1) return 'single';
  return 'runs';
}

export function validateAndRenderTemplate(
  ball: BallEvent,
  template: string,
  eventType: string,
): string | null {
  if (eventType !== expectedEventType(ball)) return null;
  if (template.split(/\s+/).length > 26) return null;

  const placeholders = template.match(/\{[a-zA-Z0-9_]+\}/g) ?? [];
  for (const ph of placeholders) {
    if (!APPROVED_PLACEHOLDERS.has(ph)) return null;
  }

  const stripped = template.replace(/\{[a-zA-Z0-9_]+\}/g, '');
  if (/\d/.test(stripped)) return null;
  if (
    /\b(crowd|stadium roars|record|history|pitch|weather|rain|win probability|guaranteed|shot to)\b/i.test(
      stripped,
    )
  ) {
    return null;
  }

  return template
    .replaceAll('{batter}', ball.batter)
    .replaceAll('{bowler}', ball.bowler)
    .replaceAll('{nonStriker}', ball.nonStriker)
    .replaceAll('{runs}', String(ball.runs))
    .replaceAll('{batRuns}', String(ball.batRuns))
    .replaceAll('{extraRuns}', String(ball.extras.runs))
    .replaceAll('{overs}', ball.score.overs)
    .replaceAll('{score}', `${ball.score.runs}/${ball.score.wickets}`)
    .replaceAll('{wicketKind}', ball.wicket?.kind.replace('_', ' ') ?? '')
    .replaceAll('{dismissed}', ball.wicket?.player ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface CommentaryWorkerOptions {
  pool: DbPool;
  llm: LlmProvider;
  onPatch: (matchId: string, ballSeq: number, commentary: string, model: string) => void;
  batchMax: number;
  batchWaitMs: number;
}

/**
 * Durable per-ball AI commentary worker (runs even with ZERO viewers):
 * - Expires stale jobs past `expires_at` (`status = 'expired_template'`), keeping honest "template" label.
 * - Processes pending jobs NEWEST-FIRST (`ORDER BY j.seq DESC`).
 * - Batches up to `batchMax` queued deliveries into ONE structured LLM request.
 * - Uses capped exponential backoff on transient failures (2s, 4s, 8s, ... max 60s).
 * - Respects the separate `LLM_COMMENTARY_DAILY_BUDGET` lane so moderation/Ask/summaries never starve.
 * - Idempotent per `(match_id, seq)` and never blocks ball commit or broadcast.
 */
export class CommentaryWorker {
  private timer: NodeJS.Timeout | null = null;
  private stopped = true;
  private busy = false;

  constructor(private readonly opts: CommentaryWorkerOptions) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.scheduleNext(this.opts.batchWaitMs);
  }

  private scheduleNext(ms: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.flushOnce();
    }, ms);
    this.timer.unref?.();
  }

  async flushOnce(): Promise<number> {
    if (this.busy || this.stopped) return 0;
    this.busy = true;
    try {
      // 1. Expire stale jobs past TTL honestly (stays commentarySource: "template")
      await this.opts.pool.query(
        `UPDATE commentary_jobs
         SET status = 'expired_template',
             last_error = 'Job exceeded TTL before completion',
             updated_at = NOW()
         WHERE status = 'pending' AND expires_at < NOW()`,
      );

      // 2. Fetch newest pending deliveries first (NEVER viewer-gated)
      const pendingRes = await this.opts.pool.query<BallRow & { job_attempts: number }>(
        `SELECT b.*, j.attempts AS job_attempts
         FROM commentary_jobs j
         JOIN balls b ON b.match_id = j.match_id AND b.seq = j.seq
         WHERE j.status = 'pending' AND j.next_attempt_at <= NOW()
         ORDER BY j.match_id ASC, j.seq DESC
         LIMIT $1`,
        [this.opts.batchMax * 2],
      );

      if (pendingRes.rows.length === 0) return 0;

      const byMatch = new Map<string, Array<{ ball: BallEvent; attempts: number }>>();
      for (const row of pendingRes.rows) {
        const list = byMatch.get(row.match_id) ?? [];
        if (list.length < this.opts.batchMax) {
          list.push({ ball: ballRowToEvent(row), attempts: Number(row.job_attempts) });
          byMatch.set(row.match_id, list);
        }
      }

      let updated = 0;
      for (const [matchId, entries] of byMatch.entries()) {
        if (!this.opts.llm.isConfigured()) {
          for (const e of entries) {
            await this.opts.pool.query(
              `UPDATE commentary_jobs
               SET status = 'skipped_budget', last_error = 'LLM_API_KEY not configured', updated_at = NOW()
               WHERE match_id = $1 AND seq = $2`,
              [matchId, e.ball.seq],
            );
          }
          continue;
        }

        const hasBudget = await this.opts.llm.hasCommentaryBudgetHeadroom();
        if (!hasBudget) {
          for (const e of entries) {
            await this.opts.pool.query(
              `UPDATE commentary_jobs
               SET status = 'skipped_budget', last_error = 'Commentary daily budget reached', updated_at = NOW()
               WHERE match_id = $1 AND seq = $2`,
              [matchId, e.ball.seq],
            );
          }
          continue;
        }

        const balls = entries.map((e) => e.ball);
        const factPayload = balls.map((b) => ({
          seq: b.seq,
          eventType: expectedEventType(b),
          batter: b.batter,
          bowler: b.bowler,
          batRuns: b.batRuns,
          extraType: b.extras.type,
          extraRuns: b.extras.runs,
          runs: b.runs,
          wicketKind: b.wicket?.kind ?? null,
          dismissed: b.wicket?.player ?? null,
          scoreAfter: `${b.score.runs}/${b.score.wickets} (${b.score.overs})`,
        }));

        try {
          const res = await this.opts.llm.complete({
            purpose: 'commentary',
            jsonMode: true,
            maxTokens: Math.max(400, 160 * balls.length),
            temperature: 0.35,
            system: [
              'Write one crisp, factual cricket commentary line per delivery (max 22 words each).',
              'Use ONLY these placeholders instead of raw names or numbers: {batter}, {bowler}, {nonStriker}, {runs}, {batRuns}, {extraRuns}, {overs}, {score}, {wicketKind}, {dismissed}.',
              'Never write raw digits. Never mention weather, pitch, crowd, shot direction, or records.',
              'Reply ONLY with JSON: {"items":[{"seq":number,"eventType":string,"template":string}]}.',
            ].join(' '),
            user: JSON.stringify({ deliveries: factPayload }),
          });

          const parsed = BatchCommentaryResponseSchema.safeParse(JSON.parse(res.content));
          const bySeq = new Map<number, BallEvent>(balls.map((b) => [b.seq, b]));
          const handled = new Set<number>();

          if (parsed.success) {
            for (const item of parsed.data.items) {
              const ball = bySeq.get(item.seq);
              if (!ball) continue;
              const rendered = validateAndRenderTemplate(ball, item.template, item.eventType);
              if (!rendered) continue;
              handled.add(ball.seq);

              const upd = await this.opts.pool.query(
                `UPDATE balls
                 SET commentary = $1, commentary_source = 'ai', commentary_model = $2
                 WHERE match_id = $3 AND seq = $4 AND commentary_source = 'template'`,
                [rendered, res.model, matchId, ball.seq],
              );
              await this.opts.pool.query(
                `UPDATE commentary_jobs
                 SET status = 'ai_complete', model = $1, attempts = attempts + 1, updated_at = NOW()
                 WHERE match_id = $2 AND seq = $3`,
                [res.model, matchId, ball.seq],
              );
              if ((upd.rowCount ?? 0) > 0) {
                this.opts.onPatch(matchId, ball.seq, rendered, res.model);
                updated += 1;
              }
            }
          }

          for (const ball of balls) {
            if (handled.has(ball.seq)) continue;
            await this.opts.pool.query(
              `UPDATE commentary_jobs
               SET status = 'failed', last_error = 'Output failed validation', attempts = attempts + 1, updated_at = NOW()
               WHERE match_id = $1 AND seq = $2`,
              [matchId, ball.seq],
            );
          }
        } catch (err) {
          logger.warn({ err, matchId }, 'Batch commentary LLM call failed');
          for (const e of entries) {
            const nextAttempts = e.attempts + 1;
            const backoffSec = Math.min(60, 2 ** nextAttempts);
            await this.opts.pool.query(
              `UPDATE commentary_jobs
               SET attempts = $1,
                   last_error = $2,
                   status = CASE WHEN $1 >= 4 THEN 'failed' ELSE 'pending' END,
                   next_attempt_at = NOW() + ($3::text || ' seconds')::interval,
                   updated_at = NOW()
               WHERE match_id = $4 AND seq = $5`,
              [
                nextAttempts,
                (err as Error).message.slice(0, 120),
                backoffSec,
                matchId,
                e.ball.seq,
              ],
            );
          }
        }
      }

      return updated;
    } finally {
      this.busy = false;
      this.scheduleNext(this.opts.batchWaitMs);
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
