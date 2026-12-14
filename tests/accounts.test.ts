import assert from "node:assert/strict";
import { test } from "node:test";
import { authOptions } from "../lib/server/auth";
import { betterAuth } from "better-auth";
import { scanUpsert } from "../lib/server/d1";
import { allowance, can, effectiveCap, lockedMessage, maxGridFor, resetsOn, rulesFor, scanRefusal, scanUnits, scheduleRefusal, seatRefusal, toPlan } from "../lib/server/entitlements";
import { emailSender, invitation, parseFrom, verifyEmail } from "../lib/server/email";
import { unseal } from "../lib/server/secrets";
import { sharedRecord } from "../lib/server/share";
import { capMessage, charge, readBudget } from "../lib/server/spend";
import { claimLegacy, ensureWorkspace, firstWorkspace, legacyClaimable, LEGACY_ORG, loadOrg, roleIn, seatsInUse, setPlan, takeScans, returnScans, takeMonthly, returnMonthly, takeAllowance, returnAllowance } from "../lib/server/tenant";
import { memoryDb, migratedBefore } from "./d1.mjs";

const SECRET = "s3cr3ts3cr3ts3cr3ts3cr3ts3cr3ts3cr3ts3cr3t";
const NOW = new Date("2026-12-01T12:00:00.000Z");

async function addUser(db: ReturnType<typeof memoryDb>, id: string, email: string) {
  await db.prepare(`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES (?1, ?2, ?3, 1, ?4, ?4)`).bind(id, email.split("@")[0], email, NOW.toISOString()).run();
}

function scan(id: string) {
  return {
    id,
    runId: id,
    createdAt: NOW.toISOString(),
    business: { id: "biz", name: "Radiant", address: "", lat: 30, lng: -97 },
    keyword: "plumber",
    grid: { shape: "square" as const, size: 3, spacing: 1, unit: "mi" as const, center: { lat: 30, lng: -97 }, disabled: [] },
    depth: 20,
    zoom: 13,
    provider: "dataforseo" as const,
    places: [],
    points: [],
    targetIdx: -1,
    openAtScan: null,
    status: "complete" as const,
    total: 9,
    cost: 0,
    schedule: "once" as const,
  };
}

/* ───────────── Entitlements ───────────── */

test("free: 3 scans, 9×9, no repeats", () => {
  assert.equal(scanRefusal("free", { billing: true, gridSize: 7, units: 1, used: 0 }), null);
  assert.equal(scanRefusal("free", { billing: true, gridSize: 7, units: 3, used: 0 }), null, "all three at once");
  assert.match(scanRefusal("free", { billing: true, gridSize: 11, units: 1, used: 0 })!, /up to 9×9/);
  assert.match(scanRefusal("free", { billing: true, gridSize: 7, units: 1, used: 3 })!, /used your 3 free scans\. Upgrade to Pro for \$39\/mo for 300 scans a month/);
  assert.match(scanRefusal("free", { billing: true, gridSize: 7, units: 2, used: 2 })!, /1 free scan left, and this makes 2/);
  assert.match(scanRefusal("free", { billing: true, gridSize: 7, units: 1, used: 0, repeats: true })!, /Repeating scans are on the Pro plan/);
});

test("scans count in 9×9s: 7×7 is 1, 13×13 is 3, 21×21 is 6", () => {
  assert.equal(scanUnits(49), 1);
  assert.equal(scanUnits(81), 1);
  assert.equal(scanUnits(82), 2);
  assert.equal(scanUnits(169), 3);
  assert.equal(scanUnits(441), 6);
  assert.equal(scanUnits(0), 1, "never free");
});

