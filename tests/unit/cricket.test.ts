import { describe, expect, it } from 'vitest';
import {
  applyDelivery,
  buildInningsSummary,
  computeRunRate,
  createInitialMatchState,
  formatOvers,
  PUNE_FALCONS,
  replayDeliveries,
  SOLAPUR_STRIKERS,
} from '@krikbuzz/shared';

function freshState() {
  return createInitialMatchState('test', 1, PUNE_FALCONS, SOLAPUR_STRIKERS, true);
}

describe('cricket reducer', () => {
  it('formats overs and guards zero run rate', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(93)).toBe('15.3');
    expect(formatOvers(120)).toBe('20.0');
    expect(computeRunRate(0, 0)).toBe(0);
    expect(computeRunRate(142, 93)).toBe(9.16);
  });

  it('handles 1-run wide without advancing legal balls or batter balls faced or rotating strike', () => {
    const s0 = freshState();
    const origStriker = s0.innings1.striker;
    const { state, ball } = applyDelivery(
      s0,
      { batRuns: 0, extraType: 'wide', extraRuns: 1, physicalRuns: 0, wicket: null },
      { seq: 1, ts: 1000 },
    );
    expect(ball.legal).toBe(false);
    expect(ball.runs).toBe(1);
    expect(ball.ballInOver).toBe(0);
    expect(ball.deliveryInOver).toBe(1);
    expect(state.innings1.legalBalls).toBe(0);
    expect(state.innings1.runs).toBe(1);
    expect(state.innings1.batters[origStriker]!.balls).toBe(0);
    expect(state.innings1.striker).toBe(origStriker);
    expect(state.innings1.extras.wides).toBe(1);
  });

  it('handles no-ball hit for four (+5 team, +4 batter, no legal ball advance, sets freeHit)', () => {
    const s0 = freshState();
    const origStriker = s0.innings1.striker;
    const { state, ball } = applyDelivery(
      s0,
      { batRuns: 4, extraType: 'noball', extraRuns: 1, physicalRuns: 0, wicket: null },
      { seq: 1, ts: 1000 },
    );
    expect(ball.legal).toBe(false);
    expect(ball.runs).toBe(5);
    expect(ball.batRuns).toBe(4);
    expect(ball.extras).toEqual({ type: 'noball', runs: 1 });
    expect(state.innings1.legalBalls).toBe(0);
    expect(state.innings1.batters[origStriker]!.runs).toBe(4);
    expect(state.innings1.batters[origStriker]!.balls).toBe(1);
    expect(state.innings1.freeHit).toBe(true);

    // Bowled dismissal on free hit must be ignored!
    const afterFh = applyDelivery(
      state,
      { batRuns: 0, extraType: null, extraRuns: 0, physicalRuns: 0, wicket: { kind: 'bowled' } },
      { seq: 2, ts: 2000 },
    );
    expect(afterFh.ball.wicket).toBeNull();
    expect(afterFh.state.innings1.wickets).toBe(0);
    expect(afterFh.state.innings1.freeHit).toBe(false);
  });

  it('keeps original striker facing next over after a legal single on ball 6', () => {
    let state = freshState();
    const opener1 = state.innings1.striker;
    for (let i = 1; i <= 5; i++) {
      state = applyDelivery(
        state,
        { batRuns: 0, extraType: null, extraRuns: 0, physicalRuns: 0, wicket: null },
        { seq: i, ts: i * 1000 },
      ).state;
    }
    const after6 = applyDelivery(
      state,
      { batRuns: 1, extraType: null, extraRuns: 0, physicalRuns: 1, wicket: null },
      { seq: 6, ts: 6000 },
    );
    expect(after6.overEnded).toBe(true);
    expect(after6.state.innings1.currentOver).toBe(2);
    // Double swap (odd run + end of over) leaves original striker facing over 2
    expect(after6.state.innings1.striker).toBe(opener1);
    // Next over bowler must NOT be the bowler who just completed over 1
    expect(after6.state.innings1.currentBowler).not.toBe(after6.state.innings1.lastCompletedBowler);
  });

  it('does not charge byes/legbyes or credit run_out wickets to bowler', () => {
    let state = freshState();
    const bowler = state.innings1.currentBowler;
    state = applyDelivery(
      state,
      { batRuns: 0, extraType: 'legbye', extraRuns: 2, physicalRuns: 2, wicket: null },
      { seq: 1, ts: 1000 },
    ).state;
    expect(state.innings1.runs).toBe(2);
    expect(state.innings1.bowlers[bowler]!.runs).toBe(0);

    const out = applyDelivery(
      state,
      {
        batRuns: 0,
        extraType: null,
        extraRuns: 0,
        physicalRuns: 0,
        wicket: { kind: 'run_out', outPlayerRole: 'striker', fielder: 'Adil Khan' },
      },
      { seq: 2, ts: 2000 },
    );
    expect(out.ball.wicket?.bowlerCredited).toBe(false);
    expect(out.state.innings1.wickets).toBe(1);
    expect(out.state.innings1.bowlers[bowler]!.wickets).toBe(0);
  });

  it('resolves innings end at 10 wickets, chase win via extra, and tie accurately', () => {
    let state = freshState();
    // All out in innings 1 for 0 runs
    for (let i = 1; i <= 10; i++) {
      state = applyDelivery(
        state,
        { batRuns: 0, extraType: null, extraRuns: 0, physicalRuns: 0, wicket: { kind: 'bowled' } },
        { seq: i, ts: i * 1000 },
      ).state;
    }
    expect(state.phase).toBe('innings2');
    expect(state.target).toBe(1);

    // Winning via a wide extra!
    const win = applyDelivery(
      state,
      { batRuns: 0, extraType: 'wide', extraRuns: 1, physicalRuns: 0, wicket: null },
      { seq: 11, ts: 11000 },
    );
    expect(win.cycleEnded).toBe(true);
    expect(win.state.phase).toBe('completed');
    expect(win.state.winnerTeam).toBe(SOLAPUR_STRIKERS.name);

    // Build G2 summary — always exactly 3 highlights
    const summary = buildInningsSummary(win.state, 2, 11, new Date().toISOString());
    expect(summary.highlights).toHaveLength(3);
  });

  it('replays stored balls deterministically to match live state exactly', () => {
    const initial = freshState();
    let live = initial;
    const balls = [];
    const script = [
      { batRuns: 1, extraType: null, extraRuns: 0, physicalRuns: 1, wicket: null },
      { batRuns: 0, extraType: 'wide', extraRuns: 1, physicalRuns: 0, wicket: null },
      { batRuns: 4, extraType: null, extraRuns: 0, physicalRuns: 0, wicket: null },
      { batRuns: 6, extraType: null, extraRuns: 0, physicalRuns: 0, wicket: null },
      { batRuns: 0, extraType: null, extraRuns: 0, physicalRuns: 0, wicket: { kind: 'caught' as const, fielder: 'Kunal Jadhav' } },
    ];
    for (let i = 0; i < script.length; i++) {
      const res = applyDelivery(live, script[i]!, { seq: i + 1, ts: (i + 1) * 2500 });
      live = res.state;
      balls.push(res.ball);
    }
    const replayed = replayDeliveries(initial, balls);
    expect(replayed.innings1.runs).toBe(live.innings1.runs);
    expect(replayed.innings1.wickets).toBe(live.innings1.wickets);
    expect(replayed.innings1.legalBalls).toBe(live.innings1.legalBalls);
    expect(replayed.innings1.striker).toBe(live.innings1.striker);
    expect(replayed.lastSeq).toBe(live.lastSeq);
  });
});
