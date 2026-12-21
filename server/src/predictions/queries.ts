import {
  getInitials,
  type LeaderboardRow,
  type PersonalPrediction,
  type PredictionBucket,
  type UserPredictionState,
} from '@krikbuzz/shared';
import type { DbClient, DbPool } from '../db.js';

export async function queryLeaderboard(
  db: DbPool | DbClient,
  matchId: string,
  cycleId: number,
  limit = 50,
): Promise<LeaderboardRow[]> {
  // Sort by points DESC, exact hits DESC, earliest settled/submitted pick ASC, user_id ASC
  const res = await db.query<{
    user_id: string;
    name: string;
    points: string;
    exact_hits: string;
    settled_count: string;
    first_pick_at: Date;
  }>(
    `SELECT
       p.user_id,
       u.name,
       COALESCE(SUM(CASE WHEN p.status = 'settled' THEN p.points ELSE 0 END), 0)::text AS points,
       COALESCE(SUM(CASE WHEN p.status = 'settled' AND p.exact_hit THEN 1 ELSE 0 END), 0)::text AS exact_hits,
       COALESCE(SUM(CASE WHEN p.status = 'settled' THEN 1 ELSE 0 END), 0)::text AS settled_count,
       MIN(p.submitted_at) AS first_pick_at
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1
       AND p.cycle_id = $2
       AND p.status = 'settled'
     GROUP BY p.user_id, u.name
     ORDER BY
       SUM(p.points) DESC,
       SUM(CASE WHEN p.exact_hit THEN 1 ELSE 0 END) DESC,
       MIN(p.submitted_at) ASC,
       p.user_id ASC
     LIMIT $3`,
    [matchId, cycleId, limit],
  );

  return res.rows.map((r, idx) => ({
    rank: idx + 1,
    userId: r.user_id,
    name: r.name,
    initials: getInitials(r.name),
    points: Number(r.points),
    exactHits: Number(r.exact_hits),
    settledCount: Number(r.settled_count),
  }));
}

export async function queryUserPredictions(
  db: DbPool | DbClient,
  matchId: string,
  cycleId: number,
  userId: string,
  nextPredictableOver: { cycleId: number; innings: 1 | 2; over: number } | null,
  activeInnings: 1 | 2,
  activeOver: number,
): Promise<UserPredictionState> {
  const res = await db.query<{
    id: string;
    cycle_id: number;
    innings: 1 | 2;
    over_num: number;
    bucket: PredictionBucket;
    status: 'pending' | 'settled' | 'void';
    actual_runs: number | null;
    points: number;
    exact_hit: boolean;
    submitted_at: Date;
    settled_at: Date | null;
  }>(
    `SELECT id, cycle_id, innings, over_num, bucket, status, actual_runs, points, exact_hit, submitted_at, settled_at
     FROM predictions
     WHERE match_id = $1 AND cycle_id = $2 AND user_id = $3
     ORDER BY innings DESC, over_num DESC`,
    [matchId, cycleId, userId],
  );

  const history: PersonalPrediction[] = res.rows.map((r) => ({
    id: r.id,
    cycleId: Number(r.cycle_id),
    innings: r.innings,
    over: Number(r.over_num),
    bucket: r.bucket,
    status: r.status,
    actualRuns: r.actual_runs === null ? null : Number(r.actual_runs),
    points: Number(r.points),
    exactHit: r.exact_hit,
    submittedAt: r.submitted_at.toISOString(),
    settledAt: r.settled_at ? r.settled_at.toISOString() : null,
  }));

  const currentPick = nextPredictableOver
    ? (history.find(
        (p) =>
          p.cycleId === nextPredictableOver.cycleId &&
          p.innings === nextPredictableOver.innings &&
          p.over === nextPredictableOver.over,
      ) ?? null)
    : null;

  const inProgressPick =
    history.find(
      (p) =>
        p.status === 'pending' &&
        p.innings === activeInnings &&
        p.over === activeOver &&
        p.id !== currentPick?.id,
    ) ?? null;

  const settledRows = history.filter((p) => p.status === 'settled');
  const lastSettled = settledRows[0] ?? null;
  const points = settledRows.reduce((acc, r) => acc + r.points, 0);
  const exactHits = settledRows.filter((r) => r.exactHit).length;
  const settledCount = settledRows.length;
  const accuracyPct = settledCount > 0 ? Math.round((exactHits * 100) / settledCount) : null;

  return {
    nextPredictableOver,
    currentPick,
    inProgressPick,
    lastSettled,
    history: history.slice(0, 20),
    summary: { points, exactHits, settledCount, accuracyPct },
  };
}