test("pro: 300 a month on our key up to 9×9; its own key: unlimited, up to 21×21", () => {
  const now = Date.UTC(2026, 11, 6);
  assert.equal(resetsOn(now), "Jan 1");
  assert.deepEqual(allowance("free", true), { kind: "lifetime", max: 3 });
  assert.deepEqual(allowance("pro", true), { kind: "monthly", max: 300 });
  assert.deepEqual(allowance("pro", false), { kind: "none" });
  assert.equal(maxGridFor("pro", false), 9);
  assert.equal(maxGridFor("pro", true), 21);
  assert.equal(maxGridFor("free", true), 9, "free never gets bigger grids");
  assert.equal(scanRefusal("pro", { billing: true, gridSize: 9, units: 1, used: 299, now }), null, "exactly fits");
  assert.match(scanRefusal("pro", { billing: true, gridSize: 11, units: 0, used: 0 })!, /bigger than 9×9 run on your own DataForSEO key/);
  assert.equal(scanRefusal("pro", { billing: true, gridSize: 21, units: 0, used: 0, ownKey: true }), null);
  assert.match(scanRefusal("pro", { billing: true, gridSize: 23, units: 0, used: 0, ownKey: true })!, /up to 21×21/);
  assert.equal(scanRefusal("pro", { billing: true, gridSize: 9, units: 1, used: 0, repeats: true }), null, "Pro repeats");
  assert.match(scanRefusal("pro", { billing: true, gridSize: 9, units: 2, used: 299, now })!, /1 scan left this month, and this needs 2\. Connect your own DataForSEO key.*Jan 1/);
  assert.match(scanRefusal("pro", { billing: true, gridSize: 9, units: 1, used: 300, now })!, /300 included scans\. Connect your own DataForSEO key/);
  assert.equal(scanRefusal("pro", { billing: true, gridSize: 21, units: 60, used: 300, onPlatform: false, ownKey: true }), null, "own key: unlimited");
  assert.equal(scanRefusal("lifetime", { billing: true, gridSize: 21, units: 20, used: 10_000, repeats: true, onPlatform: false, ownKey: true }), null);
});

test("old Starter and Agency workspaces read as Pro", () => {
  assert.equal(toPlan("starter"), "pro");
  assert.equal(toPlan("agency"), "pro");
  assert.equal(toPlan("pro"), "pro");
  assert.equal(toPlan("nonsense"), "free");
});

test("tools, schedules and seats by plan", () => {
  for (const f of ["gbp-audit", "ai-visibility", "citations", "reviews", "prospects", "agents", "branding", "team", "schedules", "own-keys"] as const) {
    assert.equal(can("free", f), false, f);
    assert.equal(can("lifetime", f), true, f);
    assert.equal(can("pro", f), true, f);
  }
  assert.match(lockedMessage("gbp-audit", true), /on the Pro plan\. Upgrade for \$39\/mo/);
  assert.equal(rulesFor("pro").badge, false);
  assert.equal(rulesFor("pro").seats, 5);
  assert.equal(can("free", "geogrid"), true);
  assert.equal(rulesFor("free").badge, true);
  assert.equal(rulesFor("lifetime").badge, false);
  assert.match(scheduleRefusal("free", 0, true)!, /Pro/);
  assert.equal(scheduleRefusal("lifetime", 99, true), null);
  assert.match(scheduleRefusal("lifetime", 100, true)!, /fair-use limit of 100/);
});

test("the seat cap counts pending invitations", () => {
  assert.equal(seatRefusal("lifetime", 1, 3, true), null, "4 of 5");
  assert.equal(seatRefusal("lifetime", 4, 0, true), null);
  assert.match(seatRefusal("lifetime", 1, 4, true)!, /All 5 seats are taken/, "1 member + 4 invited = 5");
  assert.match(seatRefusal("lifetime", 5, 0, true)!, /All 5 seats/);
  assert.match(seatRefusal("free", 1, 0, true)!, /Team members are on the Pro plan/, "free is one seat");
  assert.equal(seatRefusal("pro", 1, 3, true), null);
});

