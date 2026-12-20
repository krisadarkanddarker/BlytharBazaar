-- One like per account per community kit.
CREATE TABLE IF NOT EXISTS kit_likes (
  kit_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (kit_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_kit_likes_user ON kit_likes(user_id);
