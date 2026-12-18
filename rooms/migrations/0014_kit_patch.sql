-- Remember which game patch a published kit was built on.
ALTER TABLE published_kits ADD COLUMN patch TEXT;
