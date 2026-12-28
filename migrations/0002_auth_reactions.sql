-- v2: email and password accounts, kudos reactions, auth rate limiting.
-- Emails are stored lowercased from now on and normalised on login, so a
-- plain unique index on email is enough. Existing rows have distinct
-- emails (demo users plus one Google user), so the index is safe to add.
-- If a future database ever has two rows with the same email, this index
-- creation will fail loudly instead of silently merging accounts.

ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN password_salt TEXT;
ALTER TABLE users ADD COLUMN password_iterations INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL;

CREATE TABLE reactions (
  proof_id TEXT NOT NULL REFERENCES proofs(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (proof_id, user_id)
);
CREATE INDEX idx_reactions_user ON reactions(user_id);

CREATE TABLE auth_attempts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  ip TEXT NOT NULL,
  created_at TEXT NOT NULL,
  success INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_auth_attempts_email_ip ON auth_attempts(email, ip, created_at);
