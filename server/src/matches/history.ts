import zlib from 'node:zlib';
import { promisify } from 'node:util';
import type { BallEvent } from '@krikbuzz/shared';
import type { DbPool } from '../db.js';
import { ballRowToEvent, type BallRow } from './snapshot.js';
import type { MatchBallCache } from './cache.js';

const gzipAsync = promisify(zlib.gzip);
const gunzipAsync = promisify(zlib.gunzip);

export async function compressBalls(balls: BallEvent[]): Promise<{
  payload: Buffer;
  uncompressedBytes: number;
  compressedBytes: number;
}> {
  const json = Buffer.from(JSON.stringify(balls), 'utf8');
  const payload = await gzipAsync(json, { level: 6 });
  return {
    payload,
    uncompressedBytes: json.byteLength,
    compressedBytes: payload.byteLength,
  };
}

export async function decompressBalls(payload: Buffer): Promise<BallEvent[]> {
  const raw = await gunzipAsync(payload);
  return JSON.parse(raw.toString('utf8')) as BallEvent[];
}

export interface ReplayPage {
  balls: BallEvent[];
  hasMore: boolean;
  nextSince: number | null;
}

/**
 * Lossless replay reader across ALL stored history:
 * 1. Tries in-memory hot cache for recent games (active + last 5 completed).
 * 2. Otherwise reads transparently from compressed `ball_archives` (older finished cycles)
 *    followed by live `balls` rows, strictly ascending by `seq`.
 * 3. Returns at most `limit` balls (HTTP caps at 5,000) plus `hasMore` and `nextSince`.
 */
export async function readReplayBallsPage(
  pool: DbPool,
  cache: MatchBallCache | null,
  matchId: string,
  afterSeq: number,
  highWater: number,
  limit = 5000,
): Promise<ReplayPage> {
  if (afterSeq >= highWater) {
    return { balls: [], hasMore: false, nextSince: null };
  }

  // Fast path: in-memory hot cache covers entire requested range
  if (cache) {
    const cached = cache.readContiguous(matchId, afterSeq, highWater);
    if (cached && cached.length > 0) {
      const sliced = cached.slice(0, limit);
      const hasMore = cached.length > limit;
      return {
        balls: sliced,
        hasMore,
        nextSince: hasMore ? sliced[sliced.length - 1]!.seq : null,
      };
    }
  }

  const collected: BallEvent[] = [];
  const fetchCap = limit + 1;

  // 1. Check compressed completed-cycle archives overlapping (afterSeq, highWater]
  const archiveRes = await pool.query<{
    cycle_id: number;
    start_seq: number;
    end_seq: number;
    payload: Buffer;
  }>(
    `SELECT cycle_id, start_seq, end_seq, payload
     FROM ball_archives
     WHERE match_id = $1 AND end_seq > $2 AND start_seq <= $3
     ORDER BY start_seq ASC`,
    [matchId, afterSeq, highWater],
  );

  for (const arch of archiveRes.rows) {
    if (collected.length >= fetchCap) break;
    const unpacked = await decompressBalls(arch.payload);
    for (const ball of unpacked) {
      if (ball.seq > afterSeq && ball.seq <= highWater) {
        collected.push(ball);
        if (collected.length >= fetchCap) break;
      }
    }
  }

  // 2. Read remaining deliveries from the live `balls` table
  if (collected.length < fetchCap) {
    const remaining = fetchCap - collected.length;
    const lastCollectedSeq =
      collected.length > 0 ? collected[collected.length - 1]!.seq : afterSeq;
    const liveRes = await pool.query<BallRow>(
      `SELECT * FROM balls
       WHERE match_id = $1 AND seq > $2 AND seq <= $3
       ORDER BY seq ASC
       LIMIT $4`,
      [matchId, lastCollectedSeq, highWater, remaining],
    );
    for (const row of liveRes.rows) {
      collected.push(ballRowToEvent(row));
    }
  }

  // Guarantee strict ascending uniqueness
  const deduped = new Map<number, BallEvent>();
  for (const b of collected) {
    deduped.set(b.seq, b);
  }
  const sorted = [...deduped.values()].sort((a, b) => a.seq - b.seq);
  const hasMore = sorted.length > limit;
  const balls = hasMore ? sorted.slice(0, limit) : sorted;
  return {
    balls,
    hasMore,
    nextSince: hasMore && balls.length > 0 ? balls[balls.length - 1]!.seq : null,
  };
}
