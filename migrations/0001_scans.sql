-- Geo-grid scans. One row per scan (one keyword on one grid).
--   data     the whole Scan as JSON (places, per-point rankings)
--   summary  a compact copy for lists: the business's own rank per point, no competitors
--   share_token  set while a public read-only link is on; NULL otherwise
CREATE TABLE IF NOT EXISTS scans (
  id           TEXT PRIMARY KEY,
  run_id       TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  business_key TEXT NOT NULL,
  keyword      TEXT NOT NULL,
  status       TEXT NOT NULL,
  summary      TEXT NOT NULL,
  data         TEXT NOT NULL,
  share_token  TEXT UNIQUE
);

CREATE INDEX IF NOT EXISTS scans_created_at ON scans (created_at DESC);
CREATE INDEX IF NOT EXISTS scans_business ON scans (business_key, keyword, created_at);
