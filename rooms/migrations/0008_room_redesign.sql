-- Room redesign: map, optional details, verified-only rooms, Start, host character, room chat.
ALTER TABLE rooms ADD COLUMN map TEXT NOT NULL DEFAULT 'Random';
ALTER TABLE rooms ADD COLUMN extras TEXT NOT NULL DEFAULT '{}';
ALTER TABLE rooms ADD COLUMN verified_only INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rooms ADD COLUMN started INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rooms ADD COLUMN host_character_id TEXT;

CREATE TABLE room_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL,
  seat_id TEXT,
  name TEXT NOT NULL,
  is_host INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX room_messages_room ON room_messages (room_id, id);
