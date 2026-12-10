-- Reviews (review velocity against competitors). One row per run; re-running a
-- business adds a row, which is its history.
--   phase        new → posting → posted. Taking a run from 'new' to 'posting' is
--                the claim that lets exactly one request send (and pay for) its
--                reviews tasks; collecting them afterwards is free and repeatable.
--   summary      a compact copy for lists: velocity, fastest competitor, place
--   data         the whole run as JSON: business, competitors, task ids, costs and
--                the reviews read (dates, stars and replies; text only for the
--                business's own newest)
--   share_token  set while a public read-only link is on; NULL otherwise
CREATE TABLE IF NOT EXISTS review_runs (
  id           TEXT PRIMARY KEY,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  business_key TEXT NOT NULL,
  status       TEXT NOT NULL,
  phase        TEXT NOT NULL DEFAULT 'new',
  summary      TEXT NOT NULL,
  data         TEXT NOT NULL,
  share_token  TEXT UNIQUE
);

CREATE INDEX IF NOT EXISTS review_runs_created_at ON review_runs (created_at DESC);
CREATE INDEX IF NOT EXISTS review_runs_business ON review_runs (business_key, created_at);
CREATE INDEX IF NOT EXISTS review_runs_status ON review_runs (status);
