import type {
  BallEvent,
  BatterLine,
  BowlerLine,
  CricketMatchState,
  ExtraType,
  InningsScorecard,
  InningsState,
  InningsSummary,
  SummaryHighlight,
  TeamInfo,
  WicketKind,
} from './schemas.js';

export const MAX_OVERS_PER_INNINGS = 20;
export const MAX_LEGAL_BALLS = MAX_OVERS_PER_INNINGS * 6;
export const MAX_WICKETS = 10;

export interface RawDeliveryOutcome {
  batRuns: number;
  extraType: ExtraType | null;
  /** Runs for the extra itself (e.g. 1 for wide/noball penalty, N for byes/legbyes, or extra running on wide). */
  extraRuns: number;
  /** Total physically completed runs between the wickets (for odd-run strike rotation). */
  physicalRuns: number;
  wicket: {
    kind: WicketKind;
    /** Only relevant for run_out where non-striker can be out; defaults to striker. */
    outPlayerRole?: 'striker' | 'nonStriker';
    fielder?: string;
  } | null;
  /** Optional explicit bowler selection for the start of an over. */
  bowler?: string;
}

export function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function formatOvers(legalBalls: number): string {
  const safe = Math.max(0, Math.floor(legalBalls));
  const completed = Math.floor(safe / 6);
  const remainder = safe % 6;
  return `${completed}.${remainder}`;
}

export function computeRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return round2((runs * 6) / legalBalls);
}

export function computeRequiredRunRate(
  runsNeeded: number | null,
  ballsRemaining: number | null,
): number | null {
  if (runsNeeded === null || ballsRemaining === null) return null;
  if (runsNeeded <= 0) return 0;
  if (ballsRemaining <= 0) return null;
  return round2((runsNeeded * 6) / ballsRemaining);
}

function makeBatters(players: string[]): Record<string, BatterLine> {
  const record: Record<string, BatterLine> = {};
  players.forEach((name, idx) => {
    record[name] = {
      name,
      order: idx + 1,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      strikeRate: 0,
      status: idx === 0 ? 'batting' : idx === 1 ? 'not_out' : 'did_not_bat',
      dismissal: null,
    };
  });
  return record;
}

function makeBowlers(bowlingPool: string[]): Record<string, BowlerLine> {
  const record: Record<string, BowlerLine> = {};
  for (const name of bowlingPool) {
    record[name] = {
      name,
      legalBalls: 0,
      overs: '0.0',
      maidens: 0,
      runs: 0,
      wickets: 0,
      economy: 0,
    };
  }
  return record;
}

function createInningsState(
  innings: 1 | 2,
  battingTeam: TeamInfo,
  bowlingTeam: TeamInfo,
  initialBowler?: string,
): InningsState {
  const striker = battingTeam.players[0] ?? 'Batter 1';
  const nonStriker = battingTeam.players[1] ?? 'Batter 2';
  const currentBowler = initialBowler ?? bowlingTeam.bowlers[0] ?? bowlingTeam.players[10] ?? 'Bowler 1';
  return {
    innings,
    battingTeam: battingTeam.name,
    battingShort: battingTeam.shortName,
    bowlingTeam: bowlingTeam.name,
    bowlingShort: bowlingTeam.shortName,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    deliveries: 0,
    currentOver: 1,
    ballInOver: 0,
    deliveryInOver: 0,
    freeHit: false,
    striker,
    nonStriker,
    nextBatterIndex: 2,
    currentBowler,
    lastCompletedBowler: null,
    batters: makeBatters(battingTeam.players),
    bowlers: makeBowlers(bowlingTeam.bowlers),
    extras: { wides: 0, noballs: 0, byes: 0, legbyes: 0, total: 0 },
    fallOfWickets: [],
    overs: [],
    currentOverRuns: 0,
    currentOverWickets: 0,
    currentOverLegalBalls: 0,
    currentOverDeliveries: 0,
    currentOverBowlerRunsStart: 0,
    currentOverStartSeq: 0,
    currentPartnership: {
      batter1: striker,
      batter2: nonStriker,
      runs: 0,
      balls: 0,
      current: true,
    },
    bestPartnership: {
      batter1: striker,
      batter2: nonStriker,
      runs: 0,
      balls: 0,
      current: false,
    },
    fours: 0,
    sixes: 0,
    dots: 0,
    completed: false,
    completedReason: null,
    battingOrder: [...battingTeam.players],
    bowlingPool: [...bowlingTeam.bowlers],
  };
}