test("a self-host (no Stripe) gets refusals with no price that say who sets its plans", () => {
  const refusals = [
    scanRefusal("free", { billing: false, gridSize: 11, units: 1, used: 0 })!,
    scanRefusal("free", { billing: false, gridSize: 7, units: 1, used: 3 })!,
    scanRefusal("free", { billing: false, gridSize: 7, units: 2, used: 2 })!,
    scanRefusal("free", { billing: false, gridSize: 7, units: 1, used: 0, repeats: true })!,
    lockedMessage("gbp-audit", false),
    lockedMessage("reviews", false),
    scheduleRefusal("free", 0, false)!,
    seatRefusal("free", 1, 0, false)!,
  ];
  for (const m of refusals) {
    assert.doesNotMatch(m, /\$|on us/i, m);
    assert.match(m, /Plans on this install are set by its admin\.$/, m);
  }
  assert.equal(refusals[1], "You've used your 3 free scans. Upgrade to Pro for 300 scans a month. Plans on this install are set by its admin.");
  assert.equal(refusals[4], "The GBP audit is on the Pro plan. Plans on this install are set by its admin.");
  // With Stripe set up the same refusals keep the price.
  assert.match(scanRefusal("free", { billing: true, gridSize: 11, units: 1, used: 0 })!, /Upgrade to Pro for \$39\/mo for 9×9 grids, or bigger on your own key\.$/);
  assert.match(seatRefusal("free", 1, 0, true)!, /Upgrade for \$39\/mo to unlock them\.$/);
});

test("the free usage cap names Pro's price only where Stripe is set up", async () => {
  const STRIPE = ["STRIPE_SECRET_KEY", "STRIPE_PRICE_PRO"] as const;
  const saved = STRIPE.map((k) => process.env[k]);
  const now = Date.UTC(2026, 11, 1, 12);
  const db = memoryDb();
  await charge(db, "org-a", "geogrid", "scan-1", 0.9, now);
  const budget = await readBudget(db, { id: "org-a", plan: "free" }, now);
  try {
    for (const k of STRIPE) delete process.env[k];
    assert.equal(capMessage(budget, 0.2), "This workspace has reached this month's free usage. Upgrade to Pro for 300 scans a month. Plans on this install are set by its admin.");
    process.env.STRIPE_SECRET_KEY = "placeholder";
    process.env.STRIPE_PRICE_PRO = "price_placeholder";
    assert.equal(capMessage(budget, 0.2), "This workspace has reached this month's free usage. Upgrade to Pro for $39/mo for 300 scans a month.");
  } finally {
    STRIPE.forEach((k, i) => (saved[i] === undefined ? delete process.env[k] : (process.env[k] = saved[i])));
  }
});

test("a plan's platform ceiling caps spend on our key, whatever the workspace set; its own key isn't capped by it", () => {
  assert.equal(effectiveCap("free", null), 1);
  assert.equal(effectiveCap("free", 0.5), 0.5);
  assert.equal(effectiveCap("free", 50), 1);
  assert.equal(effectiveCap("pro", null), 25);
  assert.equal(effectiveCap("pro", null, null, false), null);
  assert.equal(effectiveCap("lifetime", null, null, false), null);
  assert.equal(effectiveCap("lifetime", 50, null, false), 50);
});

/* ───────────── Workspaces ───────────── */

test("every user gets one workspace, as its owner, on the free plan", async () => {
  const db = memoryDb();
  await addUser(db, "u1", "sam@agency.com");
  const id = await ensureWorkspace(db, { id: "u1", name: "Sam Rivera", email: "sam@agency.com" }, NOW);
  assert.equal(await ensureWorkspace(db, { id: "u1", name: "Sam Rivera", email: "sam@agency.com" }, NOW), id, "the second call finds it");
  const org = await loadOrg(db, id);
  assert.equal(org?.name, "Sam's workspace");
  assert.equal(org?.plan, "free");
  assert.equal(await roleIn(db, "u1", id), "owner");
  assert.equal(await roleIn(db, "u2", id), null);
  assert.equal(await firstWorkspace(db, "u1"), id);
});

