import type {
  BallEvent,
  ChatMessage,
  InningsSummary,
  LeaderboardRow,
  MatchSnapshotResponse,
  NextPredictableOver,
} from '@krikbuzz/shared';

export type ConnectionState = 'connecting' | 'catching_up' | 'live' | 'reconnecting' | 'offline';

export interface LiveMatchState {
  matchId: string;
  snapshot: MatchSnapshotResponse | null;
  lastAppliedSeq: number;
  balls: BallEvent[];
  bufferedGapBalls: Record<number, BallEvent>;
  chatMessages: ChatMessage[];
  leaderboard: LeaderboardRow[];
  summaries: InningsSummary[];
  nextPredictableOver: NextPredictableOver | null;
  lastSettledBanner: {
    innings: 1 | 2;
    over: number;
    actualRuns: number | null;
    settlementId: string;
  } | null;
  connections: number;
  connectionState: ConnectionState;
  lastEventFlash: { kind: 'four' | 'six' | 'wicket'; key: number } | null;
  isOfflineCached: boolean;
  cachedAt: string | null;
}

export type LiveAction =
  | { type: 'INIT_SNAPSHOT'; snapshot: MatchSnapshotResponse; isOfflineCached?: boolean; cachedAt?: string | null }
  | { type: 'SET_CONNECTION'; state: ConnectionState }
  | { type: 'APPLY_BALL'; ball: BallEvent; isCatchUp: boolean }
  | { type: 'MERGE_BALLS'; balls: BallEvent[] }
  | { type: 'PATCH_COMMENTARY'; ballSeq: number; commentary: string; source: 'template' | 'ai' }
  | { type: 'SET_CHAT'; messages: ChatMessage[] }
  | { type: 'ADD_CHAT'; message: ChatMessage }
  | { type: 'CLEAR_CHAT' }
  | { type: 'SET_LEADERBOARD'; leaderboard: LeaderboardRow[] }
  | {
      type: 'SET_PREDICTION_STATE';
      nextPredictableOver: NextPredictableOver | null;
      settledWindow?: {
        innings: 1 | 2;
        over: number;
        actualRuns: number | null;
        status: 'settled' | 'void';
        settlementId: string;
      } | null;
    }
  | { type: 'SET_SUMMARIES'; summaries: InningsSummary[] }
  | { type: 'ADD_SUMMARY'; summary: InningsSummary }
  | { type: 'SET_PRESENCE'; connections: number }
  | { type: 'PREPEND_OLDER_BALLS'; balls: BallEvent[] };

const MAX_MOUNTED_BALLS = 200;

export function createInitialLiveState(matchId: string): LiveMatchState {
  return {
    matchId,
    snapshot: null,
    lastAppliedSeq: 0,
    balls: [],
    bufferedGapBalls: {},
    chatMessages: [],
    leaderboard: [],
    summaries: [],
    nextPredictableOver: null,
    lastSettledBanner: null,
    connections: 0,
    connectionState: 'connecting',
    lastEventFlash: null,
    isOfflineCached: false,
    cachedAt: null,
  };
}

function dedupeAndSortBalls(balls: BallEvent[]): BallEvent[] {
  const map = new Map<number, BallEvent>();
  for (const b of balls) {
    const existing = map.get(b.seq);
    if (!existing) {
      map.set(b.seq, b);
    } else if (b.commentarySource === 'ai' && existing.commentarySource !== 'ai') {
      map.set(b.seq, b);
    }
  }
  return [...map.values()].sort((a, b) => a.seq - b.seq).slice(-MAX_MOUNTED_BALLS);
}

