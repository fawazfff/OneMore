ALTER TABLE proofs ADD COLUMN approved_by TEXT;
ALTER TABLE proofs ADD COLUMN approved_at TEXT;
ALTER TABLE proofs ADD COLUMN auto_approved INTEGER NOT NULL DEFAULT 0;
-- Existing proofs were posted under the old rules, so they count.
UPDATE proofs SET approved_at = created_at, auto_approved = 1 WHERE approved_at IS NULL;

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  from_user TEXT NOT NULL,
  to_user TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_messages_pair ON messages (from_user, to_user, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_unread ON messages (to_user, read_at);
