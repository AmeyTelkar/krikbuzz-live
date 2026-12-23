import type { IncomingMessage } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { Server } from 'node:http';
import {
  WsClientMessageSchema,
  type BallEvent,
  type WsEvent,
} from '@krikbuzz/shared';
import type { DbPool } from '../db.js';
import { logger } from '../logger.js';
import { ballRowToEvent, type BallRow } from '../matches/snapshot.js';
import { readReplayBallsPage } from '../matches/history.js';
import type { MatchBallCache } from '../matches/cache.js';
import type { RedisBus } from './redisBus.js';

interface ClientEntry {
  ws: WebSocket;
  matchId: string;
  ip: string;
  mode: 'catching_up' | 'live';
  lastSentSeq: number;
  buffer: WsEvent[];
  alive: boolean;
  sending: boolean;
  seenNonBallKeys: Set<string>;
}

export interface HubOptions {
  pool: DbPool;
  cache: MatchBallCache | null;
  redisBus: RedisBus | null;
  corsOrigins: string[];
  isProduction: boolean;
  trustProxy?: number;
  maxConnectionsPerIp: number;
  heartbeatMs: number;
  maxBufferedBytes: number;
}

const MAX_CATCHUP_BUFFER = 500;
const REPLAY_PAGE_SIZE = 200;

/**
 * Native WebSocket hub implementing strict ordered replay with zero gap races:
 * 1. Register socket in `catching_up` mode + buffer BEFORE reading high-water mark H.
 * 2. In scaled (Redis) mode, confirm shared pub/sub subscription BEFORE reading H.
 * 3. Stream persisted balls where `since < seq <= H` in bounded ascending pages.
 * 4. Drain buffered live events in order, fetching any missing gap from Postgres.
 * 5. Switch to `live` mode synchronously inside the same drain path only when gap-free,
 *    emitting `caught_up` with lastSentSeq.
 */
export class RealtimeHub {
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, Set<ClientEntry>>();
  private readonly ipCounts = new Map<string, number>();
  private readonly heartbeatTimer: NodeJS.Timeout;
  private readonly reconcileTimer: NodeJS.Timeout;
  private readonly lastSeenBallSeq = new Map<string, number>();

