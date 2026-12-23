-- Security hardening: add token_version so password changes invalidate existing JWTs immediately.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;
