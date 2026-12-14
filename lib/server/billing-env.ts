import { envOnly } from "@/tools/geogrid/providers";
import { billingReady, type BillingEnv } from "./billing";

/** Stripe settings from the environment (process.env first, then the Worker's). */
export const billingEnv = (): BillingEnv => ({
  STRIPE_SECRET_KEY: envOnly("STRIPE_SECRET_KEY"),
  STRIPE_WEBHOOK_SECRET: envOnly("STRIPE_WEBHOOK_SECRET"),
  STRIPE_PRICE_PRO: envOnly("STRIPE_PRICE_PRO"),
  STRIPE_PRICE_PORTAL_DOMAIN: envOnly("STRIPE_PRICE_PORTAL_DOMAIN"),
});

/** Stripe is set up on this install, so checkout works. */
export const billingOn = () => billingReady(billingEnv());

/**
 * The hosted app: its wrangler.jsonc sets HEATMAPSEO_HOSTED to "true". A self-host never does (the self-host
 * script leaves it out), so this is how the two are told apart without trusting Stripe's settings alone.
 */
export const hostedApp = () => envOnly("HEATMAPSEO_HOSTED") === "true";

let warned = false;

/**
 * Whether plans apply. They do on the hosted app, always, and on any install where Stripe is set up. Without
 * either it's a self-host, with no plans (loadOrg reads every workspace as selfhost). This fails closed: if the
 * hosted app ever loses its Stripe settings, workspaces keep their stored plans and the error is logged.
 */
export function plansOn(): boolean {
  if (billingOn()) return true;
  if (!hostedApp()) return false;
  if (!warned) {
    warned = true;
    console.error("[billing] HEATMAPSEO_HOSTED is set but STRIPE_SECRET_KEY or STRIPE_PRICE_PRO is missing. Plans still apply and checkout is off. Set the Stripe settings.");
  }
  return true;
}
