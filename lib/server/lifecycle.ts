/**
 * Which emails go out, and when. The templates are in email.ts.
 *
 *   Every install
 *     welcome          once, after the address is confirmed (or a Google sign-up)
 *     weekly update    per person and workspace, on the day they pick (Settings →
 *                      Emails), in the morning in their timezone; on by default
 *   Hosted only (Stripe set up: billingReady)
 *     pro started      checkout.session.completed
 *     payment failed   invoice.payment_failed
 *     cancelled        customer.subscription.deleted
 *     free used up     a Free workspace has used its 3 scans
 *     running low/out  240 / 300 of the month's included scans used, without an own key
 *     tips             a short series for new Free accounts (days 2–16), one a day at
 *                      most, each with a link to turn them off. EMAIL_TIPS=off stops them.
 *
 * Every send is claimed in email_sends first (INSERT OR IGNORE on a key such as
 * "low:<org>:2026-12"), so it can't go out twice; a failed send gives its claim
 * back and the next pass tries again. Account, billing and usage emails go to
 * the workspace's owners; the weekly update to each person who has it on.
 *
 * The cron runs `runEmails` every 10 minutes (custom-worker.ts); the webhook
 * calls `billingEmail` after Stripe's events.
 *
 * No Next.js imports: the cron and the tests load this.
 */
import { billingReady, type BillingEnv } from "./billing";
import type { D1 } from "./db";
import { brandOf, cancelled, emailSender, freeUsedUp, paymentFailed, proStarted, scansLow, scansOut, tip, weeklyUpdate, welcome, type Brand, type Email, type EmailEnv, type EmailSender, type Tip, type WeeklyClient } from "./email";
import { resetsOn, rulesFor, toPlan } from "./entitlements";
import { unitsMonth, workspaceCreds, type ProviderEnv } from "./tenant";
import { clientRows } from "../geogrid/portfolio";
import { fromSummary, type ScanSummary } from "../../tools/geogrid/scan";

export type LifecycleEnv = EmailEnv & BillingEnv & ProviderEnv & { BETTER_AUTH_SECRET?: string; EMAIL_TIPS?: string };

const DAY = 24 * 3600 * 1000;
/** Tips start with accounts made from this day; older accounts never get them. */
export const TIPS_FROM = "2026-12-07";
/** The weekly update goes out from this hour, local time. */
export const WEEKLY_HOUR = 8;
export const DEFAULT_TZ = "America/New_York";
/** Most emails one pass sends: the cron stays well inside its limits. */
const MAX_PER_PASS = 25;

export const hosted = (env: BillingEnv) => billingReady(env);

/* ───────────── Sending once ───────────── */

/** Claim `key`, send, and give the claim back if the send fails. False when it was already sent. */
export async function sendOnce(db: D1, mail: EmailSender, key: string, kind: string, ids: { user?: string | null; org?: string | null }, email: Email, now = Date.now()): Promise<boolean> {
  const claim = await db.prepare("INSERT OR IGNORE INTO email_sends (key, kind, user_id, org_id, sent_at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(key, kind, ids.user ?? null, ids.org ?? null, new Date(now).toISOString()).run();
  if (!claim.meta?.changes) return false;
  try {
    await mail.send(email);
    return true;
  } catch (e) {
    await db.prepare("DELETE FROM email_sends WHERE key = ?1").bind(key).run();
    throw e;
  }
}

export interface Person {
  id: string;
  email: string;
  name: string;
}

export async function ownersOf(db: D1, orgId: string): Promise<Person[]> {
  const { results } = await db
    .prepare(`SELECT u.id, u.email, u.name FROM member m JOIN "user" u ON u.id = m."userId" WHERE m."organizationId" = ?1 AND m.role LIKE '%owner%'`)
    .bind(orgId)
    .all<Person>();
  return results;
}

/* ───────────── Unsubscribe links ───────────── */

async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(sig).slice(0, 18))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const unsubscribeSig = (secret: string, userId: string, kind: string) => hmac(secret, `unsubscribe:${userId}:${kind}`);