  constructor(private readonly opts: HubOptions) {
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: 2 * 1024, // strict 2KB inbound payload cap for public read-only stream
    });

    this.heartbeatTimer = setInterval(() => this.runHeartbeat(), opts.heartbeatMs);
    this.heartbeatTimer.unref?.();

    // Periodic high-water reconciliation catches any lost Redis pub/sub message in G1 mode
    this.reconcileTimer = setInterval(() => {
      void this.reconcileRooms();
    }, 5000);
    this.reconcileTimer.unref?.();
  }

  attach(server: Server): void {
    server.on('upgrade', (req, socket, head) => {
      let url: URL;
      try {
        url = new URL(req.url ?? '/', 'http://localhost');
      } catch {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      if (url.pathname !== '/ws') {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }

      // Check browser Origin whenever present (same-origin host OR explicit allowlist).
      // Native non-browser ws clients without an Origin header continue to connect cleanly.
      const origin = req.headers.origin;
      if (origin && !this.isAllowedOrigin(origin, req.headers.host)) {
        logger.warn({ origin }, 'Rejected WebSocket upgrade from disallowed origin');
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      const ip = this.clientIp(req);
      const currentForIp = this.ipCounts.get(ip) ?? 0;
      if (currentForIp >= this.opts.maxConnectionsPerIp) {
        socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        void this.handleConnection(ws, url, ip);
      });
    });
  }

  private isAllowedOrigin(origin: string, requestHost: string | undefined): boolean {
    if (this.opts.corsOrigins.includes(origin)) return true;
    try {
      const originUrl = new URL(origin);
      if (requestHost && originUrl.host === requestHost) return true;
    } catch {
      return false;
    }
    return false;
  }

  private clientIp(req: IncomingMessage): string {
    const hops = this.opts.trustProxy ?? 0;
    if (hops > 0) {
      const fwd = req.headers['x-forwarded-for'];
      if (typeof fwd === 'string' && fwd.length > 0) {
        const parts = fwd
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (parts.length > 0) {
          const idx = Math.max(0, parts.length - hops);
          return parts[idx]!;
        }
      }
    }
    return req.socket.remoteAddress ?? 'unknown';
  }

  getConnectionCount(matchId: string): number {
    return this.rooms.get(matchId)?.size ?? 0;
  }

  getTotalConnections(): number {
    let total = 0;
    for (const set of this.rooms.values()) {
      total += set.size;
    }
    return total;
  }

  private async handleConnection(ws: WebSocket, url: URL, ip: string): Promise<void> {
    // Attach inbound message validator synchronously BEFORE any async DB await
    // so frames sent immediately on `open` are never dropped or bypassed.
    let activeEntry: ClientEntry | null = null;
    ws.on('message', (raw) => {
      let decoded: unknown;
      try {
        decoded = JSON.parse(String(raw));
      } catch {
        this.sendJson(ws, {
          type: 'error',
          code: 'INVALID_JSON',
          message: 'Malformed WebSocket JSON message.',
        });
        ws.close(1008, 'Malformed JSON message');
        return;
      }
      const parsed = WsClientMessageSchema.safeParse(decoded);
      if (!parsed.success) {
        this.sendJson(ws, {
          type: 'error',
          code: 'INVALID_MESSAGE',
          message: 'Unsupported WebSocket client message.',
        });
        ws.close(1008, 'Invalid client message');
        return;
      }
      if (activeEntry) activeEntry.alive = true;
    });

    const matchId = (url.searchParams.get('matchId') ?? 'demo').trim();
    const rawSince = url.searchParams.get('since');
    let since = 0;
    if (rawSince !== null && rawSince !== '') {
      if (!/^\d+$/.test(rawSince)) {
        this.sendJson(ws, {
          type: 'error',
          code: 'INVALID_CURSOR',
          message: 'Query parameter "since" must be a non-negative integer.',
        });
        ws.close(1008, 'Invalid since cursor');
        return;
      }
      since = Number(rawSince);
      if (!Number.isSafeInteger(since) || since < 0) {
        ws.close(1008, 'Invalid since cursor');
        return;
      }
    }

    // Verify match exists
    const existsRes = await this.opts.pool
      .query<{ id: string; last_seq: number }>('SELECT id, last_seq FROM matches WHERE id = $1', [
        matchId,
      ])
      .catch(() => null);
    if (!existsRes || existsRes.rows.length === 0) {
      this.sendJson(ws, {
        type: 'error',
        code: 'MATCH_NOT_FOUND',
        message: `Match "${matchId}" was not found.`,
      });
      ws.close(1008, 'Match not found');
      return;
    }

    // Increment IP count and register client in catching_up state BEFORE reading high-water H
    this.ipCounts.set(ip, (this.ipCounts.get(ip) ?? 0) + 1);
    const entry: ClientEntry = {
      ws,
      matchId,
      ip,
      mode: 'catching_up',
      lastSentSeq: since,
      buffer: [],
      alive: true,
      sending: false,
      seenNonBallKeys: new Set(),
    };

    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set();
      this.rooms.set(matchId, room);
    }
    room.add(entry);
    activeEntry = entry;

    ws.on('pong', () => {
      entry.alive = true;
    });
    ws.on('close', () => this.removeClient(entry));
    ws.on('error', () => this.removeClient(entry));

    // In Redis/scaled mode, confirm shared subscription BEFORE taking high-water mark H
    if (this.opts.redisBus?.isConnected()) {
      try {
        await this.opts.redisBus.ensureSubscribed(matchId);
      } catch (err) {
        logger.warn({ err, matchId }, 'Failed to confirm Redis subscription before replay');
      }
    }

    // Broadcast updated presence count (non-blocking)
    this.broadcastPresence(matchId);

    // Execute strict ordered replay
    try {
      const hwRes = await this.opts.pool.query<{ last_seq: number }>(
        'SELECT last_seq FROM matches WHERE id = $1',
        [matchId],
      );
      const highWater = Number(hwRes.rows[0]?.last_seq ?? 0);

      // Handle future cursor cleanly (reset client replay awareness or inform via caught_up)
      if (since > highWater) {
        entry.lastSentSeq = highWater;
      }

      await this.replayRange(entry, since, highWater);
      await this.drainBufferAndGoLive(entry);
    } catch (err) {
      logger.error({ err, matchId }, 'WebSocket replay failed');
      ws.close(1011, 'Replay failed');
      this.removeClient(entry);
    }
  }

  private async replayRange(entry: ClientEntry, afterSeq: number, upToSeq: number): Promise<void> {
    let cursor = afterSeq;
    while (cursor < upToSeq && entry.ws.readyState === WebSocket.OPEN) {
      if (entry.ws.bufferedAmount > this.opts.maxBufferedBytes) {
        await new Promise((r) => setTimeout(r, 20));
        if (entry.ws.bufferedAmount > this.opts.maxBufferedBytes * 2) {
          entry.ws.close(1013, 'Slow consumer');
          return;
        }
      }

      const page = await readReplayBallsPage(
        this.opts.pool,
        this.opts.cache,
        entry.matchId,
        cursor,
        upToSeq,
        REPLAY_PAGE_SIZE,
      );
      if (page.balls.length === 0) break;

      for (const ball of page.balls) {
        if (ball.seq <= entry.lastSentSeq) continue;
        this.sendJson(entry.ws, ball);
        entry.lastSentSeq = ball.seq;
        cursor = ball.seq;
      }
      if (!page.hasMore) break;
    }
  }

  private async drainBufferAndGoLive(entry: ClientEntry): Promise<void> {
    while (entry.ws.readyState === WebSocket.OPEN) {
      if (entry.buffer.length === 0) {
        // Atomically transition to live in this synchronous step — no await between empty check & mode flip!
        entry.mode = 'live';
        this.sendJson(entry.ws, {
          type: 'caught_up',
          matchId: entry.matchId,
          lastSeq: entry.lastSentSeq,
        });
        return;
      }

      const batch = entry.buffer.splice(0, entry.buffer.length);
      for (const evt of batch) {
        if (evt.type === 'ball') {
          if (evt.seq <= entry.lastSentSeq) continue;
          if (evt.seq > entry.lastSentSeq + 1) {
            // Fill any gap strictly from Postgres before emitting evt
            await this.replayRange(entry, entry.lastSentSeq, evt.seq - 1);
          }
          if (evt.seq === entry.lastSentSeq + 1 || evt.seq > entry.lastSentSeq) {
            this.sendJson(entry.ws, evt);
            entry.lastSentSeq = evt.seq;
          }
        } else {
          this.sendJson(entry.ws, evt);
        }
      }
    }
  }

  /**
   * Dispatches an already-committed event to all local sockets in the match room.
   * Serializes the JSON payload ONCE per room so 50+ viewers incur minimal CPU overhead.
   * If publishToBus=true and Redis is connected, also relays to sibling G1 nodes.
   */
  publish(matchId: string, event: WsEvent, publishToBus = true): void {
    if (event.type === 'ball') {
      const prev = this.lastSeenBallSeq.get(matchId) ?? 0;
      if (event.seq > prev) {
        this.lastSeenBallSeq.set(matchId, event.seq);
      }
    }

    if (publishToBus && this.opts.redisBus?.isConnected()) {
      void this.opts.redisBus.publish(matchId, event).catch((err) => {
        logger.warn({ err, matchId, type: event.type }, 'Redis publish failed');
      });
    }

    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    const encoded = JSON.stringify(event);
    for (const entry of room) {
      if (entry.ws.readyState !== WebSocket.OPEN) {
        this.removeClient(entry);
        continue;
      }

      if (entry.mode === 'catching_up') {
        if (entry.buffer.length >= MAX_CATCHUP_BUFFER) {
          entry.ws.close(1013, 'Catch-up buffer exceeded');
          this.removeClient(entry);
          continue;
        }
        entry.buffer.push(event);
        continue;
      }

      // Live mode: drop slow consumers cleanly so they reconnect from their own cursor
      if (entry.ws.bufferedAmount > this.opts.maxBufferedBytes) {
        entry.ws.close(1013, 'Slow consumer');
        this.removeClient(entry);
        continue;
      }

      if (event.type === 'ball') {
        if (event.seq <= entry.lastSentSeq) continue;
        if (event.seq > entry.lastSentSeq + 1) {
          // Rare missed pub/sub gap on server side — move client safely into catching_up recovery
          entry.mode = 'catching_up';
          entry.buffer.push(event);
          void this.drainBufferAndGoLive(entry).catch(() => {
            entry.ws.close(1011, 'Gap recovery failed');
            this.removeClient(entry);
          });
          continue;
        }
        entry.lastSentSeq = event.seq;
      }

      try {
        entry.ws.send(encoded);
      } catch {
        this.removeClient(entry);
      }
    }
  }

  private async reconcileRooms(): Promise<void> {
    for (const [matchId, room] of this.rooms.entries()) {
      if (room.size === 0) continue;
      try {
        const res = await this.opts.pool.query<{ last_seq: number }>(
          'SELECT last_seq FROM matches WHERE id = $1',
          [matchId],
        );
        const dbSeq = Number(res.rows[0]?.last_seq ?? 0);
        const knownSeq = this.lastSeenBallSeq.get(matchId) ?? 0;
        if (dbSeq > knownSeq) {
          const missed = await this.opts.pool.query<BallRow>(
            `SELECT * FROM balls
             WHERE match_id = $1 AND seq > $2 AND seq <= $3
             ORDER BY seq ASC
             LIMIT 200`,
            [matchId, knownSeq, dbSeq],
          );
          for (const row of missed.rows) {
            const ball: BallEvent = ballRowToEvent(row);
            this.publish(matchId, ball, false);
          }
        }
      } catch (err) {
        logger.warn({ err, matchId }, 'High-water reconciliation failed');
      }
    }
  }

  private broadcastPresence(matchId: string): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;
    const event: WsEvent = {
      type: 'presence',
      matchId,
      connections: room.size,
      lastSeq: this.lastSeenBallSeq.get(matchId) ?? 0,
    };
    this.publish(matchId, event, false);
  }

  private removeClient(entry: ClientEntry): void {
    const room = this.rooms.get(entry.matchId);
    if (!room || !room.delete(entry)) return;

    const ipCount = this.ipCounts.get(entry.ip) ?? 1;
    if (ipCount <= 1) {
      this.ipCounts.delete(entry.ip);
    } else {
      this.ipCounts.set(entry.ip, ipCount - 1);
    }

    if (room.size === 0) {
      this.rooms.delete(entry.matchId);
    } else {
      this.broadcastPresence(entry.matchId);
    }
  }

  private runHeartbeat(): void {
    for (const room of this.rooms.values()) {
      for (const entry of room) {
        if (!entry.alive) {
          entry.ws.terminate();
          this.removeClient(entry);
          continue;
        }
        entry.alive = false;
        if (entry.ws.readyState === WebSocket.OPEN) {
          entry.ws.ping();
        }
      }
    }
  }

  private sendJson(ws: WebSocket, event: WsEvent): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(event));
    }
  }

  async close(): Promise<void> {
    clearInterval(this.heartbeatTimer);
    clearInterval(this.reconcileTimer);
    for (const room of this.rooms.values()) {
      for (const entry of room) {
        entry.ws.close(1001, 'Server shutting down');
      }
    }
    this.rooms.clear();
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
  }
}
