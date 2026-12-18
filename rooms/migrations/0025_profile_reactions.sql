CREATE TABLE IF NOT EXISTS profile_reactions (
  profile_user_id TEXT NOT NULL,
  reactor_user_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (profile_user_id, reactor_user_id, emoji)
);
CREATE INDEX IF NOT EXISTS idx_profile_reactions_profile ON profile_reactions(profile_user_id);
