import crypto from 'node:crypto';
import { getInitials, sanitizeUserText, type ChatMessage, type PublicUser } from '@krikbuzz/shared';
import type { DbPool } from '../db.js';
import { withTransaction } from '../db.js';
import { AppError } from '../errors.js';
import type { LlmProvider } from '../ai/provider.js';
import type { RedisBus } from '../realtime/redisBus.js';
import { moderateChatMessage } from './moderation.js';

const CHAT_LIMIT_MAX = 5;
const CHAT_LIMIT_WINDOW_MS = 10_000;

export interface ChatQuotaResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Atomic rolling rate limit: 5 messages in ANY 10 seconds per authenticated fan
 * across tabs and instances.
 * - Uses Redis Lua sorted-set script when Redis is connected (G1 mode).
 * - Otherwise uses Postgres `chat_rate_events` inside an advisory-locked transaction.
 * - Does NOT extend the window when already rate-limited.
 */
export async function consumeChatQuota(
  pool: DbPool,
  redisBus: RedisBus | null,
  userId: string,
): Promise<ChatQuotaResult> {
  const memberId = `${Date.now()}-${crypto.randomUUID()}`;
  if (redisBus?.isConnected()) {
    const redisRes = await redisBus.checkRollingRateLimit(
      userId,
      CHAT_LIMIT_MAX,
      CHAT_LIMIT_WINDOW_MS,
      memberId,
    );
    if (redisRes) return redisRes;
  }

  return withTransaction(pool, async (client) => {
    // Per-user transaction advisory lock guarantees atomicity across tabs & instances
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`chat-rl:${userId}`]);

    // Prune stale entries older than 60s lazily to keep table tiny
    await client.query(
      `DELETE FROM chat_rate_events
       WHERE user_id = $1 AND created_at < NOW() - interval '60 seconds'`,
      [userId],
    );

    const recentRes = await client.query<{ created_at: Date }>(
      `SELECT created_at
       FROM chat_rate_events
       WHERE user_id = $1
         AND created_at > NOW() - ($2::text || ' milliseconds')::interval
       ORDER BY created_at ASC`,
      [userId, CHAT_LIMIT_WINDOW_MS],
    );

    if (recentRes.rows.length >= CHAT_LIMIT_MAX) {
      const oldestMs = recentRes.rows[0]!.created_at.getTime();
      const retryMs = Math.max(100, oldestMs + CHAT_LIMIT_WINDOW_MS - Date.now());
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)),
      };
    }

    await client.query('INSERT INTO chat_rate_events (user_id) VALUES ($1)', [userId]);
    return {
      allowed: true,
      remaining: Math.max(0, CHAT_LIMIT_MAX - recentRes.rows.length - 1),
      retryAfterSeconds: 0,
    };
  });
}

