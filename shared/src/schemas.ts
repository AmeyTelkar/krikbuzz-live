import { z } from 'zod';

export const ExtraTypeSchema = z.enum(['wide', 'noball', 'bye', 'legbye']);
export type ExtraType = z.infer<typeof ExtraTypeSchema>;

export const WicketKindSchema = z.enum([
  'bowled',
  'caught',
  'lbw',
  'stumped',
  'run_out',
]);
export type WicketKind = z.infer<typeof WicketKindSchema>;

export const WicketSchema = z.object({
  kind: WicketKindSchema,
  player: z.string().min(1),
  fielder: z.string().min(1).optional(),
  bowlerCredited: z.boolean(),
});
export type WicketInfo = z.infer<typeof WicketSchema>;

export const ExtrasSchema = z.object({
  type: ExtraTypeSchema.nullable(),
  runs: z.number().int().min(0),
});
export type ExtrasInfo = z.infer<typeof ExtrasSchema>;

export const ScoreSummarySchema = z.object({
  runs: z.number().int().min(0),
  wickets: z.number().int().min(0).max(10),
  overs: z.string().regex(/^\d+\.[0-5]$|^\d+\.0$/),
  legalBalls: z.number().int().min(0).max(120),
  runRate: z.number().min(0),
});
export type ScoreSummary = z.infer<typeof ScoreSummarySchema>;

export const CommentarySourceSchema = z.enum(['template', 'ai']);
export type CommentarySource = z.infer<typeof CommentarySourceSchema>;

/**
 * Frozen superset ball event schema (compatible with both Claude & Codex contracts):
 * - Includes ballInOver (0..6) AND ball (mirror) AND deliveryInOver (1-based incl. extras).
 * - Only ball events carry top-level `seq`; all other WS events use `ballSeq` / `asOfSeq` / `lastSeq`.
 */
export const BallEventSchema = z.object({
  type: z.literal('ball'),
  seq: z.number().int().min(1),
  matchId: z.string().min(1),
  cycleId: z.number().int().min(1),
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().min(1),
  ballInOver: z.number().int().min(0).max(6),
  ball: z.number().int().min(0).max(6),
  deliveryInOver: z.number().int().min(1),
  legal: z.boolean(),
  freeHit: z.boolean(),
  batter: z.string().min(1),
  nonStriker: z.string().min(1),
  bowler: z.string().min(1),
  batRuns: z.number().int().min(0),
  extras: ExtrasSchema,
  runs: z.number().int().min(0),
  wicket: WicketSchema.nullable(),
  commentary: z.string().min(1),
  commentarySource: CommentarySourceSchema,
  ts: z.number().int().min(0),
  score: ScoreSummarySchema,
});
export type BallEvent = z.infer<typeof BallEventSchema>;

export const PredictionBucketSchema = z.enum(['0-5', '6-10', '11+']);
export type PredictionBucket = z.infer<typeof PredictionBucketSchema>;

export const NextPredictableOverSchema = z.object({
  cycleId: z.number().int().min(1),
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().min(1),
});
export type NextPredictableOver = z.infer<typeof NextPredictableOverSchema>;

export const LeaderboardRowSchema = z.object({
  rank: z.number().int().min(1),
  userId: z.string().min(1),
  name: z.string().min(1),
  initials: z.string().min(1).max(3),
  points: z.number().int().min(0),
  exactHits: z.number().int().min(0),
  settledCount: z.number().int().min(0),
});
export type LeaderboardRow = z.infer<typeof LeaderboardRowSchema>;

export const ChatMessageSchema = z.object({
  id: z.string().min(1),
  matchId: z.string().min(1),
  userId: z.string().min(1),
  userName: z.string().min(1),
  initials: z.string().min(1).max(3),
  text: z.string().min(1).max(280),
  moderationSource: z.enum(['llm', 'local-fallback']),
  createdAt: z.string().min(1),
  clientRequestId: z.string().optional(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const SummaryHighlightSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['top_batter', 'best_bowler', 'best_over', 'key_wicket', 'boundary_surge', 'total']),
  text: z.string().min(1),
  evidenceId: z.string().min(1),
});
export type SummaryHighlight = z.infer<typeof SummaryHighlightSchema>;

