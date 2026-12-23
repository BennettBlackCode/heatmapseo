import "./hosted.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { applySubscription, createCheckout, encodeForm, verifySignature } from "../lib/server/billing";
import { loadOrg } from "../lib/server/tenant";
import { memoryDb } from "./d1.mjs";

const SECRET = "whsec_test";

async function sign(payload: string, t: number, secret = SECRET) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${payload}`));
  return `t=${t},v1=${[...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

test("Stripe signatures: right secret and fresh only", async () => {
  const body = '{"type":"x"}';
  const now = 1_800_000_000;
  assert.equal(await verifySignature(body, await sign(body, now), SECRET, now), true);
  assert.equal(await verifySignature(body, await sign(body, now, "whsec_other"), SECRET, now), false, "wrong secret");
  assert.equal(await verifySignature(body + " ", await sign(body, now), SECRET, now), false, "changed body");
  assert.equal(await verifySignature(body, await sign(body, now - 301), SECRET, now), false, "too old");
  assert.equal(await verifySignature(body, null, SECRET, now), false);
  assert.equal(await verifySignature(body, await sign(body, now), "", now), false, "no secret set");
});

test("form encoding nests like Stripe expects", () => {
  const s = decodeURIComponent(encodeForm({ mode: "subscription", line_items: [{ price: "p_1", quantity: 1 }], subscription_data: { metadata: { org_id: "o1" } }, skip: undefined }));
  assert.equal(s, "mode=subscription&line_items[0][price]=p_1&line_items[0][quantity]=1&subscription_data[metadata][org_id]=o1");
});

const ENV = { STRIPE_PRICE_PRO: "price_pro" };

test("a subscription moves the plan: paying is Pro, whatever the price; ended is Free; Lifetime is left alone", async () => {
  const db = memoryDb();
  const at = new Date().toISOString();
  for (const [id, plan] of [["o1", "free"], ["o2", "lifetime"]]) {
    await db.prepare(`INSERT INTO organization (id, name, slug, "createdAt", plan, scans_used) VALUES (?1, ?1, ?1, ?2, ?3, 0)`).bind(id, at, plan).run();
  }
  const sub = (status: string, id = "sub_1", customer = "cus_1", price = "price_agency") => ({ id, customer, status, metadata: { org_id: "o1" }, items: { data: [{ current_period_end: 1_800_000_000, price: { id: price } }] } });

  assert.equal(await applySubscription(ENV, db, sub("active")), "o1");
  assert.equal((await loadOrg(db, "o1"))?.plan, "pro", "an old Agency price is Pro");
  await applySubscription(ENV, db, sub("active", "sub_1", "cus_1", "price_pro"));
  assert.equal((await loadOrg(db, "o1"))?.plan, "pro");
  await applySubscription(ENV, db, sub("past_due", "sub_1", "cus_1", "price_pro"));
  assert.equal((await loadOrg(db, "o1"))?.plan, "pro", "keeps access while the card is retried");
  await applySubscription(ENV, db, sub("canceled"));
  assert.equal((await loadOrg(db, "o1"))?.plan, "free");

  // Found by customer even without metadata; an old subscription's late event can't undo a newer one.
  await applySubscription(ENV, db, { ...sub("active", "sub_2"), metadata: {} });
  assert.equal((await loadOrg(db, "o1"))?.plan, "pro");
  await applySubscription(ENV, db, sub("canceled", "sub_1"));
  assert.equal((await loadOrg(db, "o1"))?.plan, "pro", "sub_1 ending doesn't touch sub_2");

  // Cancelling in the portal ends at the period's end: the subscription stays active (Pro) until Stripe deletes it.
  await applySubscription(ENV, db, { ...sub("active", "sub_2"), cancel_at_period_end: true } as never);
  assert.equal((await loadOrg(db, "o1"))?.plan, "pro", "cancelled, still paid up");
  for (const end of ["unpaid", "incomplete_expired", "canceled"]) {
    await applySubscription(ENV, db, { ...sub("active", "sub_2"), metadata: {} });
    await applySubscription(ENV, db, { ...sub(end, "sub_2"), metadata: {} });
    assert.equal((await loadOrg(db, "o1"))?.plan, "free", end);
  }
  // A first checkout that is still collecting the card doesn't unlock Pro yet.
  await applySubscription(ENV, db, { ...sub("incomplete", "sub_3"), metadata: {} });
  assert.equal((await loadOrg(db, "o1"))?.plan, "free", "incomplete");
  await applySubscription(ENV, db, { ...sub("active", "sub_3"), metadata: {} });
  assert.equal((await loadOrg(db, "o1"))?.plan, "pro", "card went through");

  await applySubscription(ENV, db, { ...sub("canceled", "sub_9", "cus_9"), metadata: { org_id: "o2" } });
  assert.equal((await loadOrg(db, "o2"))?.plan, "lifetime");
  assert.equal(await applySubscription(ENV, db, { ...sub("active", "sub_x", "cus_x"), metadata: {} }), null, "unknown customer");
});

test("checkout always charges the advertised $29 monthly on the existing Pro product", async (t) => {
  const items: URLSearchParams[] = [];
  let amount = 3900;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/prices/price_pro")) return Response.json({ active: true, product: "prod_pro", currency: "usd", unit_amount: amount, recurring: { interval: "month", interval_count: 1 } });
    assert.ok(url.endsWith("/checkout/sessions"));
    items.push(new URLSearchParams(String(init.body)));
    return Response.json({ url: "https://checkout.example.com" });
  });
  const open = () => createCheckout({ ...ENV, STRIPE_SECRET_KEY: "placeholder" }, { orgId: "o1", email: "owner@example.com", customerId: null, origin: "https://example.com" });
  await open();
  const line = "line_items[0]";
  assert.equal(items[0].get("mode"), "subscription");
  assert.equal(items[0].has(line + "[price]"), false);
  assert.equal(items[0].get(line + "[price_data][product]"), "prod_pro");
  assert.equal(items[0].get(line + "[price_data][unit_amount]"), "2900");
  assert.equal(items[0].get(line + "[price_data][currency]"), "usd");
  assert.equal(items[0].get(line + "[price_data][recurring][interval]"), "month");
  amount = 2900;
  await open();
  assert.equal(items[1].get(line + "[price]"), "price_pro");
  assert.equal(items[1].has(line + "[price_data][unit_amount]"), false);
});
