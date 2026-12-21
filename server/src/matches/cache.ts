import type { BallEvent } from '@krikbuzz/shared';

/**
 * In-memory hot cache holding the active cycle plus the last N completed cycles per match.
 * Keeps live replay & recent commentary patches blazing fast without touching Postgres.
 * Safe to be empty after restart (reads fall through cleanly to Postgres + ball_archives).
 */
export class MatchBallCache {
  private readonly byMatch = new Map<string, Map<number, BallEvent[]>>();

  constructor(private readonly maxCyclesPerMatch = 6) {}

  seedCycle(matchId: string, cycleId: number, balls: BallEvent[]): void {
    const matchMap = this.ensureMatch(matchId);
    matchMap.set(
      cycleId,
      [...balls].sort((a, b) => a.seq - b.seq),
    );
    this.evictOldCycles(matchMap);
  }

  appendBall(ball: BallEvent): void {
    const matchMap = this.ensureMatch(ball.matchId);
    let list = matchMap.get(ball.cycleId);
    if (!list) {
      list = [];
      matchMap.set(ball.cycleId, list);
      this.evictOldCycles(matchMap);
    }
    const last = list[list.length - 1];
    if (!last || ball.seq > last.seq) {
      list.push(ball);
      return;
    }
    const idx = list.findIndex((b) => b.seq === ball.seq);
    if (idx === -1) {
      list.push(ball);
      list.sort((a, b) => a.seq - b.seq);
    } else {
      list[idx] = ball;
    }
  }

  patchCommentary(
    matchId: string,
    ballSeq: number,
    commentary: string,
    source: 'template' | 'ai',
  ): void {
    const matchMap = this.byMatch.get(matchId);
    if (!matchMap) return;
    for (const list of matchMap.values()) {
      const idx = list.findIndex((b) => b.seq === ballSeq);
      if (idx !== -1) {
        list[idx] = { ...list[idx]!, commentary, commentarySource: source };
        return;
      }
    }
  }

  /**
   * Returns contiguous balls from cache ONLY if the cache definitively covers `(afterSeq, upToSeq]`
   * without missing the beginning of the requested range. Otherwise returns null so caller reads DB.
   */
  readContiguous(matchId: string, afterSeq: number, upToSeq: number): BallEvent[] | null {
    const matchMap = this.byMatch.get(matchId);
    if (!matchMap || matchMap.size === 0) return null;

    const all: BallEvent[] = [];
    for (const list of matchMap.values()) {
      all.push(...list);
    }
    if (all.length === 0) return null;
    all.sort((a, b) => a.seq - b.seq);

    const minSeq = all[0]!.seq;
    const maxSeq = all[all.length - 1]!.seq;
    // Must cover the requested start (or be seq 1) and high water
    if (afterSeq + 1 < minSeq || upToSeq > maxSeq) {
      return null;
    }
    return all.filter((b) => b.seq > afterSeq && b.seq <= upToSeq);
  }

  private ensureMatch(matchId: string): Map<number, BallEvent[]> {
    let map = this.byMatch.get(matchId);
    if (!map) {
      map = new Map();
      this.byMatch.set(matchId, map);
    }
    return map;
  }

  private evictOldCycles(matchMap: Map<number, BallEvent[]>): void {
    if (matchMap.size <= this.maxCyclesPerMatch) return;
    const sortedCycles = [...matchMap.keys()].sort((a, b) => a - b);
    while (sortedCycles.length > this.maxCyclesPerMatch) {
      const oldest = sortedCycles.shift();
      if (oldest !== undefined) matchMap.delete(oldest);
    }
  }
}
