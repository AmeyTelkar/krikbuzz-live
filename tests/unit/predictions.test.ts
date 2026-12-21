import { describe, expect, it } from 'vitest';
import {
  applyDelivery,
  computeNextPredictableOver,
  createInitialMatchState,
  PUNE_FALCONS,
  scorePrediction,
  SOLAPUR_STRIKERS,
  type PredictionBucket,
} from '@krikbuzz/shared';

describe('prediction scoring — all 9 bucket combinations and boundaries', () => {
  const cases: Array<[PredictionBucket, number, number, boolean]> = [
    ['0-5', 0, 10, true],
    ['0-5', 5, 10, true],
    ['0-5', 6, 3, false],
    ['0-5', 10, 3, false],
    ['0-5', 11, 0, false],
    ['6-10', 5, 3, false],
    ['6-10', 6, 10, true],
    ['6-10', 10, 10, true],
    ['6-10', 11, 3, false],
    ['11+', 5, 0, false],
    ['11+', 6, 3, false],
    ['11+', 10, 3, false],
    ['11+', 11, 10, true],
    ['11+', 24, 10, true],
  ];

  for (const [pick, actual, expectedPts, expectedExact] of cases) {
    it(`scores pick "${pick}" with actual ${actual} -> ${expectedPts} pts`, () => {
      const res = scorePrediction(pick, actual);
      expect(res.points).toBe(expectedPts);
      expect(res.exactHit).toBe(expectedExact);
    });
  }
});

describe('nextPredictableOver window rules', () => {
  it('opens over 1 before any delivery and locks it on the very first wide', () => {
    const s0 = createInitialMatchState('demo', 1, PUNE_FALCONS, SOLAPUR_STRIKERS, true);
    expect(computeNextPredictableOver(s0)).toEqual({ cycleId: 1, innings: 1, over: 1 });

    // Wide before any legal ball MUST lock over 1 immediately!
    const afterWide = applyDelivery(
      s0,
      { batRuns: 0, extraType: 'wide', extraRuns: 1, physicalRuns: 0, wicket: null },
      { seq: 1, ts: 1000 },
    ).state;
    expect(computeNextPredictableOver(afterWide)).toEqual({ cycleId: 1, innings: 1, over: 2 });
  });

  it('exposes over 17 at 15.3 and still at 16.0 until first ball of over 17', () => {
    let s = createInitialMatchState('demo', 1, PUNE_FALCONS, SOLAPUR_STRIKERS, true);
    for (let i = 1; i <= 93; i++) {
      s = applyDelivery(
        s,
        { batRuns: 1, extraType: null, extraRuns: 0, physicalRuns: 1, wicket: null },
        { seq: i, ts: i * 1000 },
      ).state;
    }
    expect(s.innings1.legalBalls).toBe(93); // 15.3
    expect(computeNextPredictableOver(s)).toEqual({ cycleId: 1, innings: 1, over: 17 });

    // Finish over 16 -> now at 16.0 (96 legal balls), over 17 still unbowled
    for (let i = 94; i <= 96; i++) {
      s = applyDelivery(
        s,
        { batRuns: 0, extraType: null, extraRuns: 0, physicalRuns: 0, wicket: null },
        { seq: i, ts: i * 1000 },
      ).state;
    }
    expect(s.innings1.legalBalls).toBe(96);
    expect(computeNextPredictableOver(s)).toEqual({ cycleId: 1, innings: 1, over: 17 });

    // Bowl first ball of over 17 -> immediately moves to over 18
    s = applyDelivery(
      s,
      { batRuns: 0, extraType: null, extraRuns: 0, physicalRuns: 0, wicket: null },
      { seq: 97, ts: 97000 },
    ).state;
    expect(computeNextPredictableOver(s)).toEqual({ cycleId: 1, innings: 1, over: 18 });
  });

  it('exposes innings 2 over 1 during over 20 of innings 1', () => {
    let s = createInitialMatchState('demo', 1, PUNE_FALCONS, SOLAPUR_STRIKERS, true);
    // 19 overs + 1 legal ball = 115 legal balls (inside over 20)
    for (let i = 1; i <= 115; i++) {
      s = applyDelivery(
        s,
        { batRuns: 0, extraType: null, extraRuns: 0, physicalRuns: 0, wicket: null },
        { seq: i, ts: i * 1000 },
      ).state;
    }
    expect(s.innings1.currentOver).toBe(20);
    expect(computeNextPredictableOver(s)).toEqual({ cycleId: 1, innings: 2, over: 1 });
  });
});
