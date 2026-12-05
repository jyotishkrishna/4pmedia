-- 0034_security_hardening.sql
-- Every /auth/refresh and /auth/logout looks a session up by its refresh token
-- hash; without an index that is a sequential scan of the whole sessions table.
CREATE INDEX IF NOT EXISTS idx_sessions_refresh_token_hash
  ON sessions (refresh_token_hash);

-- Security > Sessions lists and counts only live sessions.
CREATE INDEX IF NOT EXISTS idx_sessions_active_created
  ON sessions (created_at DESC)
  WHERE revoked_at IS NULL;
