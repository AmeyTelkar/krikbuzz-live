import {
  computeChaseLine,
  computeNextPredictableOver,
  computeRunRate,
  formatOvers,
  toInningsScorecard,
  type BallEvent,
  type CricketMatchState,
  type MatchSnapshotResponse,
} from '@krikbuzz/shared';

export interface MatchRow {
  id: string;
  title: string;
  short_title: string;
  venue: string;
  format: string;
  status: 'live' | 'completed' | 'upcoming' | 'paused';
  is_demo: boolean;
  is_sandbox: boolean;
  is_simulated: boolean;
  team_home_id: string;
  team_home_name: string;
  team_home_short: string;
  team_home_color: string;
  team_away_id: string;
  team_away_name: string;
  team_away_short: string;
  team_away_color: string;
  scheduled_at: Date | string | null;
  active_cycle_id: number;
  last_seq: number;
  last_ball_at: Date | string | null;
  next_due_at: Date | string | null;
  interval_ms: number;
  snapshot: CricketMatchState | null;
}

export interface BallRow {
  match_id: string;
  seq: number;
  cycle_id: number;
  innings: 1 | 2;
  over_num: number;
  ball_in_over: number;
  delivery_in_over: number;
  legal: boolean;
  free_hit: boolean;
  batter: string;
  non_striker: string;
  bowler: string;
  bat_runs: number;
  extra_type: 'wide' | 'noball' | 'bye' | 'legbye' | null;
  extra_runs: number;
  runs: number;
  wicket: BallEvent['wicket'];
  score_after: BallEvent['score'];
  commentary: string;
  commentary_source: 'template' | 'ai';
  commentary_model: string | null;
  committed_ts: string | number;
}

export function ballRowToEvent(row: BallRow): BallEvent {
  return {
    type: 'ball',
    seq: Number(row.seq),
    matchId: row.match_id,
    cycleId: Number(row.cycle_id),
    innings: row.innings,
    over: Number(row.over_num),
    ballInOver: Number(row.ball_in_over),
    ball: Number(row.ball_in_over),
    deliveryInOver: Number(row.delivery_in_over),
    legal: row.legal,
    freeHit: row.free_hit,
    batter: row.batter,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    batRuns: Number(row.bat_runs),
    extras: {
      type: row.extra_type,
      runs: Number(row.extra_runs),
    },
    runs: Number(row.runs),
    wicket: row.wicket ?? null,
    commentary: row.commentary,
    commentarySource: row.commentary_source,
    ts: Number(row.committed_ts),
    score: row.score_after,
  };
}

