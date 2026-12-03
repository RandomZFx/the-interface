-- Tasks (2026-12): the household's one shared list.
CREATE TABLE todo_items (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  who         TEXT NOT NULL DEFAULT '[]',  -- user ids; none is anyone
  rule        TEXT NOT NULL,               -- TaskRule (shared/tasks-words.ts)
  starts      TEXT NOT NULL,               -- the day repeats are counted from
  created_at  TEXT NOT NULL,
  archived_at TEXT
);
-- One row per time it was done: the day it was due, and the day someone did it.
CREATE TABLE todo_done (
  item_id  TEXT NOT NULL REFERENCES todo_items(id) ON DELETE CASCADE,
  due      TEXT NOT NULL,
  done_day TEXT NOT NULL,
  done_at  TEXT NOT NULL,
  PRIMARY KEY (item_id, due)
);
CREATE INDEX todo_done_day ON todo_done(done_day);
