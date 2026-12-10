-- GBP audits. One row per run; re-running a business adds a row, which is its history.
--   data         the whole Audit as JSON (the business's profile and each competitor's)
--   summary      a compact copy for lists: score, competitor average, number of fixes
--   share_token  set while a public read-only link is on; NULL otherwise
CREATE TABLE IF NOT EXISTS gbp_audits (
  id           TEXT PRIMARY KEY,
  created_at   TEXT NOT NULL,
  business_key TEXT NOT NULL,
  score        INTEGER NOT NULL,
  cost         REAL NOT NULL DEFAULT 0,
  summary      TEXT NOT NULL,
  data         TEXT NOT NULL,
  share_token  TEXT UNIQUE
);

CREATE INDEX IF NOT EXISTS gbp_audits_created_at ON gbp_audits (created_at DESC);
CREATE INDEX IF NOT EXISTS gbp_audits_business ON gbp_audits (business_key, created_at);
