-- Crafting market-price snapshots for profit-history sparklines.
-- One row per item per snapshot tick; the cron worker rotates through all
-- craft-related item ids in batches so upstream rate limits stay safe.
CREATE TABLE IF NOT EXISTS craft_snapshots (
  item_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  ask REAL,
  fair REAL,
  confidence TEXT,
  sample INTEGER,
  PRIMARY KEY (item_id, ts)
);
CREATE INDEX IF NOT EXISTS craft_snapshots_ts ON craft_snapshots (ts);
