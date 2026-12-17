-- Dungeon Map pins: saved per account, grouped into categories the owner can
-- share with friends (view or edit, chosen per friend).

CREATE TABLE pin_categories (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX pin_categories_owner ON pin_categories (owner_id);

-- Friends invited to a category. status 'invited' until they join.
CREATE TABLE pin_category_members (
  category_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  can_edit INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','joined')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (category_id, user_id)
);
CREATE INDEX pin_members_user ON pin_category_members (user_id, status);

CREATE TABLE map_pins (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL,
  map TEXT NOT NULL,
  floor INTEGER NOT NULL,
  room TEXT NOT NULL,
  fx REAL NOT NULL,
  fy REAL NOT NULL,
  note TEXT,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX map_pins_cat_map ON map_pins (category_id, map);
