import webpush from 'web-push';
import type { BallEvent } from '@krikbuzz/shared';
import type { DbPool } from '../db.js';
import { logger } from '../logger.js';

export interface PushConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/**
 * Optional Tier 3 opt-in Web Push notifier for live wickets.
 * - Never sends alerts on replay (called strictly from live post-commit path).
 * - Deduplicates per (subscription_id, match_id, seq).
 * - Prunes expired subscriptions on HTTP 404/410.
 */
export class PushNotifier {
  private readonly enabled: boolean;

  constructor(
    private readonly pool: DbPool,
    cfg: PushConfig,
  ) {
    this.enabled = cfg.publicKey.length > 0 && cfg.privateKey.length > 0;
    if (this.enabled) {
      webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  async notifyWicket(ball: BallEvent): Promise<void> {
    if (!this.enabled || !ball.wicket) return;

    const subs = await this.pool.query<{
      id: string;
      endpoint: string;
      p256dh: string;
      auth: string;
    }>(
      'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE match_id = $1',
      [ball.matchId],
    );
    if (subs.rows.length === 0) return;

    const payload = JSON.stringify({
      title: `WICKET! ${ball.score.runs}/${ball.score.wickets} (${ball.score.overs})`,
      body: `${ball.wicket.player} is out (${ball.wicket.kind.replace('_', ' ')}). ${ball.bowler} strikes.`,
      url: '/',
      seq: ball.seq,
    });

    await Promise.allSettled(
      subs.rows.map(async (sub) => {
        const claim = await this.pool.query(
          `INSERT INTO push_deliveries (subscription_id, match_id, seq)
           VALUES ($1, $2, $3)
           ON CONFLICT DO NOTHING`,
          [sub.id, ball.matchId, ball.seq],
        );
        if ((claim.rowCount ?? 0) === 0) return; // already sent

        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload,
          );
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            await this.pool.query('DELETE FROM push_subscriptions WHERE id = $1', [sub.id]);
            logger.info({ subId: sub.id }, 'Pruned expired Web Push subscription');
          } else {
            logger.warn({ err, subId: sub.id }, 'Web Push send failed');
          }
        }
      }),
    );
  }
}
