import {
  applyDelivery,
  buildInningsSummary,
  computeNextPredictableOver,
  createInitialMatchState,
  scorePrediction,
  type BallEvent,
  type CricketMatchState,
  type InningsSummary,
  type LeaderboardRow,
  type NextPredictableOver,
  type PredictionBucket,
  type TeamInfo,
} from '@krikbuzz/shared';
import type { DbClient, DbPool } from '../db.js';
import { withTransaction } from '../db.js';
import { logger } from '../logger.js';
import { compressBalls, decompressBalls } from '../matches/history.js';
import { ballRowToEvent, type BallRow, type MatchRow } from '../matches/snapshot.js';
import { queryLeaderboard } from '../predictions/queries.js';
import { generateDeliveryOutcome } from './generator.js';

export interface CommittedDeliveryResult {
  matchId: string;
  ball: BallEvent;
  snapshot: CricketMatchState;
  nextPredictableOver: NextPredictableOver | null;
  settledWindow: {
    innings: 1 | 2;
    over: number;
    actualRuns: number | null;
    status: 'settled' | 'void';
    settlementId: string;
  } | null;
  leaderboard: LeaderboardRow[] | null;
  inningsSummary: InningsSummary | null;
  cycleRotated: boolean;
}

function makeTeamsFromRow(row: MatchRow, prevState: CricketMatchState | null): {
  homeTeam: TeamInfo;
  awayTeam: TeamInfo;
} {
  if (prevState) {
    return { homeTeam: prevState.homeTeam, awayTeam: prevState.awayTeam };
  }
  throw new Error(`Match ${row.id} is missing initial team state snapshot.`);
}

async function settleOverPredictions(
  client: DbClient,
  matchId: string,
  cycleId: number,
  innings: 1 | 2,
  over: number,
  actualRuns: number,
): Promise<boolean> {
  const pendingRes = await client.query<{ id: string; bucket: PredictionBucket }>(
    `SELECT id, bucket
     FROM predictions
     WHERE match_id = $1 AND cycle_id = $2 AND innings = $3 AND over_num = $4 AND status = 'pending'
     FOR UPDATE`,
    [matchId, cycleId, innings, over],
  );
  if (pendingRes.rows.length === 0) return false;

  for (const row of pendingRes.rows) {
    const scored = scorePrediction(row.bucket, actualRuns);
    await client.query(
      `UPDATE predictions
       SET status = 'settled',
           actual_runs = $1,
           points = $2,
           exact_hit = $3,
           settled_at = NOW()
       WHERE id = $4 AND status = 'pending'`,
      [actualRuns, scored.points, scored.exactHit, row.id],
    );
  }
  return true;
}

async function voidUnstartedPredictions(
  client: DbClient,
  matchId: string,
  cycleId: number,
  innings: 1 | 2,
  fromOverInclusive: number,
): Promise<number> {
  const res = await client.query(
    `UPDATE predictions
     SET status = 'void',
         actual_runs = NULL,
         points = 0,
         exact_hit = FALSE,
         settled_at = NOW()
     WHERE match_id = $1
       AND cycle_id = $2
       AND innings = $3
       AND over_num >= $4
       AND status = 'pending'`,
    [matchId, cycleId, innings, fromOverInclusive],
  );
  return res.rowCount ?? 0;
}

/**
 * Commits exactly one delivery inside a single short PostgreSQL transaction:
 * 1. Lock matches row (FOR UPDATE) so seq increments strictly once across tabs/instances/admin steps.
 * 2. If requireDue is true, re-check next_due_at while holding the lock (prevents duplicate ticks in G1).
 * 3. Rotate seamlessly into a fresh cycle if the previous cycle already ended (never resetting seq).
 * 4. Apply pure deterministic cricket reducer.
 * 5. Insert ball row, durable commentary_job (with TTL, INCLUDING zero viewers),
 *    prediction settlements/voids, G2 innings summary, and outbox row.
 * 6. Commit immediately — never hold the lock during LLM, WebSocket, or push calls.
 */
