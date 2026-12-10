-- Clients: the businesses an agency works for. One row per business.
--   id        the Google business id every scan, audit and AI check already stores on
--             `business.id` (business_key in scans, gbp_audits, ai_runs, schedules), so
--             a client's history is a plain lookup by key, with nothing to link up
--   business  the Business as JSON (name, address, rating, reviews, category, lat/lng,
--             placeId, cid): what the pickers and the "New scan" buttons pre-fill
--   name      copied out of `business` for sorting
--   label     a short tag, e.g. "Retainer"; NULL when none
--   note      free text; NULL when none
CREATE TABLE IF NOT EXISTS clients (
  id         TEXT PRIMARY KEY,
  business   TEXT NOT NULL,
  name       TEXT NOT NULL,
  label      TEXT,
  note       TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS clients_name ON clients (name COLLATE NOCASE);
