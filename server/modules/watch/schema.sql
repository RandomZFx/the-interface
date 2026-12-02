-- Watch: YouTube videos the family sends to the kitchen wall.
-- watch_items is the queue (and a short history); watch_player is the one
-- player the wall obeys. Both are transient: nothing here is exported.
CREATE TABLE IF NOT EXISTS watch_items (
  id        TEXT PRIMARY KEY,
  video_id  TEXT NOT NULL,
  title     TEXT NOT NULL,
  channel   TEXT,
  added_by  TEXT,
  added_at  TEXT NOT NULL,
  state     TEXT NOT NULL CHECK (state IN ('queued', 'playing', 'played', 'removed')),
  played_at TEXT
);
CREATE INDEX IF NOT EXISTS watch_items_state ON watch_items(state, added_at);

CREATE TABLE IF NOT EXISTS watch_player (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  item_id    TEXT,
  status     TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'playing', 'paused')),
  seq        INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT
);
INSERT OR IGNORE INTO watch_player (id, status, seq) VALUES (1, 'idle', 0);