export function createInitialMatchState(
  matchId: string,
  cycleId: number,
  homeTeam: TeamInfo,
  awayTeam: TeamInfo,
  firstBattingIsHome: boolean,
): CricketMatchState {
  const battingFirst = firstBattingIsHome ? homeTeam : awayTeam;
  const bowlingFirst = firstBattingIsHome ? awayTeam : homeTeam;
  return {
    matchId,
    cycleId,
    innings: 1,
    target: null,
    innings1: createInningsState(1, battingFirst, bowlingFirst),
    innings2: null,
    phase: 'innings1',
    winnerTeam: null,
    resultSummary: null,
    lastSeq: 0,
    lastBallAt: null,
    homeTeam,
    awayTeam,
    firstBattingIsHome,
    currentOverBalls: [],
  };
}

export function selectNextBowler(innings: InningsState, preferred?: string): string {
  const pool = innings.bowlingPool;
  if (preferred && pool.includes(preferred) && preferred !== innings.lastCompletedBowler) {
    const line = innings.bowlers[preferred];
    if (line && line.legalBalls < 24) {
      return preferred;
    }
  }
  const eligible = pool.filter((name) => {
    const line = innings.bowlers[name];
    return name !== innings.lastCompletedBowler && line !== undefined && line.legalBalls < 24;
  });
  if (eligible.length === 0) {
    const anyLeft = pool.filter((name) => (innings.bowlers[name]?.legalBalls ?? 0) < 24);
    return anyLeft[0] ?? pool[0] ?? innings.currentBowler;
  }
  // Pick the bowler with fewest legal balls so all 5 share 4 overs cleanly.
  eligible.sort((a, b) => (innings.bowlers[a]?.legalBalls ?? 0) - (innings.bowlers[b]?.legalBalls ?? 0));
  return eligible[0]!;
}

function cloneInnings(src: InningsState): InningsState {
  const batters: Record<string, BatterLine> = {};
  for (const [k, v] of Object.entries(src.batters)) {
    batters[k] = { ...v };
  }
  const bowlers: Record<string, BowlerLine> = {};
  for (const [k, v] of Object.entries(src.bowlers)) {
    bowlers[k] = { ...v };
  }
  return {
    ...src,
    batters,
    bowlers,
    extras: { ...src.extras },
    fallOfWickets: src.fallOfWickets.map((f) => ({ ...f })),
    overs: src.overs.map((o) => ({ ...o })),
    currentPartnership: { ...src.currentPartnership },
    bestPartnership: { ...src.bestPartnership },
    battingOrder: [...src.battingOrder],
    bowlingPool: [...src.bowlingPool],
  };
}

function formatDismissal(kind: WicketKind, bowler: string, fielder?: string): string {
  switch (kind) {
    case 'bowled':
      return `b ${bowler}`;
    case 'lbw':
      return `lbw b ${bowler}`;
    case 'caught':
      return fielder ? `c ${fielder} b ${bowler}` : `c & b ${bowler}`;
    case 'stumped':
      return fielder ? `st ${fielder} b ${bowler}` : `st b ${bowler}`;
    case 'run_out':
      return fielder ? `run out (${fielder})` : 'run out';
  }
}

