-- Discord trade reputation, pushed by the bot each poll cycle.
-- Joined to site users through users.discord_id for profile display.
CREATE TABLE IF NOT EXISTS discord_rep (
  discord_id TEXT PRIMARY KEY,
  rep INTEGER NOT NULL DEFAULT 0,
  votes INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