export const InningsSummarySchema = z.object({
  matchId: z.string().min(1),
  cycleId: z.number().int().min(1),
  innings: z.union([z.literal(1), z.literal(2)]),
  asOfSeq: z.number().int().min(0),
  totalRuns: z.number().int().min(0),
  totalWickets: z.number().int().min(0).max(10),
  overs: z.string(),
  target: z.number().int().nullable(),
  resultLine: z.string().min(1),
  highlights: z.array(SummaryHighlightSchema).length(3),
  source: CommentarySourceSchema,
  model: z.string().nullable(),
  createdAt: z.string().min(1),
});
export type InningsSummary = z.infer<typeof InningsSummarySchema>;

export const CommentaryPatchEventSchema = z.object({
  type: z.literal('commentary'),
  matchId: z.string(),
  ballSeq: z.number().int().min(1),
  commentary: z.string().min(1),
  commentarySource: CommentarySourceSchema,
  model: z.string().nullable().optional(),
});

export const ChatWsEventSchema = z.object({
  type: z.literal('chat'),
  matchId: z.string(),
  asOfSeq: z.number().int().min(0),
  message: ChatMessageSchema,
});

export const ChatClearedWsEventSchema = z.object({
  type: z.literal('chat_cleared'),
  matchId: z.string(),
  clearedAt: z.string(),
});

export const LeaderboardWsEventSchema = z.object({
  type: z.literal('leaderboard'),
  matchId: z.string(),
  cycleId: z.number().int().min(1),
  asOfSeq: z.number().int().min(0),
  leaderboard: z.array(LeaderboardRowSchema),
});

export const PredictionStateWsEventSchema = z.object({
  type: z.literal('prediction_state'),
  matchId: z.string(),
  cycleId: z.number().int().min(1),
  asOfSeq: z.number().int().min(0),
  nextPredictableOver: NextPredictableOverSchema.nullable(),
  settledWindow: z
    .object({
      innings: z.union([z.literal(1), z.literal(2)]),
      over: z.number().int().min(1),
      actualRuns: z.number().int().min(0).nullable(),
      status: z.enum(['settled', 'void']),
      settlementId: z.string(),
    })
    .nullable()
    .optional(),
});

export const InningsSummaryWsEventSchema = z.object({
  type: z.literal('innings_summary'),
  matchId: z.string(),
  asOfSeq: z.number().int().min(0),
  summary: InningsSummarySchema,
});

export const PresenceWsEventSchema = z.object({
  type: z.literal('presence'),
  matchId: z.string(),
  connections: z.number().int().min(0),
  lastSeq: z.number().int().min(0),
});

export const CaughtUpWsEventSchema = z.object({
  type: z.literal('caught_up'),
  matchId: z.string(),
  lastSeq: z.number().int().min(0),
});

export const ErrorWsEventSchema = z.object({
  type: z.literal('error'),
  code: z.string(),
  message: z.string(),
});

export const WsEventSchema = z.discriminatedUnion('type', [
  BallEventSchema,
  CommentaryPatchEventSchema,
  ChatWsEventSchema,
  ChatClearedWsEventSchema,
  LeaderboardWsEventSchema,
  PredictionStateWsEventSchema,
  InningsSummaryWsEventSchema,
  PresenceWsEventSchema,
  CaughtUpWsEventSchema,
  ErrorWsEventSchema,
]);
export type WsEvent = z.infer<typeof WsEventSchema>;

// Ask the match — strict allowlist of 14 server tools
export const AskToolNameSchema = z.enum([
  'get_scoreboard',
  'top_scorers',
  'top_wicket_takers',
  'batter_stats',
  'bowler_stats',
  'over_summary',
  'boundaries_count',
  'extras_summary',
  'fall_of_wickets',
  'last_balls',
  'run_rate',
  'current_partnership',
  'highest_scoring_over',
  'refuse',
]);
export type AskToolName = z.infer<typeof AskToolNameSchema>;

/**
 * Normalizes untrusted user text for storage, moderation, and Ask prompts:
 * - NFKC normalization collapses full-width/homoglyph compatibility variants.
 * - Strips zero-width, bidi override, BOM, and ASCII control characters used to evade filters.
 */
export function sanitizeUserText(input: string): string {
  return input
    .normalize('NFKC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const WsClientMessageSchema = z
  .object({
    type: z.literal('ping'),
  })
  .strict();

export const MatchIdParamSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(1, 'Match id is required.')
      .max(64, 'Match id is too long.')
      .regex(/^[a-zA-Z0-9_-]+$/, 'Match id contains invalid characters.'),
  })
  .strict();

