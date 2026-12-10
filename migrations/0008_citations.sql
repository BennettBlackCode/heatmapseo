-- Citation checks. One row per check; re-checking a business adds a row, which is its history.
--   status       running → done | failed
--   summary      a compact copy for lists: score, live / checked, to fix, not listed
--   data         the whole check as JSON: the business's NAP, each directory's listing
--                and NAP+W verdict, other sites found, the queued searches, cost
--   lease        set by the request working on a running check, so two tabs (or a tab
--                and an agent) never pay for the same step; lease_at says when, and a
--                lease older than two minutes is taken over
--   share_token  set while a public read-only link is on; NULL otherwise
CREATE TABLE IF NOT EXISTS citation_runs (
  id           TEXT PRIMARY KEY,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  business_key TEXT NOT NULL,
  status       TEXT NOT NULL,
  summary      TEXT NOT NULL,
  data         TEXT NOT NULL,
  lease        TEXT,
  lease_at     TEXT,
  share_token  TEXT UNIQUE
);

CREATE INDEX IF NOT EXISTS citation_runs_created_at ON citation_runs (created_at DESC);
CREATE INDEX IF NOT EXISTS citation_runs_business ON citation_runs (business_key, created_at);
CREATE INDEX IF NOT EXISTS citation_runs_status ON citation_runs (status);
