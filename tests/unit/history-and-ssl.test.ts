import { describe, expect, it } from 'vitest';
import { type BallEvent } from '@krikbuzz/shared';
import { compressBalls, decompressBalls } from '../../server/src/matches/history.js';
import { MatchBallCache } from '../../server/src/matches/cache.js';
import { resolvePgSsl } from '../../server/src/db.js';

function makeBalls(cycleId: number, startSeq: number, count: number): BallEvent[] {
  return Array.from({ length: count }, (_, idx) => {
    const seq = startSeq + idx;
    return {
      type: 'ball',
      seq,
      matchId: 'demo',
      cycleId,
      innings: 1,
      over: Math.floor(idx / 6) + 1,
      ballInOver: (idx % 6) + 1,
      ball: (idx % 6) + 1,
      deliveryInOver: (idx % 6) + 1,
      legal: true,
      freeHit: false,
      batter: 'Vikram Bhosale',
      nonStriker: 'Nikhil Sawant',
      bowler: 'Kunal Jadhav',
      batRuns: idx % 4 === 0 ? 4 : 1,
      extras: { type: null, runs: 0 },
      runs: idx % 4 === 0 ? 4 : 1,
      wicket: null,
      commentary: `Delivery ${seq} completed cleanly.`,
      commentarySource: 'template',
      ts: 1797834600000 + seq * 2450,
      score: { runs: seq, wickets: 0, overs: `${Math.floor((idx + 1) / 6)}.${(idx + 1) % 6}`, legalBalls: idx + 1, runRate: 8 },
    };
  });
}

describe('lossless gzip ball archive', () => {
  it('round-trips a full 240-ball T20 cycle with strong compression', async () => {
    const original = makeBalls(1, 1, 240);
    const { payload, uncompressedBytes, compressedBytes } = await compressBalls(original);
    const unpacked = await decompressBalls(payload);
    expect(unpacked).toEqual(original);
    expect(compressedBytes).toBeLessThan(uncompressedBytes / 4);
  });
});

describe('MatchBallCache', () => {
  it('retains active + 5 completed games, patches commentary, and falls through on evicted ranges', () => {
    const cache = new MatchBallCache(6);
    for (let cycle = 1; cycle <= 7; cycle++) {
      cache.seedCycle('demo', cycle, makeBalls(cycle, (cycle - 1) * 10 + 1, 10));
    }
    // Cycle 1 (seq 1..10) should be evicted; cycles 2..7 (seq 11..70) remain hot
    expect(cache.readContiguous('demo', 0, 20)).toBeNull();
    const hit = cache.readContiguous('demo', 10, 25);
    expect(hit?.map((b) => b.seq)).toEqual(Array.from({ length: 15 }, (_, i) => 11 + i));

    cache.patchCommentary('demo', 15, 'AI upgraded commentary.', 'ai');
    const patched = cache.readContiguous('demo', 14, 15);
    expect(patched?.[0]?.commentarySource).toBe('ai');
    expect(patched?.[0]?.commentary).toBe('AI upgraded commentary.');
  });
});

describe('resolvePgSsl', () => {
  it('disables SSL on local Docker/host URLs and enables SSL on managed hosts', () => {
    expect(resolvePgSsl('postgres://krikbuzz:pw@localhost:5432/krikbuzz', { mode: 'auto' })).toBe(false);
    expect(resolvePgSsl('postgres://krikbuzz:pw@postgres:5432/krikbuzz', { mode: 'auto' })).toBe(false);
    expect(resolvePgSsl('postgres://u:p@ep-example.neon.tech/db?sslmode=require', { mode: 'auto' })).toEqual({
      rejectUnauthorized: false,
    });
    expect(resolvePgSsl('postgres://u:p@db.render.com/krikbuzz', { mode: 'auto' })).toEqual({
      rejectUnauthorized: true,
    });
    expect(resolvePgSsl('postgres://u:p@localhost:5432/krikbuzz', { mode: 'true' })).toEqual({
      rejectUnauthorized: true,
    });
  });
});