export function buildDeterministicCommentary(ball: Omit<BallEvent, 'commentary' | 'commentarySource'>): string {
  const prefix = `${ball.bowler} to ${ball.batter}`;
  const scoreNote = `${ball.score.runs}/${ball.score.wickets} (${ball.score.overs})`;

  if (ball.wicket) {
    const kindLabel =
      ball.wicket.kind === 'run_out'
        ? 'run out'
        : ball.wicket.kind === 'lbw'
          ? 'LBW'
          : ball.wicket.kind;
    if (ball.wicket.player === ball.batter) {
      return `WICKET! ${prefix}, ${ball.wicket.player} is ${kindLabel}. ${scoreNote}.`;
    }
    return `WICKET! ${prefix}, ${ball.wicket.player} is ${kindLabel} for ${ball.runs}. ${scoreNote}.`;
  }

  if (ball.extras.type === 'wide') {
    const extraRuns = ball.extras.runs;
    return `${prefix}, wide ball (+${extraRuns} extra). ${scoreNote}.`;
  }

  if (ball.extras.type === 'noball') {
    if (ball.batRuns === 6) {
      return `SIX off a no-ball! ${prefix}, ${ball.runs} total runs and free hit coming. ${scoreNote}.`;
    }
    if (ball.batRuns === 4) {
      return `FOUR off a no-ball! ${prefix}, ${ball.runs} total runs and free hit coming. ${scoreNote}.`;
    }
    return `${prefix}, no-ball (+${ball.runs} total), free hit next. ${scoreNote}.`;
  }

  if (ball.extras.type === 'bye') {
    return `${prefix}, ${ball.extras.runs} ${ball.extras.runs === 1 ? 'bye' : 'byes'}. ${scoreNote}.`;
  }

  if (ball.extras.type === 'legbye') {
    return `${prefix}, ${ball.extras.runs} leg ${ball.extras.runs === 1 ? 'bye' : 'byes'}. ${scoreNote}.`;
  }

  if (ball.batRuns === 0) return `${prefix}, dot ball. ${scoreNote}.`;
  if (ball.batRuns === 1) return `${prefix}, single taken. ${scoreNote}.`;
  if (ball.batRuns === 2) return `${prefix}, two runs. ${scoreNote}.`;
  if (ball.batRuns === 3) return `${prefix}, three runs. ${scoreNote}.`;
  if (ball.batRuns === 4) return `FOUR! ${prefix}, 4 runs to ${ball.batter}. ${scoreNote}.`;
  if (ball.batRuns === 6) return `SIX! ${prefix}, 6 runs to ${ball.batter}. ${scoreNote}.`;
  return `${prefix}, ${ball.runs} runs. ${scoreNote}.`;
}

export interface AppliedDelivery {
  state: CricketMatchState;
  ball: BallEvent;
  inningsEnded: 1 | 2 | null;
  overEnded: boolean;
  cycleEnded: boolean;
}

/**
 * Pure, deterministic cricket ball reducer.
 * Guarantees:
 * - team total = batRuns + extraRuns
 * - wides & noballs do NOT advance legalBalls
 * - wides do NOT increment batter balls faced
 * - noball sets freeHit=true for the next legal ball (only run_out valid on free hit)
 * - bowler is NOT credited for run_out, byes, or legbyes
 * - strike rotates on odd physically completed runs, and again at end of over
 */