test("free scans are taken atomically and never past the allowance", async () => {
  const db = memoryDb();
  await addUser(db, "u1", "a@x.com");
  const org = await ensureWorkspace(db, { id: "u1", email: "a@x.com" }, NOW);
  assert.equal(await takeScans(db, org, 2, 3), true);
  assert.equal(await takeScans(db, org, 2, 3), false, "2 + 2 > 3");
  assert.equal(await takeScans(db, org, 1, 3), true);
  assert.equal(await takeScans(db, org, 1, 3), false);
  assert.equal((await loadOrg(db, org))?.scansUsed, 3);
  await returnScans(db, org, 1);
  assert.equal((await loadOrg(db, org))?.scansUsed, 2);
  assert.equal(await takeScans(db, org, 50, Infinity), true, "no allowance: nothing is counted");
  assert.equal((await loadOrg(db, org))?.scansUsed, 2);
});

test("included scans are taken atomically per month, start again next month, and don't roll over", async () => {
  const db = memoryDb();
  await addUser(db, "u1", "a@x.com");
  const org = await ensureWorkspace(db, { id: "u1", email: "a@x.com" }, NOW);
  const dec = Date.UTC(2026, 11, 20);
  const jan = Date.UTC(2027, 0, 2);
  assert.equal(await takeMonthly(db, org, 60, 100, dec), true);
  assert.equal(await takeMonthly(db, org, 41, 100, dec), false, "60 + 41 > 100");
  assert.equal(await takeMonthly(db, org, 40, 100, dec), true);
  assert.equal((await loadOrg(db, org, dec))?.monthUsed, 100);
  await returnMonthly(db, org, 6, dec);
  assert.equal((await loadOrg(db, org, dec))?.monthUsed, 94);
  assert.equal((await loadOrg(db, org, jan))?.monthUsed, 0, "a new month reads as 0");
  assert.equal(await takeMonthly(db, org, 100, 100, jan), true, "the full 100 again, nothing carried over");
  assert.equal(await takeMonthly(db, org, 1, 100, jan), false);
  await returnMonthly(db, org, 5, dec);
  assert.equal((await loadOrg(db, org, jan))?.monthUsed, 100, "returning December's scans in January changes nothing");
  assert.equal(await takeAllowance(db, org, { kind: "none" }, 1_000, jan), true, "own key: not counted");
  assert.equal((await loadOrg(db, org))?.scansUsed, 0, "monthly scans leave Free's lifetime count alone");
});

test("the legacy workspace is claimed once, and takes the environment's DataForSEO key", async () => {
  const db = memoryDb();
  await addUser(db, "admin", "owner@agency.com");
  await addUser(db, "other", "other@agency.com");
  assert.equal(await legacyClaimable(db), true);
  assert.equal((await loadOrg(db, LEGACY_ORG))?.plan, "lifetime");
  assert.equal(await claimLegacy(db, "admin", { HEATMAPSEO_SECRET: SECRET, DATAFORSEO_LOGIN: "me@x.com", DATAFORSEO_PASSWORD: "pw" }, NOW), true);
  assert.equal(await roleIn(db, "admin", LEGACY_ORG), "owner");
  assert.equal(await claimLegacy(db, "other", {}, NOW), false, "only once");
  assert.equal(await legacyClaimable(db), false);
  const row = await db.prepare("SELECT value FROM settings WHERE org_id = 'legacy' AND key = 'dataforseo_password'").first<{ value: string }>();
  assert.equal(await unseal(SECRET, "dataforseo_password", row!.value), "pw");
});

test("pending, unexpired invitations hold seats; a re-invite of the same address doesn't double count", async () => {
  const db = memoryDb();
  await addUser(db, "u1", "a@x.com");
  const org = await ensureWorkspace(db, { id: "u1", email: "a@x.com" }, NOW);
  const invite = (id: string, email: string, status: string, expires: string) =>
    db.prepare(`INSERT INTO invitation (id, "organizationId", email, role, status, "expiresAt", "createdAt", "inviterId") VALUES (?1, ?2, ?3, 'member', ?4, ?5, ?6, 'u1')`).bind(id, org, email, status, expires, NOW.toISOString()).run();
  await invite("i1", "b@x.com", "pending", "2026-12-03T00:00:00.000Z");
  await invite("i2", "c@x.com", "pending", "2026-11-01T00:00:00.000Z"); // expired
  await invite("i3", "d@x.com", "accepted", "2026-12-03T00:00:00.000Z");
  assert.deepEqual(await seatsInUse(db, org, undefined, NOW), { members: 1, pending: 1 });
  assert.deepEqual(await seatsInUse(db, org, "B@x.com", NOW), { members: 1, pending: 0 });
});

