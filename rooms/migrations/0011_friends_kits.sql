-- Friends, direct messages and published kits.

-- One row per direction of a friend request/relationship.
CREATE TABLE friendships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  friend_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted')),
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, friend_id)
);
CREATE INDEX friendships_friend ON friendships (friend_id, status);

-- Direct messages between friends. Optional kit or room attachments render
-- as cards on the receiving end.
CREATE TABLE direct_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  body TEXT,
  kit TEXT,
  room_id TEXT,
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
CREATE INDEX dm_pair ON direct_messages (from_id, to_id, id);

-- Publicly published kit-builder builds.
CREATE TABLE published_kits (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  cls TEXT,
  skin TEXT,
  payload TEXT NOT NULL,
  gear_score INTEGER,
  cost INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX kits_created ON published_kits (created_at DESC);
