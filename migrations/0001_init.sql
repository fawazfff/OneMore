CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT UNIQUE,
  email TEXT,
  name TEXT NOT NULL,
  picture TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE challenges (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  exercise TEXT NOT NULL DEFAULT 'push-ups',
  start_date TEXT NOT NULL,
  start_reps INTEGER NOT NULL DEFAULT 1,
  daily_increase INTEGER NOT NULL DEFAULT 1,
  duration_days INTEGER NOT NULL DEFAULT 365,
  stake TEXT NOT NULL DEFAULT 'Loser buys dinner, winner picks the place',
  timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
  invite_code TEXT NOT NULL UNIQUE,
  restaurant TEXT,
  rematch_of TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE members (
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (challenge_id, user_id)
);
CREATE INDEX idx_members_user ON members(user_id);

CREATE TABLE proofs (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  day_date TEXT NOT NULL,
  reps INTEGER NOT NULL,
  note TEXT,
  video_key TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (challenge_id, user_id, day_date)
);
CREATE INDEX idx_proofs_challenge ON proofs(challenge_id, day_date);

CREATE TABLE nudges (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  from_user TEXT NOT NULL REFERENCES users(id),
  to_user TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  seen_at TEXT
);
CREATE INDEX idx_nudges_to ON nudges(to_user, challenge_id, seen_at);
