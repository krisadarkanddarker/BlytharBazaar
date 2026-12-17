-- What the screenshot bot read, so admins can see why a character was or wasn't verified automatically.
ALTER TABLE characters ADD COLUMN shot_hash TEXT;
ALTER TABLE characters ADD COLUMN bot_result TEXT; -- match | mismatch | unread | reused | clash | off | limit
ALTER TABLE characters ADD COLUMN bot_name TEXT;
ALTER TABLE characters ADD COLUMN bot_level INTEGER;
CREATE INDEX IF NOT EXISTS characters_shot_hash ON characters (shot_hash);
