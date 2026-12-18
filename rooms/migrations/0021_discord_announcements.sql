-- Discord announcements mirrored from the Skeleton Merchant bot's channel.
CREATE TABLE IF NOT EXISTS discord_announcements (
  discord_id TEXT PRIMARY KEY,
  author TEXT,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_discord_announcements_at ON discord_announcements (created_at);
