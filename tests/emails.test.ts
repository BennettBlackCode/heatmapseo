import assert from "node:assert/strict";
import { test } from "node:test";
import { tip, weeklyUpdate, welcome, brandOf } from "../lib/server/email";
import { billingEmail, localTime, runEmails, sendOnce, unsubscribeSig, type LifecycleEnv } from "../lib/server/lifecycle";
import { memoryDb } from "./d1.mjs";

type Sent = { to: string[]; subject: string; html?: string; text?: string };

function fakeEnv(extra: Partial<LifecycleEnv> = {}) {
  const sent: Sent[] = [];
  const env: LifecycleEnv = { EMAIL: { send: async (m: Sent) => void sent.push(m) }, BETTER_AUTH_SECRET: "s".repeat(40), BETTER_AUTH_URL: "https://app.example.com", ...extra };
  return { env, sent };
}
const HOSTED = { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PRICE_PRO: "price_pro" };

async function addOwner(db: ReturnType<typeof memoryDb>, id: string, created: string, plan = "free", scansUsed = 0) {
  await db.prepare(`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES (?1, ?1, ?2, 1, ?3, ?3)`).bind(id, `${id}@x.com`, created).run();
  await db.prepare(`INSERT INTO organization (id, name, slug, "createdAt", plan, scans_used) VALUES (?1, ?2, ?1, ?3, ?4, ?5)`).bind(`o-${id}`, `${id} agency`, created, plan, scansUsed).run();
  await db.prepare(`INSERT INTO member (id, "organizationId", "userId", role, "createdAt") VALUES (?1, ?2, ?3, 'owner', ?4)`).bind(`m-${id}`, `o-${id}`, id, created).run();
}

