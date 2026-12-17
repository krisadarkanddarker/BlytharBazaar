-- Season re-verification: a verified character only counts while its season
-- matches the current SEASON var. Existing rows default to season 11 (the
-- current season) so nobody is forced to re-verify on this deploy.
ALTER TABLE characters ADD COLUMN season INTEGER NOT NULL DEFAULT 11;
