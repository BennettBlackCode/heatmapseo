-- Settings, agent API keys and the spend ledger.

-- Deployment settings changed from the Settings page. One row each.
--   secret = 1  `value` is AES-GCM ciphertext ("v1.<iv>.<data>", base64url), sealed with a key
--               derived from the HEATMAPSEO_SECRET secret. Never sent to the browser.
--   secret = 0  `value` is plain text (the monthly spend cap, the demo-data switch)
-- Keys in use: dataforseo_login, dataforseo_password, google_places_key, spend_cap_usd, demo
CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  secret     INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- API keys for the MCP endpoint (/mcp). Only the SHA-256 of a key is kept, so a
-- key can be shown once, when it is made. `prefix` is its first characters, for the list.
CREATE TABLE IF NOT EXISTS api_keys (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  prefix       TEXT NOT NULL,
  hash         TEXT NOT NULL UNIQUE,
  created_at   TEXT NOT NULL,
  last_used_at TEXT
);

-- What providers billed, one row per run (a scan, an audit, ...). Every paid call
-- adds to its run's row through lib/server/spend.ts, wherever the run was started:
-- the browser, a schedule or an agent. Deleting a scan leaves its row: the money was spent.
--   tool  the registry id ("geogrid", "gbp-audit"), or "lookup" for business searches
--   ref   the scan or audit id; "YYYY-MM" for lookups, which share a row per month
--   at    UTC epoch seconds of the run's first charge: the month it counts toward
CREATE TABLE IF NOT EXISTS spend (
  tool TEXT NOT NULL,
  ref  TEXT NOT NULL,
  at   INTEGER NOT NULL,
  usd  REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (tool, ref)
);

CREATE INDEX IF NOT EXISTS spend_at ON spend (at);

-- Runs made before the ledger existed, so this month's total starts out right.
INSERT OR IGNORE INTO spend (tool, ref, at, usd)
  SELECT 'geogrid', id, CAST(strftime('%s', created_at) AS INTEGER), json_extract(summary, '$.cost')
  FROM scans
  WHERE json_extract(summary, '$.provider') = 'dataforseo' AND json_extract(summary, '$.cost') > 0;

INSERT OR IGNORE INTO spend (tool, ref, at, usd)
  SELECT 'gbp-audit', id, CAST(strftime('%s', created_at) AS INTEGER), cost
  FROM gbp_audits
  WHERE cost > 0;
