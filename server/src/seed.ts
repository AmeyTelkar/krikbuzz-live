import {
  applyDelivery,
  buildInningsSummary,
  createInitialMatchState,
  KOLHAPUR_KINGS,
  NAGPUR_KNIGHTS,
  NASHIK_MAVERICKS,
  PUNE_FALCONS,
  SOLAPUR_STRIKERS,
  THANE_TITANS,
  type TeamInfo,
} from '@krikbuzz/shared';
import type { AppConfig } from './config.js';
import type { DbPool } from './db.js';
import { withTransaction } from './db.js';
import { ensureSeedUser } from './auth/service.js';
import { logger } from './logger.js';
import { generateDeliveryOutcome } from './simulator/generator.js';

async function seedCompletedSimulatedMatch(
  pool: DbPool,
  opts: {
    id: string;
    title: string;
    shortTitle: string;
    venue: string;
    home: TeamInfo;
    away: TeamInfo;
    seed: string;
    hoursAgo: number;
  },
): Promise<void> {
  await withTransaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`seed:${opts.id}`]);
    const existing = await client.query('SELECT id FROM matches WHERE id = $1', [opts.id]);
    if (existing.rows.length > 0) return;

    const baseTs = Date.now() - opts.hoursAgo * 3600_000;
    let state = createInitialMatchState(opts.id, 1, opts.home, opts.away, true);
    let seq = 0;

    // Run real deterministic cricket engine until match completes
    const ballsToInsert: Array<ReturnType<typeof applyDelivery>['ball']> = [];
    let guard = 0;
    while (state.phase !== 'completed' && guard < 360) {
      guard += 1;
      seq += 1;
      const outcome = generateDeliveryOutcome(state, opts.seed, seq);
      const applied = applyDelivery(state, outcome, { seq, ts: baseTs + seq * 2500 });
      state = applied.state;
      ballsToInsert.push(applied.ball);
    }

    await client.query(
      `INSERT INTO matches (
         id, title, short_title, venue, format, status, is_demo, is_sandbox, is_simulated,
         team_home_id, team_home_name, team_home_short, team_home_color,
         team_away_id, team_away_name, team_away_short, team_away_color,
         scheduled_at, active_cycle_id, last_seq, last_ball_at, snapshot
       ) VALUES (
         $1, $2, $3, $4, 'T20', 'completed', FALSE, FALSE, TRUE,
         $5, $6, $7, $8,
         $9, $10, $11, $12,
         to_timestamp($13 / 1000.0), 1, $14, to_timestamp($15 / 1000.0), $16
       )`,
      [
        opts.id,
        opts.title,
        opts.shortTitle,
        opts.venue,
        opts.home.id,
        opts.home.name,
        opts.home.shortName,
        opts.home.color,
        opts.away.id,
        opts.away.name,
        opts.away.shortName,
        opts.away.color,
        baseTs,
        seq,
        baseTs + seq * 2500,
        JSON.stringify(state),
      ],
    );

    await client.query(
      `INSERT INTO match_cycles (
         match_id, cycle_id, status, seed, innings1_team, innings2_team, toss_summary,
         innings1_score, innings2_score, result_summary, winner_team, start_seq, end_seq, completed_at
       ) VALUES (
         $1, 1, 'completed', $2, $3, $4, $5, $6, $7, $8, $9, 1, $10, to_timestamp($11 / 1000.0)
       )`,
      [
        opts.id,
        opts.seed,
        state.innings1.battingTeam,
        state.innings2?.battingTeam ?? opts.away.name,
        `${state.innings1.battingTeam} won the simulated toss and batted first.`,
        JSON.stringify({
          runs: state.innings1.runs,
          wickets: state.innings1.wickets,
          overs: `${Math.floor(state.innings1.legalBalls / 6)}.${state.innings1.legalBalls % 6}`,
          legalBalls: state.innings1.legalBalls,
          runRate:
            state.innings1.legalBalls > 0
              ? Math.round((state.innings1.runs * 600) / state.innings1.legalBalls) / 100
              : 0,
        }),
        state.innings2
          ? JSON.stringify({
              runs: state.innings2.runs,
              wickets: state.innings2.wickets,
              overs: `${Math.floor(state.innings2.legalBalls / 6)}.${state.innings2.legalBalls % 6}`,
              legalBalls: state.innings2.legalBalls,
              runRate:
                state.innings2.legalBalls > 0
                  ? Math.round((state.innings2.runs * 600) / state.innings2.legalBalls) / 100
                  : 0,
            })
          : null,
        state.resultSummary,
        state.winnerTeam,
        seq,
        baseTs + seq * 2500,
      ],
    );

    // Bulk insert deliveries in chunks of 50
    for (let i = 0; i < ballsToInsert.length; i += 50) {
      const chunk = ballsToInsert.slice(i, i + 50);
      const values: unknown[] = [];
      const placeholders = chunk.map((b, idx) => {
        const o = idx * 20;
        values.push(
          opts.id,
          b.seq,
          b.cycleId,
          b.innings,
          b.over,
          b.ballInOver,
          b.deliveryInOver,
          b.legal,
          b.freeHit,
          b.batter,
          b.nonStriker,
          b.bowler,
          b.batRuns,
          b.extras.type,
          b.extras.runs,
          b.runs,
          b.wicket ? JSON.stringify(b.wicket) : null,
          JSON.stringify(b.score),
          b.commentary,
          b.ts,
        );
        return `($${o + 1},$${o + 2},$${o + 3},$${o + 4},$${o + 5},$${o + 6},$${o + 7},$${o + 8},$${o + 9},$${o + 10},$${o + 11},$${o + 12},$${o + 13},$${o + 14},$${o + 15},$${o + 16},$${o + 17},$${o + 18},$${o + 19},'template',$${o + 20})`;
      });
      await client.query(
        `INSERT INTO balls (
           match_id, seq, cycle_id, innings, over_num, ball_in_over, delivery_in_over,
           legal, free_hit, batter, non_striker, bowler, bat_runs, extra_type, extra_runs,
           runs, wicket, score_after, commentary, commentary_source, committed_ts
         ) VALUES ${placeholders.join(',')}`,
        values,
      );
    }

    for (const inn of [1, 2] as const) {
      if (inn === 2 && !state.innings2) continue;
      const summary = buildInningsSummary(state, inn, seq, new Date(baseTs + seq * 2500).toISOString());
      await client.query(
        `INSERT INTO innings_summaries (
           match_id, cycle_id, innings, as_of_seq, total_runs, total_wickets, overs,
           target, result_line, highlights, source, model
         ) VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9, 'template', NULL)
         ON CONFLICT DO NOTHING`,
        [
          opts.id,
          inn,
          seq,
          summary.totalRuns,
          summary.totalWickets,
          summary.overs,
          summary.target,
          summary.resultLine,
          JSON.stringify(summary.highlights),
        ],
      );
    }
  });
}

