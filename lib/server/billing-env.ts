import { envOnly } from "@/tools/geogrid/providers";
import { billingReady, type BillingEnv } from "./billing";

/** Stripe settings from the environment (process.env first, then the Worker's). */
export const billingEnv = (): BillingEnv => ({
  STRIPE_SECRET_KEY: envOnly("STRIPE_SECRET_KEY"),
  STRIPE_WEBHOOK_SECRET: envOnly("STRIPE_WEBHOOK_SECRET"),
  STRIPE_PRICE_PRO: envOnly("STRIPE_PRICE_PRO"),
  STRIPE_PRICE_PORTAL_DOMAIN: envOnly("STRIPE_PRICE_PORTAL_DOMAIN"),
});

/** Stripe is set up on this install (the hosted app). Without it (a self-host) there are no plans: see loadOrg. */
export const billingOn = () => billingReady(billingEnv());
