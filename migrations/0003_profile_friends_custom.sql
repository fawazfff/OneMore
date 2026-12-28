-- v3: profile basics (username, bio, uploaded photo), real friendships,
-- in-app challenge invites, and custom challenges for any activity.
-- Existing challenges keep working: activity and unit are backfilled from
-- the old exercise column, so a push-up challenge stays a push-up one.

ALTER TABLE users ADD COLUMN username TEXT;
ALTER TABLE users ADD COLUMN bio TEXT;
ALTER TABLE users ADD COLUMN avatar_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username) WHERE username IS NOT NULL;

-- One row per friendship, smaller user id first, so a pair can only be
-- stored once whichever direction the invite went.
CREATE TABLE friendships (
  user_low TEXT NOT NULL REFERENCES users(id),
  user_high TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_low, user_high),
  CHECK (user_low < user_high)
);
CREATE INDEX idx_friendships_high ON friendships(user_high);

-- A challenge created for a chosen friend waits here until they accept.
-- Accepting adds them to members. Nothing is faked as a notification;
-- the invite shows in the app on their next visit.
CREATE TABLE challenge_invites (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  from_user TEXT NOT NULL REFERENCES users(id),
  to_user TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  responded_at TEXT,
  UNIQUE (challenge_id, to_user)
);
CREATE INDEX idx_challenge_invites_to ON challenge_invites(to_user, status);

ALTER TABLE challenges ADD COLUMN activity TEXT;
ALTER TABLE challenges ADD COLUMN unit TEXT;
UPDATE challenges SET activity = exercise, unit = exercise WHERE activity IS NULL;
