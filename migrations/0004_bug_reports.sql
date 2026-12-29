CREATE TABLE IF NOT EXISTS bug_reports (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  username TEXT,
  screen TEXT NOT NULL,
  message TEXT NOT NULL,
  contact_email TEXT,
  app_version TEXT,
  page TEXT,
  user_agent TEXT,
  emailed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bug_reports_created ON bug_reports (created_at);
