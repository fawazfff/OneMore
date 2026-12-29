-- v6.2: web push notifications. Subscriptions belong to one user,
-- endpoints are unique per device/browser. Turning notifications off
-- in Profile sets push_enabled = 0 and deletes the subscriptions.
-- push_log is the dedupe and spam-cap record: one row per send
-- decision, unique dedupe_key where a repeat must never go out.
ALTER TABLE users ADD COLUMN push_enabled INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions (user_id);

CREATE TABLE IF NOT EXISTS push_log (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  actor_id TEXT,
  type TEXT NOT NULL,
  dedupe_key TEXT UNIQUE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_log_user_time ON push_log (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_push_log_cooldown ON push_log (user_id, actor_id, type, created_at);
