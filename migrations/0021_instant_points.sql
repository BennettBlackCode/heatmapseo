-- Only included Instant scans get a point map. Each grid index is available
-- (0) or reserved until a Unix timestamp in ms. Browser saves never write it.
ALTER TABLE scans ADD COLUMN instant_points TEXT;