export function buildMatchSnapshot(
  row: MatchRow,
  recentBalls: BallEvent[],
  connections: number,
): MatchSnapshotResponse {
  const state = row.snapshot;
  const serverTime = Date.now();

  if (!state) {
    const emptyScore = { runs: 0, wickets: 0, overs: '0.0', legalBalls: 0, runRate: 0 };
    const emptyCard = {
      innings: 1 as const,
      battingTeam: row.team_home_name,
      battingShort: row.team_home_short,
      bowlingTeam: row.team_away_name,
      bowlingShort: row.team_away_short,
      score: emptyScore,
      completed: false,
      completedReason: null,
      batters: [],
      bowlers: [],
      extras: { wides: 0, noballs: 0, byes: 0, legbyes: 0, total: 0 },
      fallOfWickets: [],
      overs: [],
      currentPartnership: { batter1: '', batter2: '', runs: 0, balls: 0, current: false },
      bestPartnership: { batter1: '', batter2: '', runs: 0, balls: 0, current: false },
      fours: 0,
      sixes: 0,
      dots: 0,
    };
    return {
      id: row.id,
      title: row.title,
      shortTitle: row.short_title,
      venue: row.venue,
      format: row.format,
      status: row.status,
      isDemo: row.is_demo,
      isSandbox: row.is_sandbox,
      isSimulated: row.is_simulated,
      cycleId: row.active_cycle_id,
      lastSeq: row.last_seq,
      innings: 1,
      over: 1,
      phase: 'innings1',
      score: emptyScore,
      target: null,
      runsNeeded: null,
      ballsRemaining: 120,
      requiredRunRate: null,
      chaseLine:
        row.status === 'upcoming'
          ? 'Fixture scheduled — play has not started yet.'
          : 'Waiting for first delivery.',
      resultSummary: null,
      winnerTeam: null,
      nextPredictableOver:
        row.status === 'upcoming'
          ? null
          : { cycleId: row.active_cycle_id, innings: 1, over: 1 },
      homeTeam: {
        id: row.team_home_id,
        name: row.team_home_name,
        shortName: row.team_home_short,
        color: row.team_home_color,
      },
      awayTeam: {
        id: row.team_away_id,
        name: row.team_away_name,
        shortName: row.team_away_short,
        color: row.team_away_color,
      },
      battingTeam: { name: row.team_home_name, shortName: row.team_home_short },
      bowlingTeam: { name: row.team_away_name, shortName: row.team_away_short },
      innings1Summary: null,
      striker: null,
      nonStriker: null,
      currentBowler: null,
      freeHit: false,
      currentOverBalls: [],
      recentBalls,
      lastBall: recentBalls[recentBalls.length - 1] ?? null,
      scorecard: { innings1: emptyCard, innings2: null },
      connections,
      serverTime,
    };
  }

  const active = state.innings === 1 ? state.innings1 : state.innings2 ?? state.innings1;
  const chase = computeChaseLine(state);
  const score = {
    runs: active.runs,
    wickets: active.wickets,
    overs: formatOvers(active.legalBalls),
    legalBalls: active.legalBalls,
    runRate: computeRunRate(active.runs, active.legalBalls),
  };

  // Overlay latest commentary from persisted recent balls onto currentOverBalls so UI stays consistent
  const commentaryBySeq = new Map<number, BallEvent>();
  for (const b of recentBalls) {
    commentaryBySeq.set(b.seq, b);
  }
  const currentOverBalls = state.currentOverBalls.map((b) => commentaryBySeq.get(b.seq) ?? b);
  const nextPredictableOver =
    row.status === 'completed' || row.status === 'upcoming'
      ? null
      : computeNextPredictableOver(state);

  return {
    id: row.id,
    title: row.title,
    shortTitle: row.short_title,
    venue: row.venue,
    format: row.format,
    status: row.status,
    isDemo: row.is_demo,
    isSandbox: row.is_sandbox,
    isSimulated: row.is_simulated,
    cycleId: state.cycleId,
    lastSeq: row.last_seq,
    innings: state.innings,
    over: active.currentOver,
    phase: state.phase,
    score,
    target: state.target,
    runsNeeded: chase.runsNeeded,
    ballsRemaining: chase.ballsRemaining,
    requiredRunRate: chase.requiredRunRate,
    chaseLine: chase.chaseLine,
    resultSummary: state.resultSummary,
    winnerTeam: state.winnerTeam,
    nextPredictableOver,
    homeTeam: {
      id: row.team_home_id,
      name: row.team_home_name,
      shortName: row.team_home_short,
      color: row.team_home_color,
    },
    awayTeam: {
      id: row.team_away_id,
      name: row.team_away_name,
      shortName: row.team_away_short,
      color: row.team_away_color,
    },
    battingTeam: { name: active.battingTeam, shortName: active.battingShort },
    bowlingTeam: { name: active.bowlingTeam, shortName: active.bowlingShort },
    innings1Summary:
      state.innings === 2 || state.innings1.completed
        ? {
            battingTeam: state.innings1.battingTeam,
            battingShort: state.innings1.battingShort,
            score: {
              runs: state.innings1.runs,
              wickets: state.innings1.wickets,
              overs: formatOvers(state.innings1.legalBalls),
              legalBalls: state.innings1.legalBalls,
              runRate: computeRunRate(state.innings1.runs, state.innings1.legalBalls),
            },
          }
        : null,
    striker: active.batters[active.striker] ?? null,
    nonStriker: active.batters[active.nonStriker] ?? null,
    currentBowler: active.bowlers[active.currentBowler] ?? null,
    freeHit: active.freeHit,
    currentOverBalls,
    recentBalls,
    lastBall: recentBalls[recentBalls.length - 1] ?? null,
    scorecard: {
      innings1: toInningsScorecard(state.innings1),
      innings2: state.innings2 ? toInningsScorecard(state.innings2) : null,
    },
    connections,
    serverTime,
  };
}