/* ───────────── Tenancy ───────────── */

test("one workspace can't overwrite another's scan by reusing its id", async () => {
  const db = memoryDb();
  await scanUpsert(db, "org-a", scan("s1")).run();
  await scanUpsert(db, "org-b", { ...scan("s1"), keyword: "hijacked" }).run();
  const row = await db.prepare("SELECT org_id, keyword FROM scans WHERE id = 's1'").first<{ org_id: string; keyword: string }>();
  assert.deepEqual({ ...row }, { org_id: "org-a", keyword: "plumber" });
});

test("a share token opens one record and names its workspace", async () => {
  const db = memoryDb();
  await scanUpsert(db, "org-a", scan("s1")).run();
  await db.prepare("UPDATE scans SET share_token = ?1 WHERE id = 's1'").bind("t".repeat(32)).run();
  const found = await sharedRecord(db, "t".repeat(32));
  assert.equal(found?.kind, "scan");
  assert.equal(found?.orgId, "org-a");
  assert.equal(await sharedRecord(db, "u".repeat(32)), null);
});

test("each workspace has its own ledger and cap", async () => {
  const db = memoryDb();
  const now = Date.UTC(2026, 11, 1, 12);
  await charge(db, "org-a", "geogrid", "scan-1", 0.9, now);
  await charge(db, "org-b", "lookup", "2026-12", 0.002, now);
  await charge(db, "org-a", "lookup", "2026-12", 0.002, now);
  const a = await readBudget(db, { id: "org-a", plan: "free" }, now);
  const b = await readBudget(db, { id: "org-b", plan: "lifetime", creds: { source: "own" } }, now);
  assert.equal(+a.spentUsd.toFixed(3), 0.902);
  assert.equal(b.spentUsd, 0.002, "lookups share a row per workspace, not across them");
  assert.equal(a.capUsd, 1, "free: the platform ceiling");
  assert.equal(b.capUsd, null);
  assert.match(capMessage(a, 0.2)!, /free usage/);
});

/* ───────────── Email ───────────── */

test("email falls back to the console, and templates escape what they're given", async () => {
  assert.equal(emailSender({}).kind, "console");
  const sent: unknown[] = [];
  const cf = emailSender({ EMAIL: { send: async (m: unknown) => void sent.push(m) }, EMAIL_FROM: "HeatmapSEO <hi@heatmapseo.com>" });
  assert.equal(cf.kind, "cloudflare");
  await cf.send(verifyEmail("a@x.com", "https://app.heatmapseo.com/api/auth/verify-email?token=abc"));
  const msg = sent[0] as Record<string, unknown>;
  assert.equal(msg.from, "HeatmapSEO <hi@heatmapseo.com>");
  assert.deepEqual(msg.to, ["a@x.com"]);
  assert.ok(!("reply_to" in msg), "empty fields are stripped");
  assert.equal(parseFrom("hi@x.com"), "hi@x.com");
  const inv = invitation("b@x.com", "https://x/accept-invite/1", "<script>", "Sam");
  assert.ok(!inv.html.includes("<script>"));
});

test("without an EMAIL binding the link is logged in production too, so a self-host can confirm its first account", async () => {
  const lines: string[] = [];
  const quiet = console.log;
  console.log = (...args: unknown[]) => void lines.push(args.join(" "));
  try {
    await emailSender({ NODE_ENV: "production" }).send(verifyEmail("a@x.com", "https://seo.example.com/api/auth/verify-email?token=abc"));
    assert.match(lines.join("\n"), /link: https:\/\/seo\.example\.com\/api\/auth\/verify-email\?token=abc/);

    // A binding that can't send yet (the hosted app's case) still keeps links out of production logs.
    lines.length = 0;
    const notReady = { send: async () => Promise.reject(Object.assign(new Error("not ready"), { code: "E_SENDER_DOMAIN_NOT_AVAILABLE" })) };
    await emailSender({ NODE_ENV: "production", EMAIL: notReady }).send(verifyEmail("a@x.com", "https://app.example.com/v?token=abc"));
    assert.doesNotMatch(lines.join("\n"), /link:/);
    assert.match(lines.join("\n"), /not sent/);
  } finally {
    console.log = quiet;
  }
});

