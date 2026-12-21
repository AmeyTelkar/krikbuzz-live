-- Krikbuzz Live initial schema (PostgreSQL, plain pg, zero ORM)
-- Every delivery commits under SELECT ... FROM matches WHERE id = $1 FOR UPDATE
-- so seq increments strictly monotonically across innings, cycles, restarts, and nodes.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  short_title TEXT NOT NULL,
  venue TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'T20',
  status TEXT NOT NULL CHECK (status IN ('live', 'completed', 'upcoming', 'paused')),
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  is_sandbox BOOLEAN NOT NULL DEFAULT FALSE,
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  team_home_id TEXT NOT NULL,
  team_home_name TEXT NOT NULL,
  team_home_short TEXT NOT NULL,
  team_home_color TEXT NOT NULL,
  team_away_id TEXT NOT NULL,
  team_away_name TEXT NOT NULL,
  team_away_short TEXT NOT NULL,
  team_away_color TEXT NOT NULL,
  scheduled_at TIMESTAMPTZ,
  active_cycle_id INTEGER NOT NULL DEFAULT 1,
  last_seq INTEGER NOT NULL DEFAULT 0,
  last_ball_at TIMESTAMPTZ,
  next_due_at TIMESTAMPTZ,
  interval_ms INTEGER NOT NULL DEFAULT 2450 CHECK (interval_ms >= 250),
  snapshot JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS match_cycles (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle_id INTEGER NOT NULL CHECK (cycle_id >= 1),
  status TEXT NOT NULL CHECK (status IN ('live', 'completed')),
  seed TEXT NOT NULL,
  innings1_team TEXT NOT NULL,
  innings2_team TEXT NOT NULL,
  toss_summary TEXT,
  innings1_score JSONB,
  innings2_score JSONB,
  result_summary TEXT,
  winner_team TEXT,
  start_seq INTEGER,
  end_seq INTEGER,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  pruned_at TIMESTAMPTZ,
  PRIMARY KEY (match_id, cycle_id)
);

CREATE INDEX IF NOT EXISTS idx_match_cycles_completed
  ON match_cycles (match_id, status, completed_at DESC);

CREATE TABLE IF NOT EXISTS balls (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL CHECK (seq >= 1),
  cycle_id INTEGER NOT NULL CHECK (cycle_id >= 1),
  innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
  over_num INTEGER NOT NULL CHECK (over_num >= 1),
  ball_in_over INTEGER NOT NULL CHECK (ball_in_over >= 0 AND ball_in_over <= 6),
  delivery_in_over INTEGER NOT NULL CHECK (delivery_in_over >= 1),
  legal BOOLEAN NOT NULL,
  free_hit BOOLEAN NOT NULL DEFAULT FALSE,
  batter TEXT NOT NULL,
  non_striker TEXT NOT NULL,
  bowler TEXT NOT NULL,
  bat_runs INTEGER NOT NULL CHECK (bat_runs >= 0),
  extra_type TEXT CHECK (extra_type IN ('wide', 'noball', 'bye', 'legbye')),
  extra_runs INTEGER NOT NULL DEFAULT 0 CHECK (extra_runs >= 0),
  runs INTEGER NOT NULL CHECK (runs >= 0),
  wicket JSONB,
  score_after JSONB NOT NULL,
  commentary TEXT NOT NULL,
  commentary_source TEXT NOT NULL DEFAULT 'template' CHECK (commentary_source IN ('template', 'ai')),
  commentary_model TEXT,
  committed_ts BIGINT NOT NULL,
  PRIMARY KEY (match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_balls_cycle_innings_over
  ON balls (match_id, cycle_id, innings, over_num, seq);

CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_seq
  ON balls (match_id, cycle_id, seq);

CREATE TABLE IF NOT EXISTS commentary_jobs (
  match_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'ai_complete', 'skipped_no_viewers', 'skipped_budget', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  model TEXT,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_commentary_jobs_pending
  ON commentary_jobs (status, next_attempt_at);

CREATE TABLE IF NOT EXISTS predictions (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle_id INTEGER NOT NULL CHECK (cycle_id >= 1),
  innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
  over_num INTEGER NOT NULL CHECK (over_num >= 1),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'settled', 'void')),
  actual_runs INTEGER,
  points INTEGER NOT NULL DEFAULT 0,
  exact_hit BOOLEAN NOT NULL DEFAULT FALSE,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  settled_at TIMESTAMPTZ,
  UNIQUE (match_id, cycle_id, innings, over_num, user_id)
);

CREATE INDEX IF NOT EXISTS idx_predictions_window
  ON predictions (match_id, cycle_id, innings, over_num, status);

CREATE INDEX IF NOT EXISTS idx_predictions_cycle_user
  ON predictions (match_id, cycle_id, user_id, status);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  text TEXT NOT NULL CHECK (char_length(text) BETWEEN 1 AND 280),
  client_request_id TEXT,
  moderation_source TEXT NOT NULL CHECK (moderation_source IN ('llm', 'local-fallback')),
  moderation_model TEXT,
  moderation_category TEXT NOT NULL DEFAULT 'clean',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, user_id, client_request_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_match_time
  ON chat_messages (match_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS chat_rate_events (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_rate_events_user_time
  ON chat_rate_events (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS innings_summaries (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle_id INTEGER NOT NULL CHECK (cycle_id >= 1),
  innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
  as_of_seq INTEGER NOT NULL,
  total_runs INTEGER NOT NULL,
  total_wickets INTEGER NOT NULL,
  overs TEXT NOT NULL,
  target INTEGER,
  result_line TEXT NOT NULL,
  highlights JSONB NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('template', 'ai')),
  model TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (match_id, cycle_id, innings)
);

CREATE TABLE IF NOT EXISTS outbox_events (
  id BIGSERIAL PRIMARY KEY,
  match_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  ref_seq INTEGER,
  dedupe_key TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL,
  published_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_outbox_unpublished
  ON outbox_events (id) WHERE published_at IS NULL;

CREATE TABLE IF NOT EXISTS llm_usage_daily (
  usage_date DATE PRIMARY KEY,
  calls INTEGER NOT NULL DEFAULT 0,
  commentary_calls INTEGER NOT NULL DEFAULT 0,
  moderation_calls INTEGER NOT NULL DEFAULT 0,
  ask_calls INTEGER NOT NULL DEFAULT 0,
  summary_calls INTEGER NOT NULL DEFAULT 0,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id TEXT NOT NULL,
  action TEXT NOT NULL,
  result_seq INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id TEXT NOT NULL DEFAULT 'demo',
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS push_deliveries (
  subscription_id TEXT NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  match_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (subscription_id, match_id, seq)
);
