-- One-time codes that link a Discord user to a site account via the bot's /link command.
CREATE TABLE IF NOT EXISTS discord_link_codes (
  code TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_discord_link_codes_user ON discord_link_codes (user_id);
