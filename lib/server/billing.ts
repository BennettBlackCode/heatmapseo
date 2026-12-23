/**
 * Billing with Stripe: checkout for Pro ($29/mo), the customer portal for
 * changing card or cancelling, and the webhook that keeps a workspace's `plan`
 * in step with its subscription. Any paying subscription is Pro: the old
 * Starter, Agency and $39 Pro prices included.
 *
 *   STRIPE_SECRET_KEY           secret; a restricted key is enough
 *   STRIPE_WEBHOOK_SECRET       secret; signs events sent to /api/billing/webhook
 *   STRIPE_PRICE_PRO            the Pro price (a var, not a secret)
 *   STRIPE_PRICE_PORTAL_DOMAIN  the White-label portal add-on, $20/mo (a var): a second item
 *                               on the Pro subscription; organization.portal_domain_addon follows it
 *
 * Talks to Stripe's REST API with fetch, so no SDK goes into the Worker.
 * A workspace on Lifetime (granted by hand) is never changed by billing.
 *
 * No Next.js imports: tests load this.
 */
import type { D1 } from "./db";
import { PRO_MONTHLY_USD, toPlan, type Plan } from "./entitlements";

const API = "https://api.stripe.com/v1";

export interface BillingEnv {
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PRICE_PRO?: string;
  STRIPE_PRICE_PORTAL_DOMAIN?: string;
}

export const billingReady = (env: BillingEnv) => !!(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_PRO);

