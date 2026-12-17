-- Social features: ratings, profile comments, user reports with evidence,
-- avatars, and room-expiry email reminders.

-- Star ratings (1-5) with optional feedback. One rating per rater per target
-- per room; re-rating the same pair updates the row.
CREATE TABLE ratings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL,
  rater_user_id TEXT NOT NULL,
  target_user_id TEXT NOT NULL,
  target_name TEXT NOT NULL,
  stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  feedback TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(room_id, rater_user_id, target_user_id)
);
CREATE INDEX ratings_target ON ratings (target_user_id, created_at);

-- Profile comments. Signed-in users only.
CREATE TABLE profile_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_user_id TEXT NOT NULL,
  author_user_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX profile_comments_profile ON profile_comments (profile_user_id, id);

-- User reports: typed reports with optional evidence files (kept in KV),
-- a details box and an optional link. Separate from the per-room "reports"
-- counter that hides a listing after 3.
CREATE TABLE user_reports (
  id TEXT PRIMARY KEY,
  reporter_user_id TEXT,
  reporter_guest TEXT,
  reporter_name TEXT,
  target_user_id TEXT,
  target_name TEXT,
  room_id TEXT,
  type TEXT NOT NULL,
  details TEXT,
  link TEXT,
  evidence TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','actioned','dismissed')),
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  reviewed_by TEXT
);
CREATE INDEX user_reports_status ON user_reports (status, created_at);

-- Avatar cache-buster: bumped on every upload so <img> tags refetch.
ALTER TABLE users ADD COLUMN avatar_updated INTEGER;

-- Room expiry reminder flags: one email each at ~30 and ~10 minutes left.
ALTER TABLE rooms ADD COLUMN reminded_30 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rooms ADD COLUMN reminded_10 INTEGER NOT NULL DEFAULT 0;
