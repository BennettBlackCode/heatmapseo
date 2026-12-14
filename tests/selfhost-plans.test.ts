import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { betterAuth } from "better-auth";
import { authOptions } from "../lib/server/auth";
import { allowance, can, effectiveCap, instantAllowed, maxGridFor, PLANS, rulesFor, scanRefusal, scanUnits, scheduleRefusal, seatRefusal, toPlan } from "../lib/server/entitlements";
import { domainOwner, hasDomainAddon, liveDomain } from "../lib/server/portal-domains";
import { claimScan, ensureWorkspace, loadOrg } from "../lib/server/tenant";
import { memoryDb } from "./d1.mjs";

/*
 * An install without billing (no Stripe) is a self-host. It has no plans: every workspace has every
 * tool with no limits. With billing on (the hosted app) the plans work as they always have.
 */

const STRIPE = ["STRIPE_SECRET_KEY", "STRIPE_PRICE_PRO"] as const;
const billing = (on: boolean) => {
  for (const k of STRIPE) {
    if (on) process.env[k] = "placeholder";
    else delete process.env[k];
  }
};
billing(false);
afterEach(() => billing(false));

const SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";
const NOW = new Date("2026-12-14T12:00:00Z");
const KEY = { login: "install", password: "secret" };
const EVERY_FEATURE = rulesFor("pro").features;

/** A brand-new user, signed up through Better Auth like the app does, and their own workspace. */
async function newUser() {
  const db = memoryDb();
  const quiet = console.log;
  console.log = () => {};
  try {
    const auth = betterAuth({ ...authOptions(db, { BETTER_AUTH_SECRET: SECRET, BETTER_AUTH_URL: "http://localhost:3000" }), database: db.raw as never, rateLimit: { enabled: false } });
    await auth.api.signUpEmail({ body: { name: "Owner", email: "owner@agency.com", password: "correct-horse-1" } });
    await db.prepare(`UPDATE "user" SET "emailVerified" = 1`).run();
    const signedIn = await auth.api.signInEmail({ body: { email: "owner@agency.com", password: "correct-horse-1" }, returnHeaders: true });
    const cookie = signedIn.headers.get("set-cookie")!.split(",").map((c) => c.split(";")[0]).join("; ");
    const headers = new Headers({ cookie, origin: "http://localhost:3000" });
    const session = await auth.api.getSession({ headers });
    const org = await ensureWorkspace(db, session!.user, NOW);
    const invite = async (email: string) => {
      const log = console.log;
      console.log = () => {};
      try {
        return await auth.api.createInvitation({ headers, body: { email, role: "member", organizationId: org } });
      } finally {
        console.log = log;
      }
    };
    return { db, org, invite };
  } finally {
    console.log = quiet;
  }
}

test("without billing, a brand-new workspace has every tool and no limits, with no plan set", async () => {
  const { db, org, invite } = await newUser();
  const stored = await db.prepare("SELECT plan FROM organization WHERE id = ?1").bind(org).first<{ plan: string }>();
  assert.equal(stored?.plan, "free", "nothing was set by hand");
  const plan = (await loadOrg(db, org))!.plan;
  assert.equal(plan, "selfhost");

  for (const f of EVERY_FEATURE) assert.ok(can(plan, f), f);
  assert.equal(rulesFor(plan).badge, false, "share links carry no badge");

  // A 21×21 scan that repeats, on demo data and on the install's own key.
  assert.equal(maxGridFor(plan, false), 21);
  assert.equal(scanRefusal(plan, { gridSize: 21, units: 0, repeats: true, used: 0, ownKey: true }), null, "demo data");
  assert.equal(scanRefusal(plan, { gridSize: 21, units: 0, repeats: true, used: 0 }), null, "the install's key");
  assert.equal(instantAllowed(plan, false), true, "Instant runs on the install's key too");

  // Nothing is counted, however much runs.
  assert.deepEqual(allowance(plan, true), { kind: "none" });
  const units = scanUnits(21 * 21);
  for (let i = 0; i < 100; i++) assert.deepEqual(await claimScan(db, org, plan, { platform: KEY, demo: false }, units, 21), { key: "platform", allowance: { kind: "none" } });
  const after = (await loadOrg(db, org))!;
  assert.equal(after.scansUsed + after.monthUsed, 0);

  // Any number of repeating scans and people.
  assert.equal(scheduleRefusal(plan, 10_000), null);
  assert.equal(seatRefusal(plan, 50, 50), null);
  for (const who of ["a", "b", "c", "d", "e", "f", "g"]) await invite(`${who}@agency.com`);

  // No hidden spend ceiling. The workspace's own cap is kept: it guards its own money.
  assert.equal(effectiveCap(plan, null), null);
  assert.equal(effectiveCap(plan, 30), 30);
});

test("with billing on, the same brand-new workspace is on Free with today's limits", async () => {
  billing(true);
  const { db, org, invite } = await newUser();
  const plan = (await loadOrg(db, org))!.plan;
  assert.equal(plan, "free");

  for (const f of EVERY_FEATURE) assert.equal(can(plan, f), f === "geogrid", f);
  assert.equal(rulesFor(plan).badge, true);
  assert.equal(maxGridFor(plan, true), 9);
  assert.match(scanRefusal(plan, { gridSize: 21, units: 0, used: 0, ownKey: true })!, /Free scans grids up to 9×9\. Upgrade to Pro for \$39\/mo/);
  assert.match(scanRefusal(plan, { gridSize: 9, units: 0, repeats: true, used: 0 })!, /Repeating scans are on the Pro plan\. Upgrade for \$39\/mo/);
  assert.equal(instantAllowed(plan, false), false);

  // 3 free scans on the platform's key, then a refusal.
  for (let i = 0; i < 3; i++) assert.ok("key" in (await claimScan(db, org, plan, { platform: KEY, demo: false }, 1, 9)));
  const out = await claimScan(db, org, plan, { platform: KEY, demo: false }, 1, 9);
  assert.match("refusal" in out ? out.refusal : "", /You've used your 3 free scans\. Upgrade to Pro for \$39\/mo for 300 scans a month\./);

  await assert.rejects(invite("a@agency.com"), /Team members are on the Pro plan/);
  assert.equal(effectiveCap(plan, null), 1, "Free's hidden ceiling on the platform's key");
});

test("a self-host's custom portal domain needs Cloudflare for SaaS, not the paid add-on", async () => {
  const db = memoryDb();
  await db.prepare("INSERT INTO organization (id, name, slug, \"createdAt\", plan) VALUES ('o1', 'Agency', 'agency', ?1, 'free')").bind(NOW.toISOString()).run();
  await db.prepare("INSERT INTO portal_domains (org_id, hostname, status, created_at, updated_at) VALUES ('o1', 'reports.agency.com', 'active', ?1, ?1)").bind(NOW.toISOString()).run();

  assert.equal(await hasDomainAddon(db, "o1"), true);
  assert.equal(await liveDomain(db, "o1"), "reports.agency.com");
  assert.equal(await domainOwner(db, "reports.agency.com"), "o1");

  billing(true);
  assert.equal(await hasDomainAddon(db, "o1"), false, "the hosted app sells it");
  assert.equal(await liveDomain(db, "o1"), null);
  assert.equal(await domainOwner(db, "reports.agency.com"), null);
});

test("selfhost is never a plan to set or store", () => {
  assert.ok(!PLANS.includes("selfhost"));
  assert.equal(toPlan("selfhost"), "free", "a stored or posted 'selfhost' reads as Free");
});
