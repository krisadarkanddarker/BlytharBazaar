-- Admin pages need both the admin account and the admin code. A correct code unlocks this one session for a while.
ALTER TABLE sessions ADD COLUMN admin_until INTEGER;