/** Stripe's form encoding: nested objects and arrays as a[b][0]=c. */
export function encodeForm(value: Record<string, unknown>): string {
  const out = new URLSearchParams();
  const walk = (v: unknown, key: string) => {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${key}[${i}]`));
    else if (typeof v === "object") for (const [k, x] of Object.entries(v as Record<string, unknown>)) walk(x, key ? `${key}[${k}]` : k);
    else out.append(key, String(v));
  };
  walk(value, "");
  return out.toString();
}

async function stripe<T>(env: BillingEnv, path: string, body?: Record<string, unknown>, method?: "DELETE"): Promise<T> {
  if (!env.STRIPE_SECRET_KEY) throw new Error("Billing isn't set up yet.");
  const res = await fetch(`${API}${path}`, {
    method: method ?? (body ? "POST" : "GET"),
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: body ? encodeForm(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(data.error?.message ?? `Stripe answered ${res.status}`);
  return data;
}

export interface OrgBilling {
  plan: Plan;
  customerId: string | null;
  subscriptionId: string | null;
  status: string | null;
  periodEnd: string | null;
}

export async function orgBilling(db: D1, orgId: string): Promise<OrgBilling | null> {
  const row = await db
    .prepare("SELECT plan, stripe_customer_id, stripe_subscription_id, billing_status, billing_period_end FROM organization WHERE id = ?1")
    .bind(orgId)
    .first<{ plan: string; stripe_customer_id: string | null; stripe_subscription_id: string | null; billing_status: string | null; billing_period_end: string | null }>();
  return row ? { plan: toPlan(row.plan), customerId: row.stripe_customer_id, subscriptionId: row.stripe_subscription_id, status: row.billing_status, periodEnd: row.billing_period_end } : null;
}

/** A subscription in one of these still pays for its plan. past_due keeps access while Stripe retries the card. */
export const PAYING = new Set(["active", "trialing", "past_due"]);

/** Keep the same Stripe product when the configured catalog price predates the advertised monthly rate. */
async function proItem(env: BillingEnv) {
  if (!env.STRIPE_PRICE_PRO) throw new Error("Billing isn't set up yet.");
  const price = await stripe<{ product: string; active: boolean; currency: string; unit_amount: number; recurring?: { interval: string; interval_count: number } }>(
    env, `/prices/${encodeURIComponent(env.STRIPE_PRICE_PRO)}`,
  );
  if (!price.active || !price.product || price.currency !== "usd" || price.recurring?.interval !== "month" || price.recurring.interval_count !== 1) {
    throw new Error("Pro needs an active monthly USD price in Stripe.");
  }
  const amount = PRO_MONTHLY_USD * 100;
  if (price.unit_amount === amount) return { price: env.STRIPE_PRICE_PRO, quantity: 1 };
  return { price_data: { product: price.product, currency: "usd", unit_amount: amount, recurring: { interval: "month" } }, quantity: 1 };
}

/** Checkout for Pro. Returns the URL to send the browser to. */
export async function createCheckout(env: BillingEnv, o: { orgId: string; email: string; customerId: string | null; origin: string }): Promise<string> {
  const session = await stripe<{ url: string }>(env, "/checkout/sessions", {
    mode: "subscription",
    line_items: [await proItem(env)],
    client_reference_id: o.orgId,
    ...(o.customerId ? { customer: o.customerId } : { customer_email: o.email }),
    subscription_data: { metadata: { org_id: o.orgId } },
    metadata: { org_id: o.orgId },
    allow_promotion_codes: true,
    success_url: `${o.origin}/settings?upgraded=1`,
    cancel_url: `${o.origin}/upgrade`,
  });
  return session.url;
}

/** The customer portal: change card, see invoices, cancel. */
export async function createPortal(env: BillingEnv, customerId: string, returnUrl: string): Promise<string> {
  const session = await stripe<{ url: string }>(env, "/billing_portal/sessions", { customer: customerId, return_url: returnUrl });
  return session.url;
}

export interface Invoice {
  id: string;
  number: string | null;
  /** ISO date the invoice was made. */
  date: string;
  /** In dollars. */
  amountUsd: number;
  currency: string;
  status: string | null;
  /** Stripe's page for the invoice (view, pay, download). */
  url: string | null;
  pdf: string | null;
}

/** The customer's most recent invoices, newest first. Drafts are left out. */
export async function listInvoices(env: BillingEnv, customerId: string, limit = 24): Promise<Invoice[]> {
  const res = await stripe<{ data: { id: string; number: string | null; created: number; total: number; currency: string; status: string | null; hosted_invoice_url?: string | null; invoice_pdf?: string | null }[] }>(
    env,
    `/invoices?customer=${encodeURIComponent(customerId)}&limit=${limit}`,
  );
  return res.data
    .filter((i) => i.status !== "draft")
    .map((i) => ({ id: i.id, number: i.number, date: new Date(i.created * 1000).toISOString(), amountUsd: i.total / 100, currency: i.currency, status: i.status, url: i.hosted_invoice_url ?? null, pdf: i.invoice_pdf ?? null }));
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Checks a Stripe-Signature header against the raw body. `now` in seconds, for tests. */
export async function verifySignature(payload: string, header: string | null, secret: string, now = Math.floor(Date.now() / 1000), tolerance = 300): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
  if (!Number.isFinite(t) || !sigs.length || Math.abs(now - t) > tolerance) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${payload}`)));
  return sigs.some((s) => safeEqual(s, expected));
}

export interface StripeSubscription {
  id: string;
  customer: string;
  status: string;
  metadata?: Record<string, string>;
  current_period_end?: number;
  items?: { data?: { id?: string; current_period_end?: number; price?: { id?: string } }[] };
}

/** Where a subscription's paid period ends: on the subscription in older API versions, on its item in newer ones. */
const periodEnd = (s: StripeSubscription) => {
  const end = s.current_period_end ?? s.items?.data?.[0]?.current_period_end;
  return end ? new Date(end * 1000).toISOString() : null;
};