test("install branding: name, colour and links come from the env", () => {
  const b = brandOf({ EMAIL_BRAND: "Northside Maps", EMAIL_ACCENT: "#1a73e8", BETTER_AUTH_URL: "https://maps.northside.agency/" });
  const e = welcome("a@x.com", "Sam Rivera", false, b);
  assert.equal(e.subject, "Welcome to Northside Maps");
  assert.match(e.html, /#1a73e8/);
  assert.match(e.html, /https:\/\/maps\.northside\.agency\/tools\/geogrid\/new/);
  assert.doesNotMatch(e.html, /HeatmapSEO|3 free scans/, "a self-host never mentions us or the Free plan");
  assert.match(e.text, /Hi Sam,/);
  assert.equal(brandOf({ EMAIL_ACCENT: "red" }).accent, "#18181b", "a bad colour falls back");
});

test("sendOnce: a key goes out once; a failed send gives its claim back", async () => {
  const db = memoryDb();
  const { env, sent } = fakeEnv();
  const { emailSender } = await import("../lib/server/email");
  const mail = emailSender(env);
  const e = welcome("a@x.com", "", true);
  assert.equal(await sendOnce(db, mail, "welcome:u1", "welcome", { user: "u1" }, e), true);
  assert.equal(await sendOnce(db, mail, "welcome:u1", "welcome", { user: "u1" }, e), false);
  assert.equal(sent.length, 1);
  const broken = emailSender({ EMAIL: { send: async () => Promise.reject(new Error("down")) } });
  await assert.rejects(sendOnce(db, broken, "welcome:u2", "welcome", { user: "u2" }, e));
  assert.equal(await db.prepare("SELECT 1 FROM email_sends WHERE key = 'welcome:u2'").first(), null, "claim returned");
});

test("localTime reads the weekday, hour and date in a timezone", () => {
  const t = localTime(Date.UTC(2026, 11, 7, 13, 30), "America/New_York");
  assert.deepEqual(t, { day: 1, hour: 8, date: "2026-12-07" });
  assert.equal(localTime(Date.UTC(2026, 11, 7, 13), "Not/AZone").hour, 8, "a bad zone falls back to New York");
});

test("welcome on every install; usage emails and tips only when hosted", async () => {
  const now = Date.UTC(2026, 11, 14, 15);
  const day = (n: number) => new Date(now - n * 86400000).toISOString();
  const db = memoryDb();
  await addOwner(db, "fresh", day(1));
  await addOwner(db, "old", "2026-11-01T00:00:00.000Z");
  await addOwner(db, "used", day(2), "free", 3);

  const self = fakeEnv();
  const a = await runEmails(db, self.env, now);
  assert.deepEqual(a.sent.sort(), ["welcome:fresh", "welcome:used"], "self-host: welcome only, and only for accounts from launch on");
  assert.doesNotMatch(self.sent[0].html!, /3 free scans/);

  const db2 = memoryDb();
  await addOwner(db2, "fresh", day(2));
  await addOwner(db2, "used", day(5), "free", 3);
  await db2.prepare("INSERT INTO scans (id, run_id, created_at, updated_at, business_key, keyword, status, summary, data, org_id) VALUES ('s1','s1',?1,?1,'b','k','complete','{}','{}','o-used')").bind(day(4)).run();
  const h = fakeEnv(HOSTED);
  const b = await runEmails(db2, h.env, now);
  assert.ok(b.sent.includes("freeout:o-used:used"), "free scans used up");
  assert.ok(b.sent.includes("tip:first-scan:fresh"), "day 2, no scan yet");
  assert.ok(b.sent.includes("tip:used-up:used"), "3 days after the last free scan");
  const again = await runEmails(db2, h.env, now + 3600000);
  assert.deepEqual(again.sent, [], "nothing twice, and at most one tip a day");

  const off = fakeEnv({ ...HOSTED, EMAIL_TIPS: "off" });
  const db3 = memoryDb();
  await addOwner(db3, "fresh", day(2));
  assert.ok(!(await runEmails(db3, off.env, now)).sent.some((k) => k.startsWith("tip:")), "EMAIL_TIPS=off");
});

test("Pro running low or out, but not with its own key", async () => {
  const now = Date.UTC(2026, 11, 20, 15);
  const db = memoryDb();
  await addOwner(db, "busy", "2026-11-01T00:00:00.000Z", "pro");
  await db.prepare("UPDATE organization SET units_month = '2026-12', units_used = 250 WHERE id = 'o-busy'").run();
  const { env, sent } = fakeEnv({ ...HOSTED, DATAFORSEO_LOGIN: "p", DATAFORSEO_PASSWORD: "p" });
  assert.deepEqual((await runEmails(db, env, now)).sent, ["low:o-busy:2026-12:busy"]);
  assert.match(sent[0].subject, /50 scans left this month/);
  await db.prepare("UPDATE organization SET units_used = 300 WHERE id = 'o-busy'").run();
  assert.deepEqual((await runEmails(db, env, now)).sent, ["out:o-busy:2026-12:busy"]);
  assert.deepEqual((await runEmails(db, env, now)).sent, [], "once a month");
});

test("tips carry a signed unsubscribe link", async () => {
  const sig = await unsubscribeSig("s".repeat(40), "u1", "tips");
  assert.notEqual(sig, await unsubscribeSig("s".repeat(40), "u2", "tips"));
  const e = tip("pro", "a@x.com", `https://app.example.com/api/email/unsubscribe?u=u1&k=tips&s=${sig}`);
  assert.match(e.html, /Stop these tips/);
  assert.match(e.text, /Stop these tips: https:\/\/app\.example\.com\/api\/email\/unsubscribe/);
});

test("the weekly update goes out on the person's day, in their morning, once", async () => {
  const db = memoryDb();
  await addOwner(db, "w", "2026-11-01T00:00:00.000Z", "pro");
  await db.prepare("INSERT INTO clients (org_id, id, business, name, created_at, updated_at) VALUES ('o-w', 'biz', '{}', 'Radiant Plumbing', '2026-11-01', '2026-11-01')").run();
  const summary = (id: string, at: string, ranks: number[]) => JSON.stringify({ id, runId: id, createdAt: at, business: { id: "biz", name: "Radiant", address: "", lat: 30, lng: -97 }, keyword: "plumber", grid: { shape: "square", size: 3, spacing: 1, unit: "mi", center: { lat: 30, lng: -97 }, disabled: [] }, depth: 20, zoom: 13, provider: "dataforseo", openAtScan: null, status: "complete", total: 9, cost: 0, schedule: "once", target: { id: "biz", name: "Radiant", lat: 30, lng: -97 }, targetIdx: 0, i: ranks.map((_, n) => n), r: ranks });
  for (const [id, at, r] of [["a", "2026-11-30T12:00:00.000Z", [9, 9, 9, 9, 9, 9, 9, 9, 9]], ["b", "2026-12-06T12:00:00.000Z", [3, 3, 3, 3, 3, 3, 3, 3, 3]]] as const) {
    await db.prepare("INSERT INTO scans (id, run_id, created_at, updated_at, business_key, keyword, status, summary, data, org_id) VALUES (?1, ?1, ?2, ?2, 'biz', 'plumber', 'complete', ?3, '{}', 'o-w')").bind(id, at, summary(id, at, [...r])).run();
  }
  await db.prepare("INSERT INTO email_prefs (user_id, org_id, weekly, weekly_day, tz) VALUES ('w', 'o-w', 1, 1, 'America/Chicago')").run();
  const { env, sent } = fakeEnv();
  const mon7am = Date.UTC(2026, 11, 7, 13); // 7am Chicago
  assert.deepEqual((await runEmails(db, env, mon7am)).sent, [], "before 8am");
  const mon9am = Date.UTC(2026, 11, 7, 15);
  assert.deepEqual((await runEmails(db, env, mon9am)).sent, ["weekly:w:o-w:2026-12-07"]);
  assert.match(sent[0].subject, /Your clients this week: 1 up/);
  assert.match(sent[0].html!, /Radiant Plumbing/);
  assert.match(sent[0].html!, /▲ 6\.0/);
  assert.deepEqual((await runEmails(db, env, mon9am + 3600000)).sent, [], "once that day");
  assert.deepEqual((await runEmails(db, env, Date.UTC(2026, 11, 8, 15))).sent, [], "not on Tuesday");
  await db.prepare("UPDATE email_prefs SET weekly = 0").run();
  assert.deepEqual((await runEmails(db, env, Date.UTC(2026, 11, 14, 15))).sent, [], "turned off");
  assert.ok(weeklyUpdate("a@x.com", "W", [], "https://x/settings/emails").html.includes("Change or turn off"));
});

test("billing emails go to owners once per event, hosted only", async () => {
  const db = memoryDb();
  await addOwner(db, "p", "2026-11-01T00:00:00.000Z", "pro");
  await db.prepare("UPDATE organization SET stripe_customer_id = 'cus_1' WHERE id = 'o-p'").run();
  const h = fakeEnv(HOSTED);
  const ev = (type: string, object: Record<string, unknown>) => ({ type, data: { object } });
  await billingEmail(db, h.env, ev("checkout.session.completed", { subscription: "sub_1", customer: "cus_1" }), "o-p");
  await billingEmail(db, h.env, ev("checkout.session.completed", { subscription: "sub_1", customer: "cus_1" }), "o-p");
  await billingEmail(db, h.env, ev("invoice.payment_failed", { id: "in_1", customer: "cus_1" }), null);
  await billingEmail(db, h.env, ev("customer.subscription.deleted", { id: "sub_1", customer: "cus_1" }), "o-p");
  assert.deepEqual(h.sent.map((m) => m.subject), ["You're on HeatmapSEO Pro", "Your HeatmapSEO payment didn't go through", "Your HeatmapSEO Pro plan has ended"]);
  const self = fakeEnv();
  await billingEmail(db, self.env, ev("invoice.payment_failed", { id: "in_2", customer: "cus_1" }), null);
  assert.equal(self.sent.length, 0, "no Stripe, no billing mail");
});
