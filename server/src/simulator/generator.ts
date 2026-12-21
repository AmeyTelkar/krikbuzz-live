import {
  selectNextBowler,
  type CricketMatchState,
  type RawDeliveryOutcome,
  type WicketKind,
} from '@krikbuzz/shared';

/**
 * Deterministic PRNG (Mulberry32) keyed by a seed string so simulation runs are reproducible.
 */
function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function nextFloat(seed: number): number {
  let t = (seed + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

interface WeightedOption<T> {
  weight: number;
  value: T;
}

function pickWeighted<T>(r: number, options: WeightedOption<T>[]): T {
  const total = options.reduce((acc, o) => acc + o.weight, 0);
  let target = r * total;
  for (const opt of options) {
    target -= opt.weight;
    if (target <= 0) return opt.value;
  }
  return options[options.length - 1]!.value;
}

/**
 * Generates a realistic, rules-coherent T20 delivery outcome for the given match state.
 * Seed is derived from (matchSeed, seq) so even after a restart or across nodes, outcomes stay deterministic.
 */
export function generateDeliveryOutcome(
  state: CricketMatchState,
  seedBase: string,
  seq: number,
): RawDeliveryOutcome {
  const inn = state.innings === 1 ? state.innings1 : state.innings2;
  if (!inn) {
    throw new Error('Cannot generate delivery without an active innings.');
  }

  const s = hashSeed(`${seedBase}:${state.cycleId}:${seq}`);
  const r1 = nextFloat(s);
  const r2 = nextFloat(s + 1013);
  const r3 = nextFloat(s + 2027);

  const over = inn.currentOver;
  const isPowerplay = over <= 6;
  const isDeath = over >= 16;

  // Modest phase variation for engaging T20 pacing
  type Tag = 'dot' | '1' | '2' | '3' | '4' | '6' | 'wide' | 'noball' | 'bye' | 'legbye' | 'wicket';
  const weights: WeightedOption<Tag>[] = [
    { tag: 'dot', weight: isPowerplay ? 30 : isDeath ? 18 : 26 },
    { tag: '1', weight: isPowerplay ? 27 : isDeath ? 24 : 33 },
    { tag: '2', weight: isDeath ? 12 : 9 },
    { tag: '3', weight: 1.5 },
    { tag: '4', weight: isPowerplay ? 14 : isDeath ? 16 : 11 },
    { tag: '6', weight: isPowerplay ? 6 : isDeath ? 13 : 6 },
    { tag: 'wide', weight: 3.5 },
    { tag: 'noball', weight: 1.2 },
    { tag: 'bye', weight: 1.2 },
    { tag: 'legbye', weight: 2.0 },
    { tag: 'wicket', weight: inn.freeHit ? 0.5 : isDeath ? 6.5 : 4.6 },
  ].map((w) => ({ weight: w.weight, value: w.tag as Tag }));

  const tag = pickWeighted(r1, weights);
  const bowlingPlayers = state.firstBattingIsHome
    ? inn.innings === 1
      ? state.awayTeam.players
      : state.homeTeam.players
    : inn.innings === 1
      ? state.homeTeam.players
      : state.awayTeam.players;
  const fielder = bowlingPlayers[Math.floor(r3 * bowlingPlayers.length)] ?? 'Fielder';
  const bowler = inn.currentOverDeliveries === 0 ? selectNextBowler(inn) : inn.currentBowler;

  switch (tag) {
    case 'dot':
      return { batRuns: 0, extraType: null, extraRuns: 0, physicalRuns: 0, wicket: null, bowler };
    case '1':
      return { batRuns: 1, extraType: null, extraRuns: 0, physicalRuns: 1, wicket: null, bowler };
    case '2':
      return { batRuns: 2, extraType: null, extraRuns: 0, physicalRuns: 2, wicket: null, bowler };
    case '3':
      return { batRuns: 3, extraType: null, extraRuns: 0, physicalRuns: 3, wicket: null, bowler };
    case '4':
      return { batRuns: 4, extraType: null, extraRuns: 0, physicalRuns: 0, wicket: null, bowler };
    case '6':
      return { batRuns: 6, extraType: null, extraRuns: 0, physicalRuns: 0, wicket: null, bowler };
    case 'wide': {
      // Standard 1-run wide most of the time; rarely 2 runs (1 penalty + 1 ran)
      const ran = r2 > 0.9 ? 1 : 0;
      return {
        batRuns: 0,
        extraType: 'wide',
        extraRuns: 1 + ran,
        physicalRuns: ran,
        wicket: null,
        bowler,
      };
    }
    case 'noball': {
      // No-ball penalty (+1) plus occasional bat runs (dot, 1, 2, 4, or 6)
      const nbRuns = pickWeighted(r2, [
        { weight: 45, value: 0 },
        { weight: 25, value: 1 },
        { weight: 10, value: 2 },
        { weight: 13, value: 4 },
        { weight: 7, value: 6 },
      ]);
      const physicalRuns = nbRuns === 4 || nbRuns === 6 ? 0 : nbRuns;
      return {
        batRuns: nbRuns,
        extraType: 'noball',
        extraRuns: 1,
        physicalRuns,
        wicket: null,
        bowler,
      };
    }
    case 'bye': {
      const n = r2 > 0.78 ? 2 : 1;
      return { batRuns: 0, extraType: 'bye', extraRuns: n, physicalRuns: n, wicket: null, bowler };
    }
    case 'legbye': {
      const n = r2 > 0.8 ? 2 : 1;
      return {
        batRuns: 0,
        extraType: 'legbye',
        extraRuns: n,
        physicalRuns: n,
        wicket: null,
        bowler,
      };
    }
    case 'wicket': {
      if (inn.freeHit) {
        return {
          batRuns: 0,
          extraType: null,
          extraRuns: 0,
          physicalRuns: 0,
          wicket: { kind: 'run_out', outPlayerRole: r2 > 0.5 ? 'nonStriker' : 'striker', fielder },
          bowler,
        };
      }
      const kind = pickWeighted<WicketKind>(r2, [
        { weight: 48, value: 'caught' },
        { weight: 24, value: 'bowled' },
        { weight: 13, value: 'lbw' },
        { weight: 8, value: 'stumped' },
        { weight: 7, value: 'run_out' },
      ]);
      return {
        batRuns: 0,
        extraType: null,
        extraRuns: 0,
        physicalRuns: 0,
        wicket: {
          kind,
          outPlayerRole: kind === 'run_out' && r3 > 0.6 ? 'nonStriker' : 'striker',
          fielder: kind === 'caught' || kind === 'stumped' || kind === 'run_out' ? fielder : undefined,
        },
        bowler,
      };
    }
  }
}