export function applyDelivery(
  current: CricketMatchState,
  outcome: RawDeliveryOutcome,
  meta: { seq: number; ts: number },
): AppliedDelivery {
  if (current.phase === 'completed') {
    throw new Error('Cannot apply delivery to a completed match cycle.');
  }

  const nextState: CricketMatchState = {
    ...current,
    innings1: cloneInnings(current.innings1),
    innings2: current.innings2 ? cloneInnings(current.innings2) : null,
    currentOverBalls: [...current.currentOverBalls],
  };

  const inn = nextState.innings === 1 ? nextState.innings1 : nextState.innings2;
  if (!inn) {
    throw new Error('Active innings state is missing.');
  }

  // Ensure bowler starts cleanly on ball 1 of a new over
  if (inn.currentOverDeliveries === 0 && outcome.bowler && outcome.bowler !== inn.lastCompletedBowler) {
    inn.currentBowler = outcome.bowler;
    if (!inn.bowlers[inn.currentBowler]) {
      inn.bowlers[inn.currentBowler] = {
        name: inn.currentBowler,
        legalBalls: 0,
        overs: '0.0',
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0,
      };
    }
    inn.currentOverBowlerRunsStart = 0;
  }

  // Snapshot pre-delivery participants for the frozen ball event
  const preStriker = inn.striker;
  const preNonStriker = inn.nonStriker;
  const preBowler = inn.currentBowler;
  const preFreeHit = inn.freeHit;
  const overNum = inn.currentOver;
  const deliveryInOver = inn.currentOverDeliveries + 1;

  const isWide = outcome.extraType === 'wide';
  const isNoBall = outcome.extraType === 'noball';
  const isBye = outcome.extraType === 'bye';
  const isLegBye = outcome.extraType === 'legbye';
  const legal = !isWide && !isNoBall;

  const batRuns = isWide || isBye || isLegBye ? 0 : outcome.batRuns;
  const extraRuns = outcome.extraType ? outcome.extraRuns : 0;
  const totalRuns = batRuns + extraRuns;

  // Validate free-hit dismissal rule (only run_out allowed on a free hit or no-ball)
  let effectiveWicket = outcome.wicket;
  if (effectiveWicket && (preFreeHit || isNoBall) && effectiveWicket.kind !== 'run_out') {
    effectiveWicket = null;
  }
  if (effectiveWicket && isWide && effectiveWicket.kind !== 'stumped' && effectiveWicket.kind !== 'run_out') {
    effectiveWicket = null;
  }

  // Update team totals and counters
  inn.runs += totalRuns;
  inn.deliveries += 1;
  inn.currentOverDeliveries = deliveryInOver;
  inn.currentOverRuns += totalRuns;
  if (inn.currentOverStartSeq === 0) {
    inn.currentOverStartSeq = meta.seq;
  }

  if (legal) {
    inn.legalBalls += 1;
    inn.currentOverLegalBalls += 1;
    inn.ballInOver = inn.currentOverLegalBalls;
    inn.freeHit = false;
  } else if (isNoBall) {
    inn.freeHit = true;
  }

  if (isWide) inn.extras.wides += extraRuns;
  if (isNoBall) inn.extras.noballs += extraRuns;
  if (isBye) inn.extras.byes += extraRuns;
  if (isLegBye) inn.extras.legbyes += extraRuns;
  inn.extras.total = inn.extras.wides + inn.extras.noballs + inn.extras.byes + inn.extras.legbyes;

  // Update striker stats
  const strikerLine = inn.batters[preStriker]!;
  strikerLine.status = 'batting';
  if (!isWide) {
    strikerLine.balls += 1;
  }
  strikerLine.runs += batRuns;
  if (batRuns === 4) {
    strikerLine.fours += 1;
    inn.fours += 1;
  }
  if (batRuns === 6) {
    strikerLine.sixes += 1;
    inn.sixes += 1;
  }
  if (legal && totalRuns === 0 && !effectiveWicket) {
    inn.dots += 1;
  }
  strikerLine.strikeRate = strikerLine.balls > 0 ? round2((strikerLine.runs * 100) / strikerLine.balls) : 0;

  // Update bowler stats (byes and leg byes are NOT charged to bowler)
  const bowlerLine = inn.bowlers[preBowler]!;
  const bowlerRunsConceded = isBye || isLegBye ? 0 : totalRuns;
  bowlerLine.runs += bowlerRunsConceded;
  if (legal) {
    bowlerLine.legalBalls += 1;
    bowlerLine.overs = formatOvers(bowlerLine.legalBalls);
  }
  inn.currentOverBowlerRunsStart += bowlerRunsConceded;

  // Update partnership
  inn.currentPartnership.runs += totalRuns;
  if (!isWide) {
    inn.currentPartnership.balls += 1;
  }
  if (inn.currentPartnership.runs > inn.bestPartnership.runs) {
    inn.bestPartnership = {
      ...inn.currentPartnership,
      current: false,
    };
  }

  // Handle wicket if any
  let wicketInfo: BallEvent['wicket'] = null;
  if (effectiveWicket) {
    const outName = effectiveWicket.outPlayerRole === 'nonStriker' ? preNonStriker : preStriker;
    const bowlerCredited = effectiveWicket.kind !== 'run_out';
    wicketInfo = {
      kind: effectiveWicket.kind,
      player: outName,
      fielder: effectiveWicket.fielder,
      bowlerCredited,
    };

    inn.wickets += 1;
    inn.currentOverWickets += 1;
    if (bowlerCredited) {
      bowlerLine.wickets += 1;
    }

    const outBatter = inn.batters[outName]!;
    outBatter.status = 'out';
    outBatter.dismissal = formatDismissal(effectiveWicket.kind, preBowler, effectiveWicket.fielder);

    inn.fallOfWickets.push({
      wicketNumber: inn.wickets,
      runs: inn.runs,
      overs: formatOvers(inn.legalBalls),
      batter: outName,
      kind: effectiveWicket.kind,
      bowler: preBowler,
      seq: meta.seq,
    });
  }

  bowlerLine.economy = computeRunRate(bowlerLine.runs, bowlerLine.legalBalls);

  // Rotate strike on odd physically completed runs (NOT penalty/boundary)
  const oddPhysicalRuns = outcome.physicalRuns % 2 === 1;
  if (oddPhysicalRuns) {
    const tmp = inn.striker;
    inn.striker = inn.nonStriker;
    inn.nonStriker = tmp;
  }

  // Bring in next batter if wicket fell and innings isn't all out
  if (wicketInfo && inn.wickets < MAX_WICKETS && inn.nextBatterIndex < inn.battingOrder.length) {
    const incoming = inn.battingOrder[inn.nextBatterIndex]!;
    inn.nextBatterIndex += 1;
    if (inn.striker === wicketInfo.player) {
      inn.striker = incoming;
    } else if (inn.nonStriker === wicketInfo.player) {
      inn.nonStriker = incoming;
    }
    inn.batters[incoming]!.status = 'not_out';
    inn.currentPartnership = {
      batter1: inn.striker,
      batter2: inn.nonStriker,
      runs: 0,
      balls: 0,
      current: true,
    };
  }

  // Build score after delivery
  const scoreAfter = {
    runs: inn.runs,
    wickets: inn.wickets,
    overs: formatOvers(inn.legalBalls),
    legalBalls: inn.legalBalls,
    runRate: computeRunRate(inn.runs, inn.legalBalls),
  };

  // Construct frozen ball event
  const partialBall = {
    type: 'ball' as const,
    seq: meta.seq,
    matchId: nextState.matchId,
    cycleId: nextState.cycleId,
    innings: inn.innings,
    over: overNum,
    ballInOver: inn.ballInOver,
    ball: inn.ballInOver,
    deliveryInOver,
    legal,
    freeHit: preFreeHit,
    batter: preStriker,
    nonStriker: preNonStriker,
    bowler: preBowler,
    batRuns,
    extras: {
      type: outcome.extraType,
      runs: extraRuns,
    },
    runs: totalRuns,
    wicket: wicketInfo,
    ts: meta.ts,
    score: scoreAfter,
  };

  const ballEvent: BallEvent = {
    ...partialBall,
    commentary: buildDeterministicCommentary(partialBall),
    commentarySource: 'template',
  };

  // Track current over chip strip
  if (deliveryInOver === 1) {
    nextState.currentOverBalls = [ballEvent];
  } else {
    nextState.currentOverBalls.push(ballEvent);
  }

  // Check innings completion
  const chaseSucceeded = inn.innings === 2 && nextState.target !== null && inn.runs >= nextState.target;
  const allOut = inn.wickets >= MAX_WICKETS;
  const oversComplete = inn.legalBalls >= MAX_LEGAL_BALLS;
  const overComplete = inn.currentOverLegalBalls >= 6;

  let overEnded = false;
  let inningsEnded: 1 | 2 | null = null;
  let cycleEnded = false;

  if (overComplete || chaseSucceeded || allOut || oversComplete) {
    if (overComplete) {
      overEnded = true;
      if (inn.currentOverBowlerRunsStart === 0) {
        bowlerLine.maidens += 1;
      }
    }

    // Record over aggregate (including partial final over if innings ends mid-over)
    inn.overs.push({
      over: overNum,
      runs: inn.currentOverRuns,
      wickets: inn.currentOverWickets,
      legalBalls: inn.currentOverLegalBalls,
      deliveries: inn.currentOverDeliveries,
      endRuns: inn.runs,
      endWickets: inn.wickets,
      bowler: preBowler,
    });

    if (chaseSucceeded || allOut || oversComplete) {
      inn.completed = true;
      inn.completedReason = chaseSucceeded ? 'chase_complete' : allOut ? 'all_out' : 'overs_complete';
      inn.currentPartnership.current = false;
      inningsEnded = inn.innings;

      if (inn.innings === 1) {
        nextState.target = inn.runs + 1;
        const battingSecond = nextState.firstBattingIsHome ? nextState.awayTeam : nextState.homeTeam;
        const bowlingSecond = nextState.firstBattingIsHome ? nextState.homeTeam : nextState.awayTeam;
        nextState.innings2 = createInningsState(2, battingSecond, bowlingSecond);
        nextState.innings = 2;
        nextState.phase = 'innings2';
        nextState.currentOverBalls = [];
      } else {
        nextState.phase = 'completed';
        cycleEnded = true;
        const inn1Runs = nextState.innings1.runs;
        const inn2Runs = inn.runs;
        if (inn2Runs > inn1Runs) {
          const wicketsLeft = MAX_WICKETS - inn.wickets;
          nextState.winnerTeam = inn.battingTeam;
          nextState.resultSummary = `${inn.battingTeam} won by ${wicketsLeft} ${wicketsLeft === 1 ? 'wicket' : 'wickets'}.`;
        } else if (inn1Runs > inn2Runs) {
          const margin = inn1Runs - inn2Runs;
          nextState.winnerTeam = nextState.innings1.battingTeam;
          nextState.resultSummary = `${nextState.innings1.battingTeam} won by ${margin} ${margin === 1 ? 'run' : 'runs'}.`;
        } else {
          nextState.winnerTeam = null;
          nextState.resultSummary = `Match tied (${inn1Runs} each).`;
        }
      }
    } else {
      // Standard over rollover
      inn.lastCompletedBowler = preBowler;
      inn.currentOver += 1;
      inn.ballInOver = 0;
      inn.currentOverRuns = 0;
      inn.currentOverWickets = 0;
      inn.currentOverLegalBalls = 0;
      inn.currentOverDeliveries = 0;
      inn.currentOverBowlerRunsStart = 0;
      inn.currentOverStartSeq = 0;

      // Swap strike for change of ends
      const tmp = inn.striker;
      inn.striker = inn.nonStriker;
      inn.nonStriker = tmp;

      inn.currentBowler = selectNextBowler(inn);
    }
  }

  // Ensure batting status tags match active crease pair
  if (!inn.completed) {
    for (const line of Object.values(inn.batters)) {
      if (line.status === 'batting' || line.status === 'not_out') {
        line.status = line.name === inn.striker ? 'batting' : 'not_out';
      }
    }
  }

  nextState.lastSeq = meta.seq;
  nextState.lastBallAt = meta.ts;

  return { state: nextState, ball: ballEvent, inningsEnded, overEnded, cycleEnded };
}