export const BallsQuerySchema = z
  .object({
    since: z.string().regex(/^\d+$/, 'Query parameter "since" must be a non-negative integer.').optional(),
    limit: z.string().regex(/^\d+$/, 'Query parameter "limit" must be a positive integer.').optional(),
  })
  .strict();

export const BallsHistoryQuerySchema = z
  .object({
    before: z.string().regex(/^\d+$/, 'Query parameter "before" must be a non-negative integer.').optional(),
    limit: z.string().regex(/^\d+$/, 'Query parameter "limit" must be a positive integer.').optional(),
  })
  .strict();

// HTTP request schemas
// Signup explicitly strips unknown fields (including client-supplied role:"admin")
// and the server always hardcodes role = 'fan'.
export const AuthSignupSchema = z
  .object({
    email: z.string().trim().email('Enter a valid email address.').max(254),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password must be at most 128 characters.'),
    name: z
      .string()
      .trim()
      .min(1, 'Name is required.')
      .max(60, 'Name must be 60 characters or fewer.'),
  })
  .strip();

export const AuthLoginSchema = z
  .object({
    email: z.string().trim().email('Enter a valid email address.').max(254),
    password: z.string().min(1, 'Password is required.').max(128),
  })
  .strict();

export const PredictionInputSchema = z
  .object({
    innings: z.union([z.literal(1), z.literal(2)]),
    over: z.number().int().min(1).max(20),
    bucket: PredictionBucketSchema,
    cycleId: z.number().int().min(1).optional(),
  })
  .strict();

