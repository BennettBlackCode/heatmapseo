-- Starter and Agency plans (lib/server/entitlements.ts).
--
-- 1. Included scans are counted per calendar month (UTC), in 9×9 scans:
--      units_month  the month the count is for, "2026-12"
--      units_used   included scans taken that month; a new month starts it again at 0
--    `scans_used` stays Free's lifetime count.
--
-- 2. "pro", the old $29 unlimited plan, becomes "agency": same tools, seats and
--    own-key unlimited, so nobody who paid for it loses anything.
ALTER TABLE organization ADD COLUMN units_month text;
ALTER TABLE organization ADD COLUMN units_used integer not null default 0;
UPDATE organization SET plan = 'agency' WHERE plan = 'pro';