export function replayDeliveries(
  initialState: CricketMatchState,
  balls: Array<Pick<BallEvent, 'seq' | 'ts' | 'batRuns' | 'extras' | 'runs' | 'wicket' | 'bowler'>>,
): CricketMatchState {
  let state = initialState;
  for (const ball of balls) {
    const physicalRuns =
      ball.extras.type === 'bye' || ball.extras.type === 'legbye'
        ? ball.extras.runs
        : ball.extras.type === 'wide'
          ? Math.max(0, ball.extras.runs - 1)
          : ball.batRuns === 4 || ball.batRuns === 6
            ? 0
            : ball.batRuns;
    const outcome: RawDeliveryOutcome = {
      batRuns: ball.batRuns,
      extraType: ball.extras.type,
      extraRuns: ball.extras.runs,
      physicalRuns,
      wicket: ball.wicket
        ? {
            kind: ball.wicket.kind,
            fielder: ball.wicket.fielder,
          }
        : null,
      bowler: ball.bowler,
    };
    state = applyDelivery(state, outcome, { seq: ball.seq, ts: ball.ts }).state;
  }
  return state;
}

export function toInningsScorecard(inn: InningsState): InningsScorecard {
  const batters = Object.values(inn.batters).sort((a, b) => a.order - b.order);
  const bowlers = Object.values(inn.bowlers)
    .filter((b) => b.legalBalls > 0 || b.runs > 0 || b.wickets > 0)
    .sort((a, b) => b.wickets - a.wickets || a.economy - b.economy);
  return {
    innings: inn.innings,
    battingTeam: inn.battingTeam,
    battingShort: inn.battingShort,
    bowlingTeam: inn.bowlingTeam,
    bowlingShort: inn.bowlingShort,
    score: {
      runs: inn.runs,
      wickets: inn.wickets,
      overs: formatOvers(inn.legalBalls),
      legalBalls: inn.legalBalls,
      runRate: computeRunRate(inn.runs, inn.legalBalls),
    },
    completed: inn.completed,
    completedReason: inn.completedReason,
    batters,
    bowlers,
    extras: { ...inn.extras },
    fallOfWickets: [...inn.fallOfWickets],
    overs: [...inn.overs],
    currentPartnership: { ...inn.currentPartnership },
    bestPartnership: { ...inn.bestPartnership },
    fours: inn.fours,
    sixes: inn.sixes,
    dots: inn.dots,
  };
}

