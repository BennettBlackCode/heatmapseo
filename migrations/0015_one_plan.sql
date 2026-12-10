-- One paid plan, Pro at $39/mo (lib/server/entitlements.ts). Starter and
-- Agency become Pro: every tool, so nobody who paid for either loses anything.
UPDATE organization SET plan = 'pro' WHERE plan IN ('starter', 'agency');