async function seedUpcomingMatch(
  pool: DbPool,
  opts: {
    id: string;
    title: string;
    shortTitle: string;
    venue: string;
    home: TeamInfo;
    away: TeamInfo;
    hoursFromNow: number;
  },
): Promise<void> {
  const scheduled = new Date(Date.now() + opts.hoursFromNow * 3600_000).toISOString();
  await pool.query(
    `INSERT INTO matches (
       id, title, short_title, venue, format, status, is_demo, is_sandbox, is_simulated,
       team_home_id, team_home_name, team_home_short, team_home_color,
       team_away_id, team_away_name, team_away_short, team_away_color,
       scheduled_at, active_cycle_id, last_seq
     ) VALUES (
       $1, $2, $3, $4, 'T20', 'upcoming', FALSE, FALSE, TRUE,
       $5, $6, $7, $8,
       $9, $10, $11, $12,
       $13, 1, 0
     )
     ON CONFLICT (id) DO NOTHING`,
    [
      opts.id,
      opts.title,
      opts.shortTitle,
      opts.venue,
      opts.home.id,
      opts.home.name,
      opts.home.shortName,
      opts.home.color,
      opts.away.id,
      opts.away.name,
      opts.away.shortName,
      opts.away.color,
      scheduled,
    ],
  );
}

/**
 * Idempotent seed: never resets seq, never wipes existing match history, safe to rerun on every boot.
 */
