import type { CricketMatchState, NextPredictableOver, PredictionBucket } from './schemas.js';

export const PREDICTION_BUCKETS: readonly PredictionBucket[] = ['0-5', '6-10', '11+'] as const;

export function bucketIndex(bucket: PredictionBucket): 0 | 1 | 2 {
  switch (bucket) {
    case '0-5':
      return 0;
    case '6-10':
      return 1;
    case '11+':
      return 2;
  }
}

export function bucketForRuns(totalRuns: number): PredictionBucket {
  if (totalRuns <= 5) return '0-5';
  if (totalRuns <= 10) return '6-10';
  return '11+';
}

/**
 * Scoring rule: 10 points exact (distance 0), 3 points adjacent (distance 1), 0 otherwise.
 */
export function scorePrediction(
  picked: PredictionBucket,
  actualRuns: number,
): { actualBucket: PredictionBucket; points: number; exactHit: boolean } {
  const actualBucket = bucketForRuns(actualRuns);
  const distance = Math.abs(bucketIndex(picked) - bucketIndex(actualBucket));
  if (distance === 0) {
    return { actualBucket, points: 10, exactHit: true };
  }
  if (distance === 1) {
    return { actualBucket, points: 3, exactHit: false };
  }
  return { actualBucket, points: 0, exactHit: false };
}

/**
 * Authoritative 1-based next predictable over rule:
 * - Before any delivery in innings 1 (0.0): { cycleId, innings: 1, over: 1 }
 * - After 15.3 (legalBalls=93, currentOver=16, deliveries in over 16 > 0): next is over 17
 * - At 16.0 (legalBalls=96, over 17 has NO deliveries yet incl. extras): next is over 17
 * - Once ANY delivery (even wide/no-ball) exists in over 17: next is over 18
 * - During over 20 of innings 1: next is { cycleId, innings: 2, over: 1 }
 * - During over 20 of innings 2 or when match is completed: null
 */
export function computeNextPredictableOver(
  state: Pick<CricketMatchState, 'cycleId' | 'phase' | 'innings' | 'innings1' | 'innings2'>,
): NextPredictableOver | null {
  if (state.phase === 'completed') {
    return null;
  }

  const active = state.innings === 1 ? state.innings1 : state.innings2;
  if (!active) {
    return { cycleId: state.cycleId, innings: 1, over: 1 };
  }

  if (active.completed) {
    if (state.innings === 1) {
      return { cycleId: state.cycleId, innings: 2, over: 1 };
    }
    return null;
  }

  // If the current over has zero deliveries (including wides/no-balls), it is still open!
  if (active.currentOverDeliveries === 0 && active.currentOver <= 20) {
    return {
      cycleId: state.cycleId,
      innings: active.innings,
      over: active.currentOver,
    };
  }

  // Otherwise the current over is locked; point to the next over.
  const nextOver = active.currentOver + 1;
  if (nextOver <= 20) {
    return {
      cycleId: state.cycleId,
      innings: active.innings,
      over: nextOver,
    };
  }

  // We are inside over 20 of innings 1 -> expose innings 2 over 1.
  if (active.innings === 1) {
    return {
      cycleId: state.cycleId,
      innings: 2,
      over: 1,
    };
  }

  // Inside over 20 of innings 2 -> no upcoming over.
  return null;
}