export async function commitNextDelivery(
  pool: DbPool,
  matchId: string,
  options: {
    requireDue?: boolean;
    allowPaused?: boolean;
    forcedNowMs?: number;
    commentaryTtlMs?: number;
  } = {},
): Promise<CommittedDeliveryResult | null> {
  return withTransaction(pool, async (client) => {
    const matchRes = await client.query<MatchRow>(
      'SELECT * FROM matches WHERE id = $1 FOR UPDATE',
      [matchId],
    );
    const row = matchRes.rows[0];
    if (!row) return null;

    if (row.status === 'upcoming' || row.status === 'completed') return null;
    if (row.status === 'paused' && !options.allowPaused) return null;

    const nowMs = options.forcedNowMs ?? Date.now();
    if (options.requireDue && row.next_due_at) {
      const dueMs = new Date(row.next_due_at).getTime();
      if (nowMs < dueMs) {
        return null;
      }
    }

    let state = row.snapshot;
    let cycleId = Number(row.active_cycle_id);
    let cycleRotated = false;
    const prevCycleRow = await client.query<{ seed: string }>(
      'SELECT seed FROM match_cycles WHERE match_id = $1 AND cycle_id = $2',
      [matchId, cycleId],
    );
    let seedBase = prevCycleRow.rows[0]?.seed ?? `${matchId}-cycle-${cycleId}`;

    if (!state || state.phase === 'completed') {
      const { homeTeam, awayTeam } = makeTeamsFromRow(row, state);
      cycleId += 1;
      cycleRotated = true;
      seedBase = `${matchId}-c${cycleId}-${nowMs}`;
      const firstBattingIsHome = cycleId % 2 === 1;
      state = createInitialMatchState(matchId, cycleId, homeTeam, awayTeam, firstBattingIsHome);
      state.lastSeq = Number(row.last_seq);

      await client.query(
        `INSERT INTO match_cycles
           (match_id, cycle_id, status, seed, innings1_team, innings2_team, toss_summary, start_seq)
         VALUES ($1, $2, 'live', $3, $4, $5, $6, $7)`,
        [
          matchId,
          cycleId,
          seedBase,
          state.innings1.battingTeam,
          firstBattingIsHome ? awayTeam.name : homeTeam.name,
          `${state.innings1.battingTeam} won the simulated toss and chose to bat first.`,
          Number(row.last_seq) + 1,
        ],
      );
    }

    const nextSeq = Number(row.last_seq) + 1;
    const outcome = generateDeliveryOutcome(state, seedBase, nextSeq);
    const applied = applyDelivery(state, outcome, { seq: nextSeq, ts: nowMs });
    const nextState = applied.state;
    const ball = applied.ball;

    // 1. Insert immutable ball record
    await client.query(
      `INSERT INTO balls (
         match_id, seq, cycle_id, innings, over_num, ball_in_over, delivery_in_over,
         legal, free_hit, batter, non_striker, bowler, bat_runs, extra_type, extra_runs,
         runs, wicket, score_after, commentary, commentary_source, committed_ts
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         $8, $9, $10, $11, $12, $13, $14, $15,
         $16, $17, $18, $19, 'template', $20
       )`,
      [
        matchId,
        ball.seq,
        ball.cycleId,
        ball.innings,
        ball.over,
        ball.ballInOver,
        ball.deliveryInOver,
        ball.legal,
        ball.freeHit,
        ball.batter,
        ball.nonStriker,
        ball.bowler,
        ball.batRuns,
        ball.extras.type,
        ball.extras.runs,
        ball.runs,
        ball.wicket ? JSON.stringify(ball.wicket) : null,
        JSON.stringify(ball.score),
        ball.commentary,
        ball.ts,
      ],
    );

    // 2. Durable AI commentary job for EVERY delivery (including zero viewers), with TTL
    const ttlMs = options.commentaryTtlMs ?? 180_000;
    await client.query(
      `INSERT INTO commentary_jobs (match_id, seq, status, expires_at)
       VALUES ($1, $2, 'pending', to_timestamp($3 / 1000.0))
       ON CONFLICT (match_id, seq) DO NOTHING`,
      [matchId, ball.seq, nowMs + ttlMs],
    );

    // 3. Settle / void predictions inside the same transaction
    let settledWindow: CommittedDeliveryResult['settledWindow'] = null;
    let leaderboardChanged = false;

    const inningsJustEnded = applied.inningsEnded;
    if (applied.overEnded || inningsJustEnded !== null) {
      const targetInn =
        inningsJustEnded === 1
          ? nextState.innings1
          : inningsJustEnded === 2
            ? nextState.innings2
            : nextState.innings === 1
              ? nextState.innings1
              : nextState.innings2;
      const finishedOver = targetInn?.overs[targetInn.overs.length - 1];
      if (finishedOver && targetInn) {
        const didSettle = await settleOverPredictions(
          client,
          matchId,
          cycleId,
          targetInn.innings,
          finishedOver.over,
          finishedOver.runs,
        );
        if (didSettle) leaderboardChanged = true;
        settledWindow = {
          innings: targetInn.innings,
          over: finishedOver.over,
          actualRuns: finishedOver.runs,
          status: 'settled',
          settlementId: `${matchId}:${cycleId}:${targetInn.innings}:${finishedOver.over}`,
        };

        if (inningsJustEnded !== null) {
          const nextUnstartedOver = finishedOver.over + 1;
          await voidUnstartedPredictions(client, matchId, cycleId, targetInn.innings, nextUnstartedOver);
        }
      }
    }

    // 4. Generate deterministic G2 innings summary (3 verified highlights) on innings end
    let inningsSummary: InningsSummary | null = null;
    if (inningsJustEnded !== null) {
      inningsSummary = buildInningsSummary(
        nextState,
        inningsJustEnded,
        ball.seq,
        new Date(nowMs).toISOString(),
      );
      await client.query(
        `INSERT INTO innings_summaries (
           match_id, cycle_id, innings, as_of_seq, total_runs, total_wickets, overs,
           target, result_line, highlights, source, model
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'template', NULL)
         ON CONFLICT (match_id, cycle_id, innings) DO NOTHING`,
        [
          matchId,
          cycleId,
          inningsJustEnded,
          ball.seq,
          inningsSummary.totalRuns,
          inningsSummary.totalWickets,
          inningsSummary.overs,
          inningsSummary.target,
          inningsSummary.resultLine,
          JSON.stringify(inningsSummary.highlights),
        ],
      );
    }

    // 5. Update match_cycles row when innings 1 or full cycle completes
    if (inningsJustEnded === 1) {
      await client.query(
        `UPDATE match_cycles
         SET innings1_score = $1
         WHERE match_id = $2 AND cycle_id = $3`,
        [
          JSON.stringify({
            runs: nextState.innings1.runs,
            wickets: nextState.innings1.wickets,
            overs: nextState.innings1.overs.length === 20 ? '20.0' : ball.score.overs,
            legalBalls: nextState.innings1.legalBalls,
            runRate: ball.score.runRate,
          }),
          matchId,
          cycleId,
        ],
      );
    }
    if (applied.cycleEnded) {
      await client.query(
        `UPDATE match_cycles
         SET status = 'completed',
             innings2_score = $1,
             result_summary = $2,
             winner_team = $3,
             end_seq = $4,
             completed_at = NOW()
         WHERE match_id = $5 AND cycle_id = $6`,
        [
          JSON.stringify(ball.score),
          nextState.resultSummary,
          nextState.winnerTeam,
          ball.seq,
          matchId,
          cycleId,
        ],
      );
    }

    // 6. Persist updated match row + next_due_at atomically (drift-corrected cadence)
    const intervalMs = Math.max(500, Number(row.interval_ms));
    const nextDueMs = nowMs + intervalMs;
    await client.query(
      `UPDATE matches
       SET active_cycle_id = $1,
           last_seq = $2,
           last_ball_at = to_timestamp($3 / 1000.0),
           next_due_at = to_timestamp($4 / 1000.0),
           snapshot = $5,
           updated_at = NOW()
       WHERE id = $6`,
      [cycleId, nextSeq, nowMs, nextDueMs, JSON.stringify(nextState), matchId],
    );

    // 7. Record durable outbox entry for crash-between-commit-and-broadcast recovery
    await client.query(
      `INSERT INTO outbox_events (match_id, event_type, ref_seq, dedupe_key, payload)
       VALUES ($1, 'ball', $2, $3, $4)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [matchId, ball.seq, `ball:${matchId}:${ball.seq}`, JSON.stringify(ball)],
    );

    const leaderboard =
      leaderboardChanged || applied.overEnded || inningsJustEnded !== null
        ? await queryLeaderboard(client, matchId, cycleId)
        : null;

    const nextPredictableOver = computeNextPredictableOver(nextState);

    return {
      matchId,
      ball,
      snapshot: nextState,
      nextPredictableOver,
      settledWindow,
      leaderboard,
      inningsSummary,
      cycleRotated,
    };
  });
}

/**
 * Lossless archival policy (NEVER deletes deliveries!):
 * Completed cycles older than the active cycle + `keepHotCycles` (default 5) are
 * gzip-compressed into `ball_archives`, verified via round-trip decompression check,
 * and ONLY THEN removed from the hot `balls` table. Every ball remains permanently
 * replayable via `readReplayBallsPage()`. `seq` is never reset or reused.
 */
export async function archiveOldCompletedCycles(
  pool: DbPool,
  matchId: string,
  keepHotCycles = 5,
): Promise<{ archivedCycles: number[]; archivedBalls: number; savedBytes: number }> {
  return withTransaction(pool, async (client) => {
    const matchRes = await client.query<{ active_cycle_id: number }>(
      'SELECT active_cycle_id FROM matches WHERE id = $1 FOR UPDATE',
      [matchId],
    );
    const match = matchRes.rows[0];
    if (!match) return { archivedCycles: [], archivedBalls: 0, savedBytes: 0 };

    const oldRes = await client.query<{ cycle_id: number }>(
      `SELECT cycle_id
       FROM match_cycles
       WHERE match_id = $1
         AND status = 'completed'
         AND archived_at IS NULL
         AND cycle_id < $2
       ORDER BY completed_at DESC NULLS LAST, cycle_id DESC
       OFFSET $3`,
      [matchId, Number(match.active_cycle_id), keepHotCycles],
    );

    const archivedCycles: number[] = [];
    let archivedBalls = 0;
    let savedBytes = 0;

    for (const row of oldRes.rows) {
      const cycleId = Number(row.cycle_id);
      const ballsRes = await client.query<BallRow>(
        `SELECT * FROM balls
         WHERE match_id = $1 AND cycle_id = $2
         ORDER BY seq ASC`,
        [matchId, cycleId],
      );
      if (ballsRes.rows.length === 0) {
        await client.query(
          'UPDATE match_cycles SET archived_at = NOW() WHERE match_id = $1 AND cycle_id = $2',
          [matchId, cycleId],
        );
        continue;
      }

      const events = ballsRes.rows.map(ballRowToEvent);
      const { payload, uncompressedBytes, compressedBytes } = await compressBalls(events);

      // Integrity gate: verify exact round-trip before compacting hot rows
      const verified = await decompressBalls(payload);
      if (
        verified.length !== events.length ||
        verified[0]!.seq !== events[0]!.seq ||
        verified[verified.length - 1]!.seq !== events[events.length - 1]!.seq
      ) {
        throw new Error(`Archive integrity check failed for ${matchId} cycle ${cycleId}`);
      }

      await client.query(
        `INSERT INTO ball_archives (
           match_id, cycle_id, start_seq, end_seq, ball_count, encoding,
           payload, uncompressed_bytes, compressed_bytes
         ) VALUES ($1, $2, $3, $4, $5, 'gzip-json', $6, $7, $8)
         ON CONFLICT (match_id, cycle_id) DO NOTHING`,
        [
          matchId,
          cycleId,
          events[0]!.seq,
          events[events.length - 1]!.seq,
          events.length,
          payload,
          uncompressedBytes,
          compressedBytes,
        ],
      );

      // Move hot rows out of `balls` only after verified compressed archive is persisted
      await client.query('DELETE FROM balls WHERE match_id = $1 AND cycle_id = $2', [
        matchId,
        cycleId,
      ]);
      await client.query(
        'UPDATE match_cycles SET archived_at = NOW(), pruned_at = NULL WHERE match_id = $1 AND cycle_id = $2',
        [matchId, cycleId],
      );

      archivedCycles.push(cycleId);
      archivedBalls += events.length;
      savedBytes += Math.max(0, uncompressedBytes - compressedBytes);
    }

    if (archivedCycles.length > 0) {
      logger.info(
        { matchId, archivedCycles, archivedBalls, savedBytes },
        'Losslessly archived completed cycles to gzip ball_archives',
      );
    }

    return { archivedCycles, archivedBalls, savedBytes };
  });
}
