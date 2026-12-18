CREATE TABLE IF NOT EXISTS discord_trades (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  discord_id TEXT NOT NULL,
  author TEXT,
  item TEXT NOT NULL,
  rarity TEXT,
  price TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_discord_trades_status ON discord_trades(status, created_at DESC);
