-- 002: Lossless compressed ball archives + durable AI commentary TTL/status + lane budgets
-- Never delete deliveries: completed cycles older than the hot window are gzip-compressed
-- into ball_archives and transparently decompressed during replay.

CREATE TABLE IF NOT EXISTS ball_archives (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle_id INTEGER NOT NULL CHECK (cycle_id >= 1),
  start_seq INTEGER NOT NULL CHECK (start_seq >= 1),
  end_seq INTEGER NOT NULL CHECK (end_seq >= start_seq),
  ball_count INTEGER NOT NULL CHECK (ball_count >= 1),
  encoding TEXT NOT NULL DEFAULT 'gzip-json' CHECK (encoding = 'gzip-json'),
  payload BYTEA NOT NULL,
  uncompressed_bytes INTEGER NOT NULL CHECK (uncompressed_bytes >= 1),
  compressed_bytes INTEGER NOT NULL CHECK (compressed_bytes >= 1),
  archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (match_id, cycle_id)
);

CREATE INDEX IF NOT EXISTS idx_ball_archives_seq_range
  ON ball_archives (match_id, start_seq, end_seq);

ALTER TABLE match_cycles
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

-- Expand commentary_jobs statuses to include expired_template (TTL) and drop viewer-skip assumption
ALTER TABLE commentary_jobs
  DROP CONSTRAINT IF EXISTS commentary_jobs_status_check;

ALTER TABLE commentary_jobs
  ADD CONSTRAINT commentary_jobs_status_check
  CHECK (status IN (
    'pending',
    'processing',
    'ai_complete',
    'expired_template',
    'skipped_budget',
    'skipped_no_viewers',
    'failed'
  ));

ALTER TABLE commentary_jobs
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + interval '3 minutes');

CREATE INDEX IF NOT EXISTS idx_commentary_jobs_newest_pending
  ON commentary_jobs (match_id, seq DESC)
  WHERE status = 'pending';

-- Track interactive/reserved lane usage separately from commentary lane usage
ALTER TABLE llm_usage_daily
  ADD COLUMN IF NOT EXISTS commentary_budget_used INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reserved_budget_used INTEGER NOT NULL DEFAULT 0;
