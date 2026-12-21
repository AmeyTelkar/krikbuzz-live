import type { DbPool } from '../db.js';
import { logger } from '../logger.js';
import {
  archiveOldCompletedCycles,
  commitNextDelivery,
  type CommittedDeliveryResult,
} from './engine.js';

export interface SchedulerOptions {
  pool: DbPool;
  matchId: string;
  intervalMs: number;
  keepHotGames: number;
  commentaryTtlMs: number;
  instanceId: string;
  onCommitted: (result: CommittedDeliveryResult) => Promise<void> | void;
}

/**
 * Single serialized, drift-corrected simulator scheduler per match.
 * - On restart, resets stale next_due_at forward so downtime never bursts imaginary balls.
 * - Uses Postgres row lock + next_due_at check inside commitNextDelivery so running
 *   two instances (G1) produces every delivery strictly once.
 * - Runs lossless gzip archiving for older finished cycles (never deletes deliveries).
 */
export class MatchScheduler {
  private timer: NodeJS.Timeout | null = null;
  private archiveTimer: NodeJS.Timeout | null = null;
  private stopped = true;
  private runningTick = false;

  constructor(private readonly opts: SchedulerOptions) {}

  async start(): Promise<void> {
    if (!this.stopped) return;
    this.stopped = false;

    await this.opts.pool.query(
      `UPDATE matches
       SET next_due_at = NOW() + interval '300 milliseconds'
       WHERE id = $1
         AND (next_due_at IS NULL OR next_due_at < NOW() - interval '2 seconds')`,
      [this.opts.matchId],
    );

    logger.info(
      {
        matchId: this.opts.matchId,
        intervalMs: this.opts.intervalMs,
        instanceId: this.opts.instanceId,
      },
      'Starting live match simulator scheduler',
    );

    this.scheduleNext(350);

    // Losslessly compress finished cycles older than active + 5 hot games every 15 min
    this.archiveTimer = setInterval(() => {
      archiveOldCompletedCycles(this.opts.pool, this.opts.matchId, this.opts.keepHotGames).catch(
        (err) => logger.warn({ err }, 'Archive compaction tick failed'),
      );
    }, 15 * 60 * 1000);
    this.archiveTimer.unref?.();
  }

  private scheduleNext(delayMs: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.tick();
    }, Math.max(100, delayMs));
    this.timer.unref?.();
  }

  private async tick(): Promise<void> {
    if (this.stopped || this.runningTick) {
      this.scheduleNext(250);
      return;
    }
    this.runningTick = true;
    let nextDelay = this.opts.intervalMs;
    try {
      const committed = await commitNextDelivery(this.opts.pool, this.opts.matchId, {
        requireDue: true,
        commentaryTtlMs: this.opts.commentaryTtlMs,
      });
      if (committed) {
        await this.opts.onCommitted(committed);
        const dueRes = await this.opts.pool.query<{ next_due_at: Date | null }>(
          'SELECT next_due_at FROM matches WHERE id = $1',
          [this.opts.matchId],
        );
        const due = dueRes.rows[0]?.next_due_at;
        if (due) {
          nextDelay = Math.max(150, new Date(due).getTime() - Date.now());
        }
      } else {
        const dueRes = await this.opts.pool.query<{ next_due_at: Date | null }>(
          'SELECT next_due_at FROM matches WHERE id = $1',
          [this.opts.matchId],
        );
        const due = dueRes.rows[0]?.next_due_at;
        if (due) {
          const delta = new Date(due).getTime() - Date.now();
          nextDelay = delta > 50 ? Math.min(delta, this.opts.intervalMs) : 250;
        }
      }
    } catch (err) {
      logger.error({ err, matchId: this.opts.matchId }, 'Simulator tick failed');
      nextDelay = 1000;
    } finally {
      this.runningTick = false;
      this.scheduleNext(nextDelay);
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.archiveTimer) {
      clearInterval(this.archiveTimer);
      this.archiveTimer = null;
    }
  }
}