export function computeChaseLine(state: CricketMatchState): {
  runsNeeded: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  chaseLine: string;
} {
  if (state.phase === 'completed') {
    return {
      runsNeeded: 0,
      ballsRemaining: 0,
      requiredRunRate: null,
      chaseLine: state.resultSummary ?? 'Match complete.',
    };
  }

  if (state.innings === 1 || !state.innings2 || state.target === null) {
    const ballsLeft = Math.max(0, MAX_LEGAL_BALLS - state.innings1.legalBalls);
    return {
      runsNeeded: null,
      ballsRemaining: ballsLeft,
      requiredRunRate: null,
      chaseLine: `First innings · ${ballsLeft} ${ballsLeft === 1 ? 'ball' : 'balls'} left in ${state.innings1.battingShort}'s knock`,
    };
  }

  const runsNeeded = Math.max(0, state.target - state.innings2.runs);
  const ballsRemaining = Math.max(0, MAX_LEGAL_BALLS - state.innings2.legalBalls);
  const requiredRunRate = computeRequiredRunRate(runsNeeded, ballsRemaining);
  if (runsNeeded === 0) {
    return {
      runsNeeded: 0,
      ballsRemaining,
      requiredRunRate: 0,
      chaseLine: state.resultSummary ?? `${state.innings2.battingShort} reached the target!`,
    };
  }
  return {
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    chaseLine: `Need ${runsNeeded} from ${ballsRemaining} ${ballsRemaining === 1 ? 'ball' : 'balls'}`,
  };
}

