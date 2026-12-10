-- Billing: a workspace's Stripe subscription, next to its plan (lib/server/billing.ts).
--   stripe_customer_id      the Stripe customer that pays for this workspace
--   stripe_subscription_id  its Pro subscription, when it has one
--   billing_status          the subscription's Stripe status (active, past_due, canceled, …)
--   billing_period_end      when the paid period ends (ISO time)
-- `plan` stays the one thing entitlements read; the webhook keeps it in step.
ALTER TABLE organization ADD COLUMN stripe_customer_id text;
ALTER TABLE organization ADD COLUMN stripe_subscription_id text;
ALTER TABLE organization ADD COLUMN billing_status text;
ALTER TABLE organization ADD COLUMN billing_period_end text;
CREATE UNIQUE INDEX IF NOT EXISTS organization_stripe_customer ON organization (stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;
