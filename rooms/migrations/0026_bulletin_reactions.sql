CREATE TABLE IF NOT EXISTS bulletin_reactions (
  post_key TEXT NOT NULL,
  reactor_user_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_key, reactor_user_id, emoji)
);
CREATE INDEX IF NOT EXISTS idx_bulletin_reactions_post ON bulletin_reactions(post_key);
