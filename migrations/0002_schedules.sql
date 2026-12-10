-- Repeating scans, run by the Worker's cron trigger (lib/server/scheduler.ts).

-- One row per business + keyword that repeats. The grid, depth and rule are copied
-- here when the scan is set up, so a run never depends on an older scan still existing.
--   rule         RepeatRule as JSON: every N days/weeks/months, start date, time of day
--   tz           IANA zone the rule's date and time are in (the browser's at setup)
--   next_run_at  UTC epoch seconds of the next run
--   active       0 while paused
CREATE TABLE IF NOT EXISTS schedules (
  id           TEXT PRIMARY KEY,
  business_key TEXT NOT NULL,
  keyword      TEXT NOT NULL,
  business     TEXT NOT NULL,
  grid         TEXT NOT NULL,
  depth        INTEGER NOT NULL,
  zoom         INTEGER NOT NULL,
  rule         TEXT NOT NULL,
  tz           TEXT NOT NULL,
  next_run_at  INTEGER NOT NULL,
  active       INTEGER NOT NULL DEFAULT 1,
  last_scan_id TEXT,
  last_run_at  INTEGER,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  UNIQUE (business_key, keyword)
);

CREATE INDEX IF NOT EXISTS schedules_due ON schedules (active, next_run_at);

-- Grid points a scheduled scan is still waiting on. A row is deleted in the same
-- transaction that writes its result into the scan, so an empty set means done.
--   state     todo    not sent to DataForSEO yet (or to be sent again)
--             posted  sent; task_id is the DataForSEO task
--             failed  given up; `error` is written into the scan on the next pass
--   attempts  times posted          tries  failed calls since the last change
--   cost      USD billed so far for this point (every post is billed)
CREATE TABLE IF NOT EXISTS scan_tasks (
  scan_id    TEXT NOT NULL,
  i          INTEGER NOT NULL,
  lat        REAL NOT NULL,
  lng        REAL NOT NULL,
  state      TEXT NOT NULL DEFAULT 'todo',
  task_id    TEXT,
  attempts   INTEGER NOT NULL DEFAULT 0,
  tries      INTEGER NOT NULL DEFAULT 0,
  cost       REAL NOT NULL DEFAULT 0,
  error      TEXT,
  posted_at  INTEGER,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (scan_id, i)
);

CREATE INDEX IF NOT EXISTS scan_tasks_state ON scan_tasks (state, created_at);

-- One row: lets only one cron tick work at a time. `until` is when the lease runs out.
CREATE TABLE IF NOT EXISTS scheduler_lock (
  id    INTEGER PRIMARY KEY CHECK (id = 1),
  until INTEGER NOT NULL
);

INSERT OR IGNORE INTO scheduler_lock (id, until) VALUES (1, 0);
