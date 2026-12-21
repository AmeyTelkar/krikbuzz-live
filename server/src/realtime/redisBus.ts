import { Redis } from 'ioredis';
import type { WsEvent } from '@krikbuzz/shared';
import { logger } from '../logger.js';

export interface PubSubMessage {
  originId: string;
  matchId: string;
  event: WsEvent;
}

const SLIDING_RATE_LIMIT_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local max_count = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window_ms)
local count = redis.call('ZCARD', key)
if count >= max_count then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldest_score = tonumber(oldest[2]) or now
  local retry_ms = math.max(100, (oldest_score + window_ms) - now)
  return {0, 0, retry_ms}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window_ms + 5000)
return {1, max_count - count - 1, 0}
`;

export class RedisBus {
  private readonly pub: Redis;
  private readonly sub: Redis;
  private readonly subscribedMatches = new Set<string>();
  private readonly pendingReady = new Map<string, Promise<void>>();
  private onMessageHandler: ((msg: PubSubMessage) => void) | null = null;
  private connected = false;

  constructor(
    redisUrl: string,
    private readonly instanceId: string,
  ) {
    this.pub = new Redis(redisUrl, {
      maxRetriesPerRequest: 2,
      lazyConnect: true,
      enableReadyCheck: true,
    });
    this.sub = new Redis(redisUrl, {
      maxRetriesPerRequest: 2,
      lazyConnect: true,
      enableReadyCheck: true,
    });

    this.pub.on('error', (err: Error) => logger.warn({ err }, 'Redis pub error'));
    this.sub.on('error', (err: Error) => logger.warn({ err }, 'Redis sub error'));
    this.sub.on('message', (channel: string, raw: string) => {
      if (!channel.startsWith('krikbuzz:match:')) return;
      try {
        const parsed = JSON.parse(raw) as PubSubMessage;
        if (parsed.originId === this.instanceId) return; // already dispatched locally
        this.onMessageHandler?.(parsed);
      } catch (err) {
        logger.warn({ err, channel }, 'Failed to parse Redis pub/sub event');
      }
    });
  }

  async connect(onMessage: (msg: PubSubMessage) => void): Promise<void> {
    this.onMessageHandler = onMessage;
    await Promise.all([this.pub.connect(), this.sub.connect()]);
    this.connected = true;
    logger.info({ instanceId: this.instanceId }, 'Redis pub/sub bus connected');
  }

  isConnected(): boolean {
    return this.connected && this.pub.status === 'ready' && this.sub.status === 'ready';
  }

  private channel(matchId: string): string {
    return `krikbuzz:match:${matchId}`;
  }

  async ensureSubscribed(matchId: string): Promise<void> {
    if (this.subscribedMatches.has(matchId)) return;
    const inflight = this.pendingReady.get(matchId);
    if (inflight) return inflight;

    const p = this.sub
      .subscribe(this.channel(matchId))
      .then(() => {
        this.subscribedMatches.add(matchId);
      })
      .finally(() => {
        this.pendingReady.delete(matchId);
      });
    this.pendingReady.set(matchId, p);
    return p;
  }

  async publish(matchId: string, event: WsEvent): Promise<void> {
    if (!this.isConnected()) return;
    const payload: PubSubMessage = {
      originId: this.instanceId,
      matchId,
      event,
    };
    await this.pub.publish(this.channel(matchId), JSON.stringify(payload));
  }

  async checkRollingRateLimit(
    userId: string,
    maxCount: number,
    windowMs: number,
    memberId: string,
  ): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number } | null> {
    if (!this.isConnected()) return null;
    try {
      const key = `krikbuzz:rl:chat:${userId}`;
      const res = (await this.pub.eval(
        SLIDING_RATE_LIMIT_LUA,
        1,
        key,
        String(Date.now()),
        String(windowMs),
        String(maxCount),
        memberId,
      )) as [number, number, number];
      return {
        allowed: res[0] === 1,
        remaining: Number(res[1]),
        retryAfterSeconds: Math.max(0, Math.ceil(Number(res[2]) / 1000)),
      };
    } catch (err) {
      logger.warn({ err }, 'Redis rate-limit fallback to Postgres');
      return null;
    }
  }

  async close(): Promise<void> {
    this.connected = false;
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
  }
}