/**
 * Generates a deterministic G2 innings summary with EXACTLY 3 evidence-backed highlights.
 * Handles edge cases (zero wickets, zero boundaries, etc.) by falling back to other true facts.
 */
export function buildInningsSummary(
  state: CricketMatchState,
  innings: 1 | 2,
  asOfSeq: number,
  createdAtIso: string,
): InningsSummary {
  const inn = innings === 1 ? state.innings1 : state.innings2;
  if (!inn) {
    throw new Error(`Innings ${innings} not available for summary.`);
  }

  const score = {
    runs: inn.runs,
    wickets: inn.wickets,
    overs: formatOvers(inn.legalBalls),
    legalBalls: inn.legalBalls,
    runRate: computeRunRate(inn.runs, inn.legalBalls),
  };

  const target = innings === 1 ? inn.runs + 1 : state.target;
  const resultLine =
    innings === 1
      ? `${inn.battingTeam} posted ${score.runs}/${score.wickets} in ${score.overs} overs. Target ${target}.`
      : state.resultSummary ?? `${inn.battingTeam} finished on ${score.runs}/${score.wickets} in ${score.overs} overs.`;

  const highlights: SummaryHighlight[] = [];

  // 1. Top batter
  const topBatters = Object.values(inn.batters)
    .filter((b) => b.balls > 0 || b.runs > 0)
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  if (topBatters[0]) {
    const b = topBatters[0];
    highlights.push({
      id: `c${state.cycleId}-i${innings}-h1`,
      kind: 'top_batter',
      text: `${b.name} top-scored with ${b.runs} off ${b.balls} balls (${b.fours} fours, ${b.sixes} sixes).`,
      evidenceId: `batter:${b.name}`,
    });
  } else {
    highlights.push({
      id: `c${state.cycleId}-i${innings}-h1`,
      kind: 'total',
      text: `${inn.battingTeam} finished at ${score.runs}/${score.wickets} in ${score.overs} overs.`,
      evidenceId: `innings:${innings}:total`,
    });
  }

  // 2. Best over
  const bestOver = [...inn.overs].sort((a, b) => b.runs - a.runs || a.over - b.over)[0];
  if (bestOver) {
    highlights.push({
      id: `c${state.cycleId}-i${innings}-h2`,
      kind: 'best_over',
      text: `Over ${bestOver.over} was the biggest over with ${bestOver.runs} runs (score ${bestOver.endRuns}/${bestOver.endWickets}).`,
      evidenceId: `over:${innings}:${bestOver.over}`,
    });
  } else {
    highlights.push({
      id: `c${state.cycleId}-i${innings}-h2`,
      kind: 'total',
      text: `Run rate settled at ${score.runRate.toFixed(2)} across ${score.overs} overs.`,
      evidenceId: `innings:${innings}:rr`,
    });
  }

  // 3. Best bowler / wicket / boundary surge
  const topBowler = Object.values(inn.bowlers)
    .filter((bw) => bw.wickets > 0)
    .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  if (topBowler) {
    highlights.push({
      id: `c${state.cycleId}-i${innings}-h3`,
      kind: 'best_bowler',
      text: `${topBowler.name} led the attack with ${topBowler.wickets}/${topBowler.runs} in ${topBowler.overs} overs.`,
      evidenceId: `bowler:${topBowler.name}`,
    });
  } else if (inn.fours + inn.sixes > 0) {
    highlights.push({
      id: `c${state.cycleId}-i${innings}-h3`,
      kind: 'boundary_surge',
      text: `${inn.battingTeam} struck ${inn.fours} fours and ${inn.sixes} sixes with no bowler taking a wicket.`,
      evidenceId: `innings:${innings}:boundaries`,
    });
  } else {
    highlights.push({
      id: `c${state.cycleId}-i${innings}-h3`,
      kind: 'total',
      text: `${inn.extras.total} extras were conceded during the innings.`,
      evidenceId: `innings:${innings}:extras`,
    });
  }

  return {
    matchId: state.matchId,
    cycleId: state.cycleId,
    innings,
    asOfSeq,
    totalRuns: score.runs,
    totalWickets: score.wickets,
    overs: score.overs,
    target,
    resultLine,
    highlights: highlights.slice(0, 3),
    source: 'template',
    model: null,
    createdAt: createdAtIso,
  };
}
