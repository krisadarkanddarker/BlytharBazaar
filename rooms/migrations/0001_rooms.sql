CREATE TABLE rooms (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('Arena','Expedition','Skirmish')),
  team TEXT NOT NULL,
  players_now INTEGER NOT NULL,
  max_players INTEGER NOT NULL,
  region TEXT NOT NULL,
  lang TEXT NOT NULL,
  host_name TEXT NOT NULL,
  name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  host_token_hash TEXT NOT NULL UNIQUE,
  host_guest TEXT NOT NULL,
  host_user_id TEXT,
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  closed INTEGER NOT NULL DEFAULT 0,
  reports INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX rooms_live ON rooms (closed, expires_at);
CREATE INDEX rooms_host ON rooms (host_guest);

CREATE TABLE seats (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id),
  name TEXT NOT NULL,
  guest TEXT NOT NULL,
  user_id TEXT,
  character_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending','in','confirmed','left','kicked')),
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  deadline_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX seats_room ON seats (room_id, status);
CREATE INDEX seats_guest ON seats (guest, status);

CREATE TABLE reports (
  room_id TEXT NOT NULL,
  guest TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (room_id, guest)
);

CREATE TABLE hits (
  ip_hash TEXT NOT NULL,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX hits_ip ON hits (ip_hash, kind, at);