export async function runSeed(pool: DbPool, cfg: AppConfig): Promise<void> {
  // 1. Seed live "demo" match
  await withTransaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['seed:demo']);
    const existing = await client.query('SELECT id FROM matches WHERE id = $1', ['demo']);
    if (existing.rows.length === 0) {
      const initial = createInitialMatchState('demo', 1, PUNE_FALCONS, SOLAPUR_STRIKERS, true);
      await client.query(
        `INSERT INTO matches (
           id, title, short_title, venue, format, status, is_demo, is_sandbox, is_simulated,
           team_home_id, team_home_name, team_home_short, team_home_color,
           team_away_id, team_away_name, team_away_short, team_away_color,
           active_cycle_id, last_seq, next_due_at, interval_ms, snapshot
         ) VALUES (
           'demo',
           'Solapur Strikers vs Pune Falcons',
           'SOL v PUN',
           'Deccan Floodlight Arena, Pune',
           'T20',
           'live',
           TRUE,
           FALSE,
           TRUE,
           $1, $2, $3, $4,
           $5, $6, $7, $8,
           1, 0, NOW(), $9, $10
         )`,
        [
          SOLAPUR_STRIKERS.id,
          SOLAPUR_STRIKERS.name,
          SOLAPUR_STRIKERS.shortName,
          SOLAPUR_STRIKERS.color,
          PUNE_FALCONS.id,
          PUNE_FALCONS.name,
          PUNE_FALCONS.shortName,
          PUNE_FALCONS.color,
          cfg.SIMULATOR_INTERVAL_MS,
          JSON.stringify(initial),
        ],
      );
      await client.query(
        `INSERT INTO match_cycles
           (match_id, cycle_id, status, seed, innings1_team, innings2_team, toss_summary, start_seq)
         VALUES ('demo', 1, 'live', 'demo-seed-c1', $1, $2, $3, 1)
         ON CONFLICT DO NOTHING`,
        [
          PUNE_FALCONS.name,
          SOLAPUR_STRIKERS.name,
          `${PUNE_FALCONS.name} won the simulated toss and chose to bat first.`,
        ],
      );
    }
  });

  // 2. Seed two completed matches built by the REAL cricket engine
  await seedCompletedSimulatedMatch(pool, {
    id: 'completed-1',
    title: 'Nagpur Knights vs Kolhapur Kings',
    shortTitle: 'NGP v KOL',
    venue: 'Vidarbha Night Stadium, Nagpur',
    home: NAGPUR_KNIGHTS,
    away: KOLHAPUR_KINGS,
    seed: 'completed-seed-ngp-kol-1',
    hoursAgo: 6,
  });

  await seedCompletedSimulatedMatch(pool, {
    id: 'completed-2',
    title: 'Thane Titans vs Nashik Mavericks',
    shortTitle: 'THN v NSK',
    venue: 'Harbour Lights Ground, Thane',
    home: THANE_TITANS,
    away: NASHIK_MAVERICKS,
    seed: 'completed-seed-thn-nsk-2',
    hoursAgo: 20,
  });

  // 3. Seed two upcoming fictional fixtures (truthful future times)
  await seedUpcomingMatch(pool, {
    id: 'upcoming-1',
    title: 'Pune Falcons vs Nagpur Knights',
    shortTitle: 'PUN v NGP',
    venue: 'Deccan Floodlight Arena, Pune',
    home: PUNE_FALCONS,
    away: NAGPUR_KNIGHTS,
    hoursFromNow: 18,
  });

  await seedUpcomingMatch(pool, {
    id: 'upcoming-2',
    title: 'Solapur Strikers vs Kolhapur Kings',
    shortTitle: 'SOL v KOL',
    venue: 'Indira Stadium, Solapur',
    home: SOLAPUR_STRIKERS,
    away: KOLHAPUR_KINGS,
    hoursFromNow: 42,
  });

  // 4. Seed disposable fan and admin test accounts (idempotent)
  await ensureSeedUser(pool, {
    email: cfg.SEED_FAN_EMAIL,
    password: cfg.SEED_FAN_PASSWORD,
    name: cfg.SEED_FAN_NAME,
    role: 'fan',
  });
  await ensureSeedUser(pool, {
    email: cfg.SEED_ADMIN_EMAIL,
    password: cfg.SEED_ADMIN_PASSWORD,
    name: cfg.SEED_ADMIN_NAME,
    role: 'admin',
  });

  logger.info('Seed completed idempotently');
}
