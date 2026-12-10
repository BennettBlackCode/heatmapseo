-- Client portal settings: what a client's portal link shows (lib/server/portal.ts).
-- The link itself stays in business_shares (0013): one token per business, and
-- "Make a new link" swaps it. This table only holds the switches, so turning a
-- link off and on, or making a new one, never loses them.
--
--   org_id, business_key  the workspace and the client's business (scans.business_key)
--   enabled          0 = the portal is off: its link shows "This report is off" and keeps its token
--   show_*           1 = the section is on the portal: heatmaps, rank trend, GBP audit,
--                    reviews, citations, AI visibility, top competitors
--   hidden_keywords  JSON array of keywords left off the portal (and out of its numbers)
--   past_scans       1 = the client can step back through older scans
--   pdf              1 = a Download PDF button
--
-- No row means the defaults: everything on, which is how a business link worked before.
CREATE TABLE IF NOT EXISTS client_portals (
  org_id          TEXT NOT NULL,
  business_key    TEXT NOT NULL,
  enabled         INTEGER NOT NULL DEFAULT 1,
  show_heatmaps   INTEGER NOT NULL DEFAULT 1,
  show_trend      INTEGER NOT NULL DEFAULT 1,
  show_audit      INTEGER NOT NULL DEFAULT 1,
  show_reviews    INTEGER NOT NULL DEFAULT 1,
  show_citations  INTEGER NOT NULL DEFAULT 1,
  show_ai         INTEGER NOT NULL DEFAULT 1,
  show_rivals     INTEGER NOT NULL DEFAULT 1,
  past_scans      INTEGER NOT NULL DEFAULT 1,
  pdf             INTEGER NOT NULL DEFAULT 1,
  hidden_keywords TEXT NOT NULL DEFAULT '[]',
  updated_at      TEXT NOT NULL,
  PRIMARY KEY (org_id, business_key)
);
