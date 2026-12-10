-- AI visibility. One row per check (a set of prompts asked on a set of engines),
-- and one row per answer (one prompt on one engine).
--
-- ai_runs
--   data         the run as JSON: business, prompts, engines, progress, cost and
--                the headline metrics. Small (~2 KB), so lists read it directly.
--   share_token  reserved for public read-only links; NULL for now.
--
-- ai_answers
--   idx          position in the run: prompt index * engine count + engine index
--   status       pending → running → done | failed       (asked live)
--                pending → running → queued → done | failed  (posted to the queue)
--   claim        set by the request that took the answer, so two tabs (or a tab
--                and a cron) never pay for the same answer twice
--   claimed_at   when it was taken; a claim that never finishes is failed, not retried
--   task_id      the provider's task, while the answer sits in its queue
--   cost         USD the provider charged for it
--   data         the answer as JSON: markdown, sources, entities, model
CREATE TABLE IF NOT EXISTS ai_runs (
  id           TEXT PRIMARY KEY,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  business_key TEXT NOT NULL,
  status       TEXT NOT NULL,
  data         TEXT NOT NULL,
  share_token  TEXT UNIQUE
);

CREATE INDEX IF NOT EXISTS ai_runs_created_at ON ai_runs (created_at DESC);
CREATE INDEX IF NOT EXISTS ai_runs_business ON ai_runs (business_key, created_at);
CREATE INDEX IF NOT EXISTS ai_runs_status ON ai_runs (status);

CREATE TABLE IF NOT EXISTS ai_answers (
  run_id     TEXT NOT NULL REFERENCES ai_runs (id) ON DELETE CASCADE,
  idx        INTEGER NOT NULL,
  status     TEXT NOT NULL,
  claim      TEXT,
  claimed_at TEXT,
  task_id    TEXT,
  cost       REAL,
  error      TEXT,
  data       TEXT,
  PRIMARY KEY (run_id, idx)
);

CREATE INDEX IF NOT EXISTS ai_answers_status ON ai_answers (run_id, status);