export async function unsubscribeUrl(b: Brand, secret: string, userId: string, kind: string) {
  return `${b.url}/api/email/unsubscribe?u=${encodeURIComponent(userId)}&k=${encodeURIComponent(kind)}&s=${await unsubscribeSig(secret, userId, kind)}`;
}

export async function optOut(db: D1, userId: string, kind: string, now = Date.now()) {
  await db.prepare("INSERT OR IGNORE INTO email_optouts (user_id, kind, at) VALUES (?1, ?2, ?3)").bind(userId, kind, new Date(now).toISOString()).run();
}

/* ───────────── Billing (from the webhook) ───────────── */

/** The email for one Stripe event, to the workspace's owners. Hosted only. Never throws: a webhook must not fail over mail. */
export async function billingEmail(db: D1, env: LifecycleEnv, event: { type: string; data: { object: Record<string, unknown> } }, orgId: string | null) {
  if (!hosted(env)) return;
  const o = event.data.object;
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  try {
    let org = orgId;
    if (!org && str(o.customer)) org = (await db.prepare("SELECT id FROM organization WHERE stripe_customer_id = ?1").bind(str(o.customer)).first<{ id: string }>())?.id ?? null;
    if (!org) return;
    const row = await db.prepare("SELECT plan, billing_period_end FROM organization WHERE id = ?1").bind(org).first<{ plan: string; billing_period_end: string | null }>();
    if (!row || toPlan(row.plan) === "lifetime") return;
    const b = brandOf(env);
    const mail = emailSender(env);
    let make: ((to: string) => Email) | null = null;
    let key = "";
    if (event.type === "checkout.session.completed" && str(o.subscription)) [make, key] = [(to) => proStarted(to, b), `pro:${str(o.subscription)}`];
    else if (event.type === "invoice.payment_failed" && str(o.id)) [make, key] = [(to) => paymentFailed(to, b), `payfail:${str(o.id)}`];
    else if (event.type === "customer.subscription.deleted" && str(o.id)) [make, key] = [(to) => cancelled(to, row.billing_period_end, b), `cancel:${str(o.id)}`];
    if (!make) return;
    for (const p of await ownersOf(db, org)) await sendOnce(db, mail, `${key}:${p.id}`, key.split(":")[0], { user: p.id, org }, make(p.email));
  } catch (e) {
    console.error("[email] billing email failed", e);
  }
}

/* ───────────── The pass the cron runs ───────────── */

export interface EmailReport {
  sent: string[];
  errors: string[];
}

/** Local weekday (0 = Sunday), hour and date in `tz`. */
export function localTime(now: number, tz: string) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(now));
  } catch {
    return localTime(now, DEFAULT_TZ);
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday")), hour: Number(get("hour")) % 24, date: `${get("year")}-${get("month")}-${get("day")}` };
}

/** The weekly update's rows for one workspace: clients with at least one finished scan, worst news first. */
export async function weeklyClients(db: D1, orgId: string, now = Date.now()): Promise<WeeklyClient[]> {
  const { results: clients } = await db.prepare("SELECT id, name FROM clients WHERE org_id = ?1").bind(orgId).all<{ id: string; name: string }>();
  if (!clients.length) return [];
  const since = new Date(now - 70 * DAY).toISOString();
  const { results } = await db.prepare("SELECT summary FROM scans WHERE org_id = ?1 AND created_at >= ?2 ORDER BY created_at DESC LIMIT 1000").bind(orgId, since).all<{ summary: string }>();
  const scans = results.map((r) => fromSummary(JSON.parse(r.summary) as ScanSummary));
  const names = new Map(clients.map((c) => [c.id, c.name]));
  const weekAgo = now - 7 * DAY;
  return clientRows(clients.map((c) => c.id), scans, now)
    .filter((r) => r.avgRank !== null)
    .map((r) => ({ name: names.get(r.businessId) ?? "Client", avgRank: r.avgRank, d: r.d, top3: r.top3, move: r.move, scansThisWeek: scans.filter((s) => s.business.id === r.businessId && Date.parse(s.createdAt) > weekAgo).length }));
}

