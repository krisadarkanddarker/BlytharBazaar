-- User blocks, email preferences, Discord webhooks, notifications.

CREATE TABLE user_blocks (
  user_id TEXT NOT NULL,
  blocked_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, blocked_id)
);
CREATE INDEX user_blocks_blocked ON user_blocks (blocked_id);

ALTER TABLE users ADD COLUMN email_prefs TEXT;
ALTER TABLE users ADD COLUMN discord_webhook TEXT;

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  link TEXT,
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
CREATE INDEX notif_user ON notifications (user_id, id DESC);
CREATE INDEX notif_unread ON notifications (user_id, read_at);