/** Brings a workspace's plan in line with its subscription: Pro while it pays, Free once it stops. Lifetime is left alone. Returns the workspace changed, or null. */
export async function applySubscription(env: BillingEnv, db: D1, sub: StripeSubscription, orgIdHint?: string | null): Promise<string | null> {
  const byCustomer = await db.prepare("SELECT id FROM organization WHERE stripe_customer_id = ?1").bind(sub.customer).first<{ id: string }>();
  const orgId = byCustomer?.id ?? sub.metadata?.org_id ?? orgIdHint ?? null;
  if (!orgId) return null;
  const paying = PAYING.has(sub.status);
  const res = await db
    .prepare(
      `UPDATE organization SET stripe_customer_id = ?2, stripe_subscription_id = ?3, billing_status = ?4, billing_period_end = ?5,
         plan = CASE WHEN plan = 'lifetime' THEN plan WHEN ?6 = 1 THEN 'pro' ELSE 'free' END
       WHERE id = ?1 AND (stripe_subscription_id IS NULL OR stripe_subscription_id = ?3 OR ?6 = 1)`,
    )
    .bind(orgId, sub.customer, sub.id, sub.status, periodEnd(sub), paying ? 1 : 0)
    .run();
  if (!res.meta?.changes) return null;
  // The add-on rides on the same subscription: on while it is an item of a paying one.
  const addon = paying && !!addonItem(env, sub);
  await db
    .prepare("UPDATE organization SET portal_domain_addon = ?2 WHERE id = ?1")
    .bind(orgId, addon ? 1 : 0)
    .run()
    .catch(() => {}); // Migration 0019 not applied yet.
  return orgId;
}

/** The subscription's White-label portal item, if it has one. */
export const addonItem = (env: BillingEnv, sub: StripeSubscription) => (env.STRIPE_PRICE_PORTAL_DOMAIN ? sub.items?.data?.find((i) => i.price?.id === env.STRIPE_PRICE_PORTAL_DOMAIN) : undefined);

export class AddonError extends Error {}

/**
 * Turns the White-label portal add-on on or off for a workspace paying for Pro: adds the price
 * to its subscription (billed now, for what is left of the month) or takes it off (credited on
 * the next bill). Returns whether it is on afterwards.
 */
export async function setDomainAddon(env: BillingEnv, db: D1, orgId: string, on: boolean): Promise<boolean> {
  if (!env.STRIPE_PRICE_PORTAL_DOMAIN) throw new AddonError("The add-on isn't on sale yet.");
  const billing = await orgBilling(db, orgId);
  if (!billing) throw new AddonError("Workspace not found.");
  if (!(billing.subscriptionId && billing.status && PAYING.has(billing.status)))
    throw new AddonError(billing.plan === "lifetime" ? "Lifetime workspaces get the add-on from support. Write to us and we'll turn it on." : "The add-on goes with Pro. Get Pro first.");
  let sub = await stripe<StripeSubscription>(env, `/subscriptions/${billing.subscriptionId}`);
  const item = addonItem(env, sub);
  if (on && !item) {
    await stripe(env, "/subscription_items", { subscription: sub.id, price: env.STRIPE_PRICE_PORTAL_DOMAIN, quantity: 1, proration_behavior: "always_invoice" });
    sub = await stripe<StripeSubscription>(env, `/subscriptions/${sub.id}`);
  } else if (!on && item?.id) {
    await stripe(env, `/subscription_items/${item.id}?proration_behavior=create_prorations`, undefined, "DELETE");
    sub = await stripe<StripeSubscription>(env, `/subscriptions/${sub.id}`);
  }
  await applySubscription(env, db, sub, orgId);
  return PAYING.has(sub.status) && !!addonItem(env, sub);
}

/** One webhook event. Unknown types are ignored (and still answered 200). */
export async function handleEvent(env: BillingEnv, db: D1, event: { type: string; data: { object: Record<string, unknown> } }): Promise<string | null> {
  const obj = event.data.object;
  if (event.type === "checkout.session.completed") {
    const subId = typeof obj.subscription === "string" ? obj.subscription : null;
    if (!subId) return null;
    const sub = await stripe<StripeSubscription>(env, `/subscriptions/${subId}`);
    return applySubscription(env, db, sub, typeof obj.client_reference_id === "string" ? obj.client_reference_id : null);
  }
  if (event.type.startsWith("customer.subscription.")) return applySubscription(env, db, obj as unknown as StripeSubscription);
  return null;
}
