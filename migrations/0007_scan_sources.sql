-- Grid scans can read Google's Local Pack (DataForSEO Local Finder) as well as
-- Google Maps, on desktop or mobile. A scan keeps its own source and device in its
-- JSON (scans.data; missing = maps on desktop). A repeat keeps them here so every
-- run reads the same results.
--   sources  JSON array of "maps" / "pack": each run makes one scan per source
--   device   "desktop" or "mobile"
ALTER TABLE schedules ADD COLUMN sources TEXT NOT NULL DEFAULT '["maps"]';
ALTER TABLE schedules ADD COLUMN device TEXT NOT NULL DEFAULT 'desktop';
