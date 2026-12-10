-- Prospect reports: one-off sales reports for businesses that aren't clients yet.
-- A report holds no results of its own. It points at the scans (one per keyword) and
-- the optional GBP audit that were run for it through the ordinary routes, so their
-- cost is already in the spend ledger.
--   data         the Prospect as JSON (business, keywords, scan ids, audit id)
--   share_token  set while a public read-only link is on; NULL otherwise
--
-- Agency branding (name, logo, colour, footer) needs no table: it is one plain row,
-- key 'branding', in `settings` (migration 0005).
CREATE TABLE IF NOT EXISTS prospects (
  id           TEXT PRIMARY KEY,
  created_at   TEXT NOT NULL,
  business_key TEXT NOT NULL,
  data         TEXT NOT NULL,
  share_token  TEXT UNIQUE
);

CREATE INDEX IF NOT EXISTS prospects_created_at ON prospects (created_at DESC);
