/**
 * Import this first in a test file about the hosted app's plans and billing. It sets Stripe's two
 * settings (placeholder values), which turns billing on. Without them an install is a self-host,
 * where there are no plans and every workspace has everything (tests/selfhost-plans.test.ts).
 */
process.env.STRIPE_SECRET_KEY = "sk_test_placeholder";
process.env.STRIPE_PRICE_PRO = "price_placeholder";