function updateSnapshotWithBall(snap: MatchSnapshotResponse | null, ball: BallEvent): MatchSnapshotResponse | null {
  if (!snap) return snap;
  const isNewCycle = ball.cycleId !== snap.cycleId;
  const isNewInnings = isNewCycle || ball.innings !== snap.innings;
  const isNewOver = isNewInnings || ball.over !== snap.over;

  const currentOverBalls = isNewOver
    ? [ball]
    : [...snap.currentOverBalls.filter((b) => b.seq !== ball.seq), ball].sort(
        (a, b) => a.seq - b.seq,
      );

  const nextLegalBalls = ball.score.legalBalls;
  const target = isNewCycle ? null : ball.innings === 1 ? null : snap.target;
  const runsNeeded = target !== null ? Math.max(0, target - ball.score.runs) : null;
  const ballsRemaining = Math.max(0, 120 - nextLegalBalls);
  const requiredRunRate =
    runsNeeded !== null && ballsRemaining > 0
      ? Math.round((runsNeeded * 600) / ballsRemaining) / 100
      : runsNeeded === 0
        ? 0
        : null;

  const chaseLine =
    ball.innings === 2 && target !== null && runsNeeded !== null
      ? runsNeeded === 0
        ? `${snap.battingTeam.shortName} reached the target!`
        : `Need ${runsNeeded} from ${ballsRemaining} ${ballsRemaining === 1 ? 'ball' : 'balls'}`
      : `First innings · ${ballsRemaining} ${ballsRemaining === 1 ? 'ball' : 'balls'} left`;

  const nextOver =
    ball.innings === 2 && (runsNeeded === 0 || ball.score.wickets >= 10 || nextLegalBalls >= 120)
      ? null
      : ball.over < 20
        ? { cycleId: ball.cycleId, innings: ball.innings, over: ball.over + 1 }
        : ball.innings === 1
          ? { cycleId: ball.cycleId, innings: 2 as const, over: 1 }
          : null;

  return {
    ...snap,
    cycleId: ball.cycleId,
    lastSeq: Math.max(snap.lastSeq, ball.seq),
    innings: ball.innings,
    over: ball.over,
    score: ball.score,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    chaseLine,
    nextPredictableOver: nextOver,
    currentOverBalls,
    lastBall: ball,
    phase: ball.innings === 2 ? 'innings2' : 'innings1',
    // Clear stale crease players immediately across innings/cycle changes until fresh snapshot arrives
    striker: isNewInnings ? null : snap.striker,
    nonStriker: isNewInnings ? null : snap.nonStriker,
    // Keep bowler name in sync with the actual delivery bowler immediately while refresh fetches exact figures
    currentBowler: isNewInnings
      ? null
      : snap.currentBowler && snap.currentBowler.name === ball.bowler
        ? snap.currentBowler
        : {
            name: ball.bowler,
            legalBalls: ball.legal ? 1 : 0,
            overs: ball.legal ? '0.1' : '0.0',
            maidens: 0,
            runs: ball.extras.type === 'bye' || ball.extras.type === 'legbye' ? 0 : ball.runs,
            wickets: ball.wicket && ball.wicket.kind !== 'run_out' ? 1 : 0,
            economy: 0,
          },
    // Clear stale previous-game summary & result metadata immediately when a new cycle starts
    innings1Summary: isNewCycle ? null : snap.innings1Summary,
    resultSummary: isNewCycle ? null : snap.resultSummary,
    winnerTeam: isNewCycle ? null : snap.winnerTeam,
  };
}

