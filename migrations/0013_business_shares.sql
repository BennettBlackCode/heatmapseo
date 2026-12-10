-- Share links for every keyword of one business (lib/server/share.ts).
--   org_id        the workspace
--   business_key  the business, as scans.business_key
--   share_token   the public link's token; the row exists only while the link is on
-- The link opens the newest scan of each of the business's keywords at view time,
-- so new scans show up on it without a new link.
CREATE TABLE IF NOT EXISTS business_shares (
  org_id       TEXT NOT NULL,
  business_key TEXT NOT NULL,
  share_token  TEXT NOT NULL UNIQUE,
  created_at   TEXT NOT NULL,
  PRIMARY KEY (org_id, business_key)
);
