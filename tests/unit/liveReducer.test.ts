import { describe, expect, it } from 'vitest';
import { type BallEvent } from '@krikbuzz/shared';
import { createInitialLiveState, liveMatchReducer } from '../../client/src/lib/liveReducer.js';

function makeBall(seq: number, runs = 1): BallEvent {
  return {
    type: 'ball',
    seq,
    matchId: 'demo',
    cycleId: 1,
    innings: 1,
    over: Math.floor((seq - 1) / 6) + 1,
    ballInOver: ((seq - 1) % 6) + 1,
    ball: ((seq - 1) % 6) + 1,
    deliveryInOver: ((seq - 1) % 6) + 1,
    legal: true,
    freeHit: false,
    batter: 'Vikram Bhosale',
    nonStriker: 'Nikhil Sawant',
    bowler: 'Kunal Jadhav',
    batRuns: runs,
    extras: { type: null, runs: 0 },
    runs,
    wicket: null,
    commentary: `Ball ${seq}`,
    commentarySource: 'template',
    ts: seq * 2500,
    score: { runs: seq, wickets: 0, overs: `0.${seq % 6}`, legalBalls: seq, runRate: 6 },
  };
}

describe('liveMatchReducer ordering & replay', () => {
  it('handles race: 41 applied, 45 arrives (gap buffered), 42..44 merged, dup 44 ignored -> exact 41..45', () => {
    let s = createInitialLiveState('demo');
    s = liveMatchReducer(s, { type: 'APPLY_BALL', ball: makeBall(41), isCatchUp: true });
    expect(s.lastAppliedSeq).toBe(41);

    // 45 arrives early -> buffered, does NOT advance cursor!
    s = liveMatchReducer(s, { type: 'APPLY_BALL', ball: makeBall(45), isCatchUp: false });
    expect(s.lastAppliedSeq).toBe(41);
    expect(s.bufferedGapBalls[45]).toBeDefined();

    // REST gap repair returns 42, 43, 44 + duplicate 44
    s = liveMatchReducer(s, {
      type: 'MERGE_BALLS',
      balls: [makeBall(42), makeBall(43), makeBall(44), makeBall(44)],
    });

    expect(s.lastAppliedSeq).toBe(45);
    expect(s.balls.map((b) => b.seq)).toEqual([41, 42, 43, 44, 45]);
    expect(Object.keys(s.bufferedGapBalls)).toHaveLength(0);
  });

  it('patches delayed commentary strictly by ballSeq without shifting rows', () => {
    let s = createInitialLiveState('demo');
    s = liveMatchReducer(s, { type: 'APPLY_BALL', ball: makeBall(1), isCatchUp: true });
    s = liveMatchReducer(s, { type: 'APPLY_BALL', ball: makeBall(2), isCatchUp: true });
    s = liveMatchReducer(s, {
      type: 'PATCH_COMMENTARY',
      ballSeq: 1,
      commentary: 'Upgraded AI commentary line.',
      source: 'ai',
    });
    expect(s.balls[0]!.commentary).toBe('Upgraded AI commentary line.');
    expect(s.balls[0]!.commentarySource).toBe('ai');
    expect(s.balls[1]!.commentarySource).toBe('template');
  });

  it('dedupes chat messages by clientRequestId and suppresses flash on catch-up', () => {
    let s = createInitialLiveState('demo');
    s = liveMatchReducer(s, { type: 'APPLY_BALL', ball: makeBall(1, 6), isCatchUp: true });
    expect(s.lastEventFlash).toBeNull();

    const msg = {
      id: 'm1',
      matchId: 'demo',
      userId: 'u1',
      userName: 'Amey',
      initials: 'AM',
      text: 'Nice six!',
      moderationSource: 'local-fallback' as const,
      createdAt: new Date().toISOString(),
      clientRequestId: 'req-123',
    };
    s = liveMatchReducer(s, { type: 'ADD_CHAT', message: msg });
    s = liveMatchReducer(s, { type: 'ADD_CHAT', message: { ...msg, id: 'm1-dup' } });
    expect(s.chatMessages).toHaveLength(1);
  });
});