/* ───────────── Better Auth, end to end on SQLite ───────────── */

test("sign-up, workspace and the seat cap through Better Auth", async () => {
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
    assert.equal(session?.user.email, "owner@agency.com");

    const org = await ensureWorkspace(db, session!.user, NOW);
    const invite = (email: string) => auth.api.createInvitation({ headers, body: { email, role: "member", organizationId: org } });

    // Free: one seat, so no invitations.
    await assert.rejects(invite("a@agency.com"), /Pro plan/);

    await setPlan(db, org, "lifetime");
    for (const who of ["a", "b", "c", "d"]) await invite(`${who}@agency.com`);
    await assert.rejects(invite("e@agency.com"), /All 5 seats are taken/, "owner + 4 pending = 5");
    // Inviting someone already invited again replaces their invitation instead of taking a seat.
    await invite("d@agency.com");
  } finally {
    console.log = quiet;
  }
});

test("Better Auth takes the visitor's address from Cloudflare's cf-connecting-ip, not a forwarded chain", async () => {
  const db = memoryDb();
  const quiet = console.log;
  console.log = () => {};
  try {
    const options = authOptions(db, { BETTER_AUTH_SECRET: SECRET, BETTER_AUTH_URL: "http://localhost:3000" });
    assert.deepEqual(options.advanced.ipAddress.ipAddressHeaders, ["cf-connecting-ip"]);
    const auth = betterAuth({ ...options, database: db.raw as never, rateLimit: { enabled: false } });
    await auth.api.signUpEmail({ body: { name: "Owner", email: "owner@agency.com", password: "correct-horse-1" } });
    await db.prepare(`UPDATE "user" SET "emailVerified" = 1`).run();
    await db.prepare(`DELETE FROM session`).run();
    const headers = new Headers({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1, 10.0.0.1" });
    await auth.api.signInEmail({ body: { email: "owner@agency.com", password: "correct-horse-1" }, headers });
    const row = await db.prepare(`SELECT "ipAddress" AS ip FROM session`).first<{ ip: string }>();
    assert.equal(row?.ip, "203.0.113.7");
  } finally {
    console.log = quiet;
  }
});

test("migration 0011 hands every existing row to the legacy workspace", async () => {
  const { raw, apply } = migratedBefore("0011");
  const at = "2026-11-30T10:00:00.000Z";
  raw.exec(`
    INSERT INTO scans (id, run_id, created_at, updated_at, business_key, keyword, status, summary, data, share_token) VALUES ('s1','s1','${at}','${at}','b','plumber','complete','{}','{}','${"t".repeat(32)}');
    INSERT INTO schedules (id, business_key, keyword, business, grid, depth, zoom, rule, tz, next_run_at, created_at, updated_at, sources, device) VALUES ('r1','b','plumber','{}','{}',20,13,'{}','UTC',1,'${at}','${at}','["maps","pack"]','mobile');
    INSERT INTO settings (key, value, secret, updated_at) VALUES ('spend_cap_usd','25',0,'${at}');
    INSERT INTO spend (tool, ref, at, usd) VALUES ('lookup','2026-11',1,0.5);
    INSERT INTO clients (id, business, name, created_at, updated_at) VALUES ('b','{}','Biz','${at}','${at}');
    INSERT INTO api_keys (id, name, prefix, hash, created_at) VALUES ('k1','Agent','ol_abc','h','${at}');
    INSERT INTO gbp_audits (id, created_at, business_key, score, summary, data) VALUES ('a1','${at}','b',50,'{}','{}');
  `);
  apply("0011_accounts.sql");
  for (const table of ["scans", "schedules", "settings", "spend", "clients", "api_keys", "gbp_audits"]) {
    const rows = raw.prepare(`SELECT org_id FROM ${table}`).all() as { org_id: string }[];
    assert.ok(rows.length && rows.every((r) => r.org_id === "legacy"), table);
  }
  const schedule = raw.prepare("SELECT sources, device FROM schedules WHERE id = 'r1'").get() as { sources: string; device: string };
  assert.deepEqual({ ...schedule }, { sources: '["maps","pack"]', device: "mobile" }, "rebuilt tables keep every column");
  assert.equal((raw.prepare("SELECT share_token FROM scans").get() as { share_token: string }).share_token, "t".repeat(32), "share links keep working");
  assert.equal((raw.prepare("SELECT plan FROM organization WHERE id = 'legacy'").get() as { plan: string }).plan, "lifetime");
});

test("scans use the included scans on our key first, then the workspace's own key", async () => {
  const { claimScan, scanKeys } = await import("../lib/server/tenant");
  const db = memoryDb();
  await addUser(db, "u1", "a@x.com");
  const org = await ensureWorkspace(db, { id: "u1", email: "a@x.com" }, NOW);
  const env = { DATAFORSEO_LOGIN: "platform@x.com", DATAFORSEO_PASSWORD: "pw" };
  const saved = { values: { DATAFORSEO_LOGIN: "own@x.com", DATAFORSEO_PASSWORD: "own-pw" }, demo: false };
  const dec = Date.UTC(2026, 11, 10);

  const pro = scanKeys(env, saved, "pro");
  assert.equal(pro.platform?.login, "platform@x.com");
  assert.equal(pro.own?.login, "own@x.com");
  assert.equal(scanKeys(env, saved, "free").own, undefined, "Free never uses its own key");
  assert.equal(scanKeys(env, { ...saved, demo: true }, "pro").demo, true);

  const first = await claimScan(db, org, "pro", pro, 298, 9, dec);
  assert.equal("key" in first && first.key, "platform");
  const mid = await claimScan(db, org, "pro", pro, 6, 9, dec);
  assert.equal("key" in mid && mid.key, "own", "6 don't fit in the 2 left: the whole run goes on the own key");
  assert.equal((await loadOrg(db, org, dec))?.monthUsed, 298, "and isn't counted");
  const big = await claimScan(db, org, "pro", pro, 1, 21, dec);
  assert.equal("key" in big && big.key, "own", "a grid bigger than 9×9 always runs on the own key");
  assert.equal((await loadOrg(db, org, dec))?.monthUsed, 298, "uncounted");
  const last = await claimScan(db, org, "pro", pro, 2, 9, dec);
  assert.equal("key" in last && last.key, "platform", "a run that fits still uses the included ones");

  const noOwn = scanKeys(env, { values: {}, demo: false }, "pro");
  const out = await claimScan(db, org, "pro", noOwn, 1, 9, dec);
  assert.ok("refusal" in out && /included scans\. Connect your own DataForSEO key/.test(out.refusal), "no own key: nowhere else to go");
  const tooBig = await claimScan(db, org, "pro", noOwn, 1, 13, dec);
  assert.ok("refusal" in tooBig && /own DataForSEO key/.test(tooBig.refusal), "no own key: no big grids");
  assert.equal((await loadOrg(db, org, Date.UTC(2027, 0, 1)))?.monthUsed, 0, "a new month reads as 0 before any scan");
  const full = await claimScan(db, org, "pro", noOwn, 300, 9, Date.UTC(2027, 0, 1));
  assert.equal("key" in full && full.key, "platform", "all 300 again in January");
  await returnAllowance(db, org, { kind: "monthly", max: 300 }, 300, Date.UTC(2027, 0, 1));
  const jan = await claimScan(db, org, "pro", pro, 1, 9, Date.UTC(2027, 0, 1));
  assert.equal("key" in jan && jan.key, "platform", "a new month starts on our key again");
});
