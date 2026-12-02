-- Music (2026-12): what the wall is playing from Jellyfin. Transient; nothing here is exported.
-- listen_queue is the play order; listen_player is the one player the wall follows.
CREATE TABLE IF NOT EXISTS listen_queue (
  position INTEGER PRIMARY KEY,
  item     TEXT NOT NULL            -- a MusicEntry (kind 'song') as JSON
);
CREATE TABLE IF NOT EXISTS listen_player (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  position   INTEGER,
  status     TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'playing', 'paused')),
  seq        INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT
);
INSERT OR IGNORE INTO listen_player (id, status, seq) VALUES (1, 'idle', 0);