export async function postChatMessage(opts: {
  pool: DbPool;
  redisBus: RedisBus | null;
  llm: LlmProvider;
  matchId: string;
  user: PublicUser;
  text: string;
  clientRequestId?: string;
  allowModerationLlm?: boolean;
}): Promise<{ message: ChatMessage; remainingQuota: number; duplicate: boolean }> {
  const cleanText = sanitizeUserText(opts.text);
  if (cleanText.length === 0 || cleanText.length > 280) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Message must be between 1 and 280 characters.');
  }

  // Idempotent retry check BEFORE charging quota if clientRequestId already persisted
  if (opts.clientRequestId) {
    const existing = await opts.pool.query<{
      id: string;
      match_id: string;
      user_id: string;
      user_name: string;
      text: string;
      moderation_source: 'llm' | 'local-fallback';
      created_at: Date;
      client_request_id: string;
    }>(
      `SELECT id, match_id, user_id, user_name, text, moderation_source, created_at, client_request_id
       FROM chat_messages
       WHERE match_id = $1 AND user_id = $2 AND client_request_id = $3`,
      [opts.matchId, opts.user.id, opts.clientRequestId],
    );
    const row = existing.rows[0];
    if (row) {
      return {
        duplicate: true,
        remainingQuota: CHAT_LIMIT_MAX,
        message: {
          id: row.id,
          matchId: row.match_id,
          userId: row.user_id,
          userName: row.user_name,
          initials: getInitials(row.user_name),
          text: row.text,
          moderationSource: row.moderation_source,
          createdAt: row.created_at.toISOString(),
          clientRequestId: row.client_request_id,
        },
      };
    }
  }

  const quota = await consumeChatQuota(opts.pool, opts.redisBus, opts.user.id);
  if (!quota.allowed) {
    throw new AppError(
      429,
      'RATE_LIMITED',
      `Slow down — you can send up to 5 messages every 10 seconds. Try again in ${quota.retryAfterSeconds}s.`,
      {
        retryAfterSeconds: quota.retryAfterSeconds,
        details: { remaining: 0, resetInSeconds: quota.retryAfterSeconds },
      },
    );
  }

  const verdict = await moderateChatMessage(cleanText, opts.llm, {
    allowLlm: opts.allowModerationLlm,
  });
  if (!verdict.allowed) {
    if (verdict.statusOnBlock === 503) {
      throw new AppError(503, 'MODERATION_UNAVAILABLE', verdict.reason, {
        retryAfterSeconds: 5,
        details: { category: verdict.category, source: verdict.source },
      });
    }
    throw new AppError(422, 'MESSAGE_BLOCKED', verdict.reason, {
      details: { category: verdict.category, source: verdict.source },
    });
  }

  const id = crypto.randomUUID();
  const res = await opts.pool.query<{
    id: string;
    match_id: string;
    user_id: string;
    user_name: string;
    text: string;
    moderation_source: 'llm' | 'local-fallback';
    created_at: Date;
    client_request_id: string | null;
  }>(
    `INSERT INTO chat_messages (
       id, match_id, user_id, user_name, text, client_request_id,
       moderation_source, moderation_model, moderation_category
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (match_id, user_id, client_request_id) DO NOTHING
     RETURNING id, match_id, user_id, user_name, text, moderation_source, created_at, client_request_id`,
    [
      id,
      opts.matchId,
      opts.user.id,
      opts.user.name,
      cleanText,
      opts.clientRequestId ?? null,
      verdict.source,
      verdict.model,
      verdict.category,
    ],
  );

  const row = res.rows[0];
  if (!row && opts.clientRequestId) {
    // Concurrent duplicate insert resolved
    const retry = await opts.pool.query<{
      id: string;
      match_id: string;
      user_id: string;
      user_name: string;
      text: string;
      moderation_source: 'llm' | 'local-fallback';
      created_at: Date;
      client_request_id: string;
    }>(
      `SELECT id, match_id, user_id, user_name, text, moderation_source, created_at, client_request_id
       FROM chat_messages
       WHERE match_id = $1 AND user_id = $2 AND client_request_id = $3`,
      [opts.matchId, opts.user.id, opts.clientRequestId],
    );
    const existingRow = retry.rows[0]!;
    return {
      duplicate: true,
      remainingQuota: quota.remaining,
      message: {
        id: existingRow.id,
        matchId: existingRow.match_id,
        userId: existingRow.user_id,
        userName: existingRow.user_name,
        initials: getInitials(existingRow.user_name),
        text: existingRow.text,
        moderationSource: existingRow.moderation_source,
        createdAt: existingRow.created_at.toISOString(),
        clientRequestId: existingRow.client_request_id,
      },
    };
  }

  return {
    duplicate: false,
    remainingQuota: quota.remaining,
    message: {
      id: row!.id,
      matchId: row!.match_id,
      userId: row!.user_id,
      userName: row!.user_name,
      initials: getInitials(row!.user_name),
      text: row!.text,
      moderationSource: row!.moderation_source,
      createdAt: row!.created_at.toISOString(),
      ...(row!.client_request_id ? { clientRequestId: row!.client_request_id } : {}),
    },
  };
}

export async function listRecentChat(pool: DbPool, matchId: string, limit = 50): Promise<ChatMessage[]> {
  const res = await pool.query<{
    id: string;
    match_id: string;
    user_id: string;
    user_name: string;
    text: string;
    moderation_source: 'llm' | 'local-fallback';
    created_at: Date;
    client_request_id: string | null;
  }>(
    `SELECT id, match_id, user_id, user_name, text, moderation_source, created_at, client_request_id
     FROM chat_messages
     WHERE match_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT $2`,
    [matchId, limit],
  );
  return res.rows.reverse().map((r) => ({
    id: r.id,
    matchId: r.match_id,
    userId: r.user_id,
    userName: r.user_name,
    initials: getInitials(r.user_name),
    text: r.text,
    moderationSource: r.moderation_source,
    createdAt: r.created_at.toISOString(),
    ...(r.client_request_id ? { clientRequestId: r.client_request_id } : {}),
  }));
}