export const ChatInputSchema = z
  .object({
    text: z
      .string()
      .trim()
      .min(1, 'Message cannot be empty.')
      .max(280, 'Message must be 280 characters or fewer.'),
    clientRequestId: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

export const AskInputSchema = z
  .object({
    question: z
      .string()
      .trim()
      .min(1, 'Ask a question about the match.')
      .max(300, 'Question must be 300 characters or fewer.'),
  })
  .strict();

export const SimulateInputSchema = z
  .object({
    action: z.enum(['step', 'pause', 'resume', 'restart', 'speed']).default('step'),
    intervalMs: z.number().int().min(250).max(10000).optional(),
  })
  .strict()
  .default({ action: 'step' });

export const PushSubscribeSchema = z
  .object({
    matchId: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .default('demo'),
    subscription: z
      .object({
        endpoint: z.string().url().max(2000),
        keys: z
          .object({
            p256dh: z.string().min(1).max(500),
            auth: z.string().min(1).max(500),
          })
          .strict(),
      })
      .strict(),
  })
  .strict();

export const PushUnsubscribeSchema = z
  .object({
    endpoint: z.string().url().max(2000),
  })
  .strict();

export const PushTestSchema = z
  .object({
    matchId: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .default('demo'),
  })
  .strict();

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
  initials: string;
}

export interface TeamInfo {
  id: string;
  name: string;
  shortName: string;
  color: string;
  players: string[];
  bowlers: string[];
}

export interface BatterLine {
  name: string;
  order: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  status: 'not_out' | 'batting' | 'out' | 'did_not_bat';
  dismissal: string | null;
}

export interface BowlerLine {
  name: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  runs: number;
  overs: string;
  batter: string;
  kind: WicketKind;
  bowler: string;
  seq: number;
}

export interface OverAggregate {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  deliveries: number;
  endRuns: number;
  endWickets: number;
  bowler: string;
}

export interface ExtrasBreakdown {
  wides: number;
  noballs: number;
  byes: number;
  legbyes: number;
  total: number;
}

export interface Partnership {
  batter1: string;
  batter2: string;
  runs: number;
  balls: number;
  current: boolean;
}

export interface InningsState {
  innings: 1 | 2;
  battingTeam: string;
  battingShort: string;
  bowlingTeam: string;
  bowlingShort: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  deliveries: number;
  currentOver: number;
  ballInOver: number;
  deliveryInOver: number;
  freeHit: boolean;
  striker: string;
  nonStriker: string;
  nextBatterIndex: number;
  currentBowler: string;
  lastCompletedBowler: string | null;
  batters: Record<string, BatterLine>;
  bowlers: Record<string, BowlerLine>;
  extras: ExtrasBreakdown;
  fallOfWickets: FallOfWicket[];
  overs: OverAggregate[];
  currentOverRuns: number;
  currentOverWickets: number;
  currentOverLegalBalls: number;
  currentOverDeliveries: number;
  currentOverBowlerRunsStart: number;
  currentOverStartSeq: number;
  currentPartnership: Partnership;
  bestPartnership: Partnership;
  fours: number;
  sixes: number;
  dots: number;
  completed: boolean;
  completedReason: 'all_out' | 'overs_complete' | 'chase_complete' | null;
  battingOrder: string[];
  bowlingPool: string[];
}

export interface CricketMatchState {
  matchId: string;
  cycleId: number;
  innings: 1 | 2;
  target: number | null;
  innings1: InningsState;
  innings2: InningsState | null;
  phase: 'innings1' | 'innings2' | 'completed';
  winnerTeam: string | null;
  resultSummary: string | null;
  lastSeq: number;
  lastBallAt: number | null;
  homeTeam: TeamInfo;
  awayTeam: TeamInfo;
  firstBattingIsHome: boolean;
  currentOverBalls: BallEvent[];
}

export interface MatchSnapshotResponse {
  id: string;
  title: string;
  shortTitle: string;
  venue: string;
  format: string;
  status: 'live' | 'completed' | 'upcoming' | 'paused';
  isDemo: boolean;
  isSandbox: boolean;
  isSimulated: boolean;
  cycleId: number;
  lastSeq: number;
  innings: 1 | 2;
  over: number;
  phase: 'innings1' | 'innings2' | 'completed';
  score: ScoreSummary;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  chaseLine: string;
  resultSummary: string | null;
  winnerTeam: string | null;
  nextPredictableOver: NextPredictableOver | null;
  homeTeam: { id: string; name: string; shortName: string; color: string };
  awayTeam: { id: string; name: string; shortName: string; color: string };
  battingTeam: { name: string; shortName: string };
  bowlingTeam: { name: string; shortName: string };
  innings1Summary: { battingTeam: string; battingShort: string; score: ScoreSummary } | null;
  striker: BatterLine | null;
  nonStriker: BatterLine | null;
  currentBowler: BowlerLine | null;
  freeHit: boolean;
  currentOverBalls: BallEvent[];
  recentBalls: BallEvent[];
  lastBall: BallEvent | null;
  scorecard: {
    innings1: InningsScorecard;
    innings2: InningsScorecard | null;
  };
  connections: number;
  serverTime: number;
}

export interface InningsScorecard {
  innings: 1 | 2;
  battingTeam: string;
  battingShort: string;
  bowlingTeam: string;
  bowlingShort: string;
  score: ScoreSummary;
  completed: boolean;
  completedReason: string | null;
  batters: BatterLine[];
  bowlers: BowlerLine[];
  extras: ExtrasBreakdown;
  fallOfWickets: FallOfWicket[];
  overs: OverAggregate[];
  currentPartnership: Partnership;
  bestPartnership: Partnership;
  fours: number;
  sixes: number;
  dots: number;
}

export interface MatchListItem {
  id: string;
  title: string;
  shortTitle: string;
  venue: string;
  format: string;
  status: 'live' | 'completed' | 'upcoming' | 'paused';
  isDemo: boolean;
  isSimulated: boolean;
  scheduledAt: string | null;
  cycleId: number;
  lastSeq: number;
  homeTeam: { id: string; name: string; shortName: string; color: string };
  awayTeam: { id: string; name: string; shortName: string; color: string };
  innings1Score: { teamShort: string; score: ScoreSummary } | null;
  innings2Score: { teamShort: string; score: ScoreSummary } | null;
  statusLine: string;
  connections: number;
}

export interface PersonalPrediction {
  id: string;
  cycleId: number;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  status: 'pending' | 'settled' | 'void';
  actualRuns: number | null;
  points: number;
  exactHit: boolean;
  submittedAt: string;
  settledAt: string | null;
}

export interface UserPredictionState {
  nextPredictableOver: NextPredictableOver | null;
  currentPick: PersonalPrediction | null;
  inProgressPick: PersonalPrediction | null;
  lastSettled: PersonalPrediction | null;
  history: PersonalPrediction[];
  summary: {
    points: number;
    exactHits: number;
    settledCount: number;
    accuracyPct: number | null;
  };
}

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 0);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}
