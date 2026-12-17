-- A device that has entered the admin code once stays unlocked for that admin account.
-- token_hash is the hash of the random cookie value. code_check is a hash of the cookie value plus the
-- current admin code, so changing the admin code signs every remembered device out of admin.
CREATE TABLE admin_devices (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  code_check TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL
);
CREATE INDEX admin_devices_user ON admin_devices (user_id);