export async function runEmails(db: D1, env: LifecycleEnv, now = Date.now()): Promise<EmailReport> {
  const report: EmailReport = { sent: [], errors: [] };
  const mail = emailSender(env);
  const b = brandOf(env);
  const isHosted = hosted(env);
  const full = () => report.sent.length >= MAX_PER_PASS;
  const send = async (key: string, kind: string, ids: { user?: string | null; org?: string | null }, email: Email) => {
    try {
      if (await sendOnce(db, mail, key, kind, ids, email, now)) report.sent.push(key);
    } catch (e) {
      report.errors.push(`${key}: ${e instanceof Error ? e.message : e}`);
    }
  };

  // Welcome: confirmed in the last 3 days (accounts from launch day on).
  const recent = new Date(Math.max(Date.parse(TIPS_FROM), now - 3 * DAY)).toISOString();
  const { results: fresh } = await db
    .prepare(`SELECT id, email, name FROM "user" WHERE "emailVerified" = 1 AND "createdAt" >= ?1 AND id NOT IN (SELECT user_id FROM email_sends WHERE kind = 'welcome' AND user_id IS NOT NULL)`)
    .bind(recent)
    .all<Person>();
  for (const p of fresh) {
    if (full()) return report;
    await send(`welcome:${p.id}`, "welcome", { user: p.id }, welcome(p.email, p.name, isHosted, b));
  }

  if (isHosted) {
    // Free workspaces that used their 3 scans.
    const { results: used } = await db
      .prepare(`SELECT id FROM organization WHERE plan = 'free' AND scans_used >= ?1 AND id NOT IN (SELECT org_id FROM email_sends WHERE kind = 'freeout' AND org_id IS NOT NULL)`)
      .bind(rulesFor("free").scans)
      .all<{ id: string }>();
    for (const o of used) for (const p of await ownersOf(db, o.id)) if (!full()) await send(`freeout:${o.id}:${p.id}`, "freeout", { user: p.id, org: o.id }, freeUsedUp(p.email, b));

    // Pro workspaces running low on this month's included scans, with no own key to fall back on.
    const month = unitsMonth(now);
    const included = rulesFor("pro").included;
    const { results: busy } = await db
      .prepare(`SELECT id, plan, units_used FROM organization WHERE plan IN ('pro', 'starter', 'agency') AND units_month = ?1 AND units_used >= ?2`)
      .bind(month, Math.floor(included * 0.8))
      .all<{ id: string; plan: string; units_used: number }>();
    for (const o of busy) {
      if (full()) return report;
      const kind = o.units_used >= included ? "out" : "low";
      const sent = await db.prepare("SELECT 1 FROM email_sends WHERE key LIKE ?1 LIMIT 1").bind(`${kind}:${o.id}:${month}:%`).first();
      if (sent) continue;
      const { keys } = await workspaceCreds(db, env, o.id, toPlan(o.plan));
      if (keys.own || keys.demo) continue;
      for (const p of await ownersOf(db, o.id)) await send(`${kind}:${o.id}:${month}:${p.id}`, kind, { user: p.id, org: o.id }, kind === "out" ? scansOut(p.email, included, resetsOn(now), b) : scansLow(p.email, o.units_used, included, resetsOn(now), b));
    }

    // Tips for new Free owners.
    if (env.EMAIL_TIPS !== "off" && env.BETTER_AUTH_SECRET) await tips();
  }

  await weekly();
  return report;

  async function tips() {
    const from = new Date(Math.max(Date.parse(TIPS_FROM), now - 17 * DAY)).toISOString();
    const { results } = await db
      .prepare(
        `SELECT u.id, u.email, u.name, u."createdAt" AS created, o.id AS org, o.scans_used AS used,
                (SELECT MAX(created_at) FROM scans WHERE org_id = o.id) AS last_scan,
                (SELECT MAX(sent_at) FROM email_sends WHERE user_id = u.id AND kind = 'tip') AS last_tip,
                (SELECT group_concat(key) FROM email_sends WHERE user_id = u.id AND kind = 'tip') AS had
         FROM "user" u JOIN member m ON m."userId" = u.id AND m.role LIKE '%owner%' JOIN organization o ON o.id = m."organizationId"
         WHERE u."emailVerified" = 1 AND u."createdAt" >= ?1 AND o.plan = 'free'
           AND u.id NOT IN (SELECT user_id FROM email_optouts WHERE kind = 'tips')`,
      )
      .bind(from)
      .all<Person & { created: string; org: string; used: number; last_scan: string | null; last_tip: string | null; had: string | null }>();
    for (const r of results) {
      if (full()) return;
      if (r.last_tip && now - Date.parse(r.last_tip) < 20 * 3600 * 1000) continue;
      const age = Math.floor((now - Date.parse(r.created)) / DAY);
      const had = new Set((r.had ?? "").split(",").map((k) => k.split(":")[1]));
      const lastScanAgo = r.last_scan ? (now - Date.parse(r.last_scan)) / DAY : null;
      const free = rulesFor("free").scans;
      const pick = (
        [
          ["used-up", r.used >= free && lastScanAgo !== null && lastScanAgo >= 3 && age >= 3],
          ["first-scan", age >= 2 && age <= 4 && r.used === 0],
          ["share", age >= 4 && age <= 6 && r.used > 0],
          ["pro", age >= 7 && age <= 10],
          ["last", age >= 14 && age <= 16],
        ] as [Tip, boolean][]
      ).find(([k, ok]) => ok && !had.has(k))?.[0];
      if (!pick) continue;
      await send(`tip:${pick}:${r.id}`, "tip", { user: r.id, org: r.org }, tip(pick, r.email, await unsubscribeUrl(b, env.BETTER_AUTH_SECRET!, r.id, "tips"), b));
    }
  }

  async function weekly() {
    const { results } = await db
      .prepare(
        `SELECT u.id, u.email, u.name, o.id AS org, o.name AS org_name, COALESCE(p.weekly, 1) AS weekly, COALESCE(p.weekly_day, 1) AS day, p.tz
         FROM member m JOIN "user" u ON u.id = m."userId" JOIN organization o ON o.id = m."organizationId"
         LEFT JOIN email_prefs p ON p.user_id = u.id AND p.org_id = o.id
         WHERE u."emailVerified" = 1 AND COALESCE(p.weekly, 1) = 1 AND EXISTS (SELECT 1 FROM clients c WHERE c.org_id = o.id)`,
      )
      .all<Person & { org: string; org_name: string; weekly: number; day: number; tz: string | null }>();
    const rows = new Map<string, Promise<WeeklyClient[]>>();
    for (const r of results) {
      if (full()) return;
      const t = localTime(now, r.tz || DEFAULT_TZ);
      if (t.day !== r.day || t.hour < WEEKLY_HOUR) continue;
      const key = `weekly:${r.id}:${r.org}:${t.date}`;
      if (await db.prepare("SELECT 1 FROM email_sends WHERE key = ?1").bind(key).first()) continue;
      if (!rows.has(r.org)) rows.set(r.org, weeklyClients(db, r.org, now));
      const clients = await rows.get(r.org)!;
      // Nothing scanned in 10 weeks: nothing to report, so nothing is sent this week.
      if (!clients.length) continue;
      await send(key, "weekly", { user: r.id, org: r.org }, weeklyUpdate(r.email, r.org_name, clients, `${b.url}/settings/emails`, b));
    }
  }
}
