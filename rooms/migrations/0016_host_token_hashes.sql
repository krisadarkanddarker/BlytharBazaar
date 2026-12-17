-- Keep the last few host manage tokens valid per room so freshly issued
-- links don't kill other open manage tabs (self-heal redirect loop).
ALTER TABLE rooms ADD COLUMN host_token_hashes TEXT;
UPDATE rooms SET host_token_hashes = json_array(host_token_hash) WHERE host_token_hash IS NOT NULL;