export function liveMatchReducer(state: LiveMatchState, action: LiveAction): LiveMatchState {
  switch (action.type) {
    case 'INIT_SNAPSHOT': {
      const snap = action.snapshot;
      const mergedBalls = dedupeAndSortBalls([...state.balls, ...snap.recentBalls]);
      return {
        ...state,
        matchId: snap.id,
        snapshot: snap,
        lastAppliedSeq: Math.max(state.lastAppliedSeq, snap.lastSeq),
        balls: mergedBalls,
        nextPredictableOver: snap.nextPredictableOver,
        connections: snap.connections,
        isOfflineCached: Boolean(action.isOfflineCached),
        cachedAt: action.cachedAt ?? null,
      };
    }

    case 'SET_CONNECTION':
      return { ...state, connectionState: action.state };

    case 'APPLY_BALL': {
      const ball = action.ball;
      // Ignore already-applied duplicate deliveries
      if (ball.seq <= state.lastAppliedSeq) {
        return state;
      }
      // If there is a gap, buffer this delivery until REST gap repair fills the missing seqs
      if (state.lastAppliedSeq > 0 && ball.seq > state.lastAppliedSeq + 1) {
        return {
          ...state,
          bufferedGapBalls: {
            ...state.bufferedGapBalls,
            [ball.seq]: ball,
          },
        };
      }

      const nextBalls = dedupeAndSortBalls([...state.balls, ball]);
      let nextSnapshot = updateSnapshotWithBall(state.snapshot, ball);
      let nextSeq = ball.seq;
      const remainingBuffer = { ...state.bufferedGapBalls };

      // Drain any contiguous buffered deliveries
      while (remainingBuffer[nextSeq + 1]) {
        const nextBall = remainingBuffer[nextSeq + 1]!;
        delete remainingBuffer[nextSeq + 1];
        nextBalls.push(nextBall);
        nextSnapshot = updateSnapshotWithBall(nextSnapshot, nextBall);
        nextSeq = nextBall.seq;
      }

      const flashKind =
        !action.isCatchUp && ball.wicket
          ? 'wicket'
          : !action.isCatchUp && ball.batRuns === 6
            ? 'six'
            : !action.isCatchUp && ball.batRuns === 4
              ? 'four'
              : null;

      return {
        ...state,
        snapshot: nextSnapshot,
        lastAppliedSeq: nextSeq,
        balls: dedupeAndSortBalls(nextBalls),
        bufferedGapBalls: remainingBuffer,
        nextPredictableOver: nextSnapshot?.nextPredictableOver ?? state.nextPredictableOver,
        lastEventFlash: flashKind ? { kind: flashKind, key: ball.seq } : state.lastEventFlash,
        isOfflineCached: false,
      };
    }

    case 'MERGE_BALLS': {
      if (action.balls.length === 0) return state;
      let nextState = state;
      const sorted = [...action.balls, ...Object.values(state.bufferedGapBalls)].sort(
        (a, b) => a.seq - b.seq,
      );
      nextState = { ...nextState, bufferedGapBalls: {} };
      for (const b of sorted) {
        nextState = liveMatchReducer(nextState, { type: 'APPLY_BALL', ball: b, isCatchUp: true });
      }
      return nextState;
    }

    case 'PREPEND_OLDER_BALLS': {
      const merged = dedupeAndSortBalls([...action.balls, ...state.balls]);
      return { ...state, balls: merged };
    }

    case 'PATCH_COMMENTARY': {
      const balls = state.balls.map((b) =>
        b.seq === action.ballSeq
          ? { ...b, commentary: action.commentary, commentarySource: action.source }
          : b,
      );
      const snapshot = state.snapshot
        ? {
            ...state.snapshot,
            currentOverBalls: state.snapshot.currentOverBalls.map((b) =>
              b.seq === action.ballSeq
                ? { ...b, commentary: action.commentary, commentarySource: action.source }
                : b,
            ),
            lastBall:
              state.snapshot.lastBall?.seq === action.ballSeq
                ? {
                    ...state.snapshot.lastBall,
                    commentary: action.commentary,
                    commentarySource: action.source,
                  }
                : state.snapshot.lastBall,
          }
        : null;
      return { ...state, balls, snapshot };
    }

    case 'SET_CHAT':
      return { ...state, chatMessages: action.messages };

    case 'ADD_CHAT': {
      const exists = state.chatMessages.some(
        (m) =>
          m.id === action.message.id ||
          (Boolean(action.message.clientRequestId) &&
            m.clientRequestId === action.message.clientRequestId &&
            m.userId === action.message.userId),
      );
      if (exists) return state;
      return { ...state, chatMessages: [...state.chatMessages, action.message].slice(-120) };
    }

    case 'CLEAR_CHAT':
      return { ...state, chatMessages: [] };

    case 'SET_LEADERBOARD':
      return { ...state, leaderboard: action.leaderboard };

    case 'SET_PREDICTION_STATE':
      return {
        ...state,
        nextPredictableOver: action.nextPredictableOver,
        lastSettledBanner: action.settledWindow
          ? {
              innings: action.settledWindow.innings,
              over: action.settledWindow.over,
              actualRuns: action.settledWindow.actualRuns,
              settlementId: action.settledWindow.settlementId,
            }
          : state.lastSettledBanner,
      };

    case 'SET_SUMMARIES':
      return { ...state, summaries: action.summaries };

    case 'ADD_SUMMARY': {
      const rest = state.summaries.filter(
        (s) => !(s.cycleId === action.summary.cycleId && s.innings === action.summary.innings),
      );
      return { ...state, summaries: [action.summary, ...rest].slice(0, 6) };
    }

    case 'SET_PRESENCE':
      return { ...state, connections: action.connections };
  }
}
