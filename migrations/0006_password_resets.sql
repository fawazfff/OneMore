-- v6.1: forgot password. Only a hash of the 6-digit code is stored,
-- never the code itself. Codes expire after 15 minutes, allow a small
-- number of tries, work once, and a new request kills the old code.
CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_password_resets_email ON password_resets (email, created_at);
