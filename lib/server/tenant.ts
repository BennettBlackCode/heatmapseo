/**
 * Workspaces (Better Auth organizations) and the data that hangs off them.
 *
 * Every customer-data table has an `org_id` (migration 0011), and every query
 * is scoped by it. A workspace's plan and scan counts live on its
 * `organization` row (`plan`, `scans_used` for Free's lifetime scans,
 * `units_month`/`units_used` for this month's included scans), next to
 * Better Auth's own columns.
 *
 * Data from before accounts existed belongs to the workspace with id
 * LEGACY_ORG, which the migration creates. An admin (ADMIN_EMAILS) claims it
 * once from /admin: they become its owner and it becomes their workspace.
 *
 * No Next.js imports: the Worker entry, the scheduler and the tests load this.
 */
import { plansOn } from "./billing-env";
import type { D1 } from "./d1";
import { allowance, rulesFor, scanRefusal, toPlan, type Allowance, type Plan } from "./entitlements";
import { usableSecret } from "./secrets";
import { loadStored, sealStatement, type Stored } from "./settings";

export const LEGACY_ORG = "legacy";

export type Role = "owner" | "admin" | "member";
export const isRole = (v: unknown): v is Role => v === "owner" || v === "admin" || v === "member";

export interface OrgRow {
  id: string;
  name: string;
  slug: string;
  plan: Plan;
  /** Free scans taken, ever. */
  scansUsed: number;
  /** Included scans taken this calendar month (UTC). */
  monthUsed: number;
}

/** "2026-12": the month included scans are counted in. */
export const unitsMonth = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);

const newId = () => crypto.randomUUID().replace(/-/g, "");

/** A workspace. Its plan is the stored one, or selfhost on a self-host, which has no plans (plansOn). */
export async function loadOrg(db: D1, id: string, now = Date.now()): Promise<OrgRow | null> {
  const row = await db
    .prepare("SELECT id, name, slug, plan, scans_used, units_month, units_used FROM organization WHERE id = ?1")
    .bind(id)
    .first<{ id: string; name: string; slug: string; plan: string; scans_used: number; units_month: string | null; units_used: number | null }>();
  if (!row) return null;
  return { id: row.id, name: row.name, slug: row.slug, plan: plansOn() ? toPlan(row.plan) : "selfhost", scansUsed: row.scans_used ?? 0, monthUsed: row.units_month === unitsMonth(now) ? (row.units_used ?? 0) : 0 };
}

export async function orgPlan(db: D1, id: string): Promise<Plan> {
  return (await loadOrg(db, id))?.plan ?? "free";
}

/** The user's role in the workspace, or null when they aren't in it. */
export async function roleIn(db: D1, userId: string, orgId: string): Promise<Role | null> {
  const row = await db.prepare('SELECT role FROM member WHERE "userId" = ?1 AND "organizationId" = ?2').bind(userId, orgId).first<{ role: string }>();
  if (!row) return null;
  // Better Auth stores several roles comma-separated; the strongest wins.
  const roles = row.role.split(",").map((r) => r.trim());
  return roles.includes("owner") ? "owner" : roles.includes("admin") ? "admin" : "member";
}

/** The workspace a user joined first, or null when they're in none. */
export async function firstWorkspace(db: D1, userId: string): Promise<string | null> {
  const row = await db.prepare('SELECT "organizationId" AS id FROM member WHERE "userId" = ?1 ORDER BY "createdAt" LIMIT 1').bind(userId).first<{ id: string }>();
  return row?.id ?? null;
}

/** "Sam's workspace", or the part of the email before the @. */
export function workspaceName(user: { name?: string | null; email: string }) {
  const first = user.name?.trim().split(/\s+/)[0] || user.email.split("@")[0];
  return `${first.slice(0, 40)}'s workspace`;
}

/** The user's workspace, made now (free plan, them as owner) if they have none. */
export async function ensureWorkspace(db: D1, user: { id: string; name?: string | null; email: string }, now = new Date()): Promise<string> {
  const existing = await firstWorkspace(db, user.id);
  if (existing) return existing;
  const id = newId();
  const at = now.toISOString();
  await db.batch([
    db.prepare(`INSERT INTO organization (id, name, slug, "createdAt", plan, scans_used) VALUES (?1, ?2, ?3, ?4, 'free', 0)`).bind(id, workspaceName(user), `w-${id.slice(0, 16)}`, at),
    db.prepare(`INSERT INTO member (id, "organizationId", "userId", role, "createdAt") VALUES (?1, ?2, ?3, 'owner', ?4)`).bind(newId(), id, user.id, at),
  ]);
  return id;
}

/** Point a session at a workspace, so the next request lands there. */
export async function setActiveWorkspace(db: D1, sessionId: string, orgId: string) {
  await db.prepare('UPDATE session SET "activeOrganizationId" = ?1 WHERE id = ?2').bind(orgId, sessionId).run();
}

/** Members, and invitations still open, for the seat count. `reinvite` is left out: inviting it again replaces its old invitation. */
export async function seatsInUse(db: D1, orgId: string, reinvite?: string, now = new Date()): Promise<{ members: number; pending: number }> {
  const row = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM member WHERE "organizationId" = ?1) AS members,
              (SELECT COUNT(*) FROM invitation WHERE "organizationId" = ?1 AND status = 'pending' AND "expiresAt" > ?2 AND lower(email) <> lower(?3)) AS pending`,
    )
    .bind(orgId, now.toISOString(), reinvite ?? "")
    .first<{ members: number; pending: number }>();
  return { members: row?.members ?? 0, pending: row?.pending ?? 0 };
}

/**
 * Take `n` of the workspace's free scans, if that many are left under `max`.
 * One statement, so two tabs can't both take the last one. False when there aren't enough.
 */
export async function takeScans(db: D1, orgId: string, n: number, max: number): Promise<boolean> {
  if (!Number.isFinite(max)) return true;
  const row = await db.prepare("UPDATE organization SET scans_used = scans_used + ?2 WHERE id = ?1 AND scans_used + ?2 <= ?3 RETURNING scans_used").bind(orgId, n, max).first();
  return !!row;
}

/** Give scans back when the run that took them couldn't be stored. */
export async function returnScans(db: D1, orgId: string, n: number) {
  await db.prepare("UPDATE organization SET scans_used = MAX(0, scans_used - ?2) WHERE id = ?1").bind(orgId, n).run();
}

/**
 * Take `n` of this month's included scans, if that many are left under `max`.
 * A new month starts the count at 0. One statement, like takeScans.
 */
export async function takeMonthly(db: D1, orgId: string, n: number, max: number, now = Date.now()): Promise<boolean> {
  const month = unitsMonth(now);
  const row = await db
    .prepare(
      `UPDATE organization SET units_used = (CASE WHEN units_month = ?3 THEN units_used ELSE 0 END) + ?2, units_month = ?3
       WHERE id = ?1 AND (CASE WHEN units_month = ?3 THEN units_used ELSE 0 END) + ?2 <= ?4 RETURNING units_used`,
    )
    .bind(orgId, n, month, max)
    .first();
  return !!row;
}

/** Give this month's included scans back. Scans taken last month stay taken. */
export async function returnMonthly(db: D1, orgId: string, n: number, now = Date.now()) {
  await db.prepare("UPDATE organization SET units_used = MAX(0, units_used - ?2) WHERE id = ?1 AND units_month = ?3").bind(orgId, n, unitsMonth(now)).run();
}

/** Take `n` from whichever count the allowance names. Always true when it names none. */
export function takeAllowance(db: D1, orgId: string, a: Allowance, n: number, now = Date.now()): Promise<boolean> {
  if (a.kind === "lifetime") return takeScans(db, orgId, n, a.max);
  if (a.kind === "monthly") return takeMonthly(db, orgId, n, a.max, now);
  return Promise.resolve(true);
}

export async function returnAllowance(db: D1, orgId: string, a: Allowance, n: number, now = Date.now()) {
  if (a.kind === "lifetime") await returnScans(db, orgId, n);
  else if (a.kind === "monthly") await returnMonthly(db, orgId, n, now);
}

/** How much of the allowance is used, from a loaded workspace. */
export const allowanceUsed = (a: Allowance, org: Pick<OrgRow, "scansUsed" | "monthUsed">) => (a.kind === "lifetime" ? org.scansUsed : a.kind === "monthly" ? org.monthUsed : 0);

export async function setPlan(db: D1, orgId: string, plan: Plan): Promise<boolean> {
  const res = await db.prepare("UPDATE organization SET plan = ?2 WHERE id = ?1").bind(orgId, plan).run();
  return !!res.meta?.changes;
}

export async function activeSchedules(db: D1, orgId: string): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM schedules WHERE org_id = ?1 AND active = 1").bind(orgId).first<{ n: number }>();
  return row?.n ?? 0;
}

/** Can the legacy workspace (pre-accounts data) still be claimed? True while it has no members. */
export async function legacyClaimable(db: D1): Promise<boolean> {
  try {
    const row = await db.prepare(`SELECT (SELECT COUNT(*) FROM organization WHERE id = ?1) AS org, (SELECT COUNT(*) FROM member WHERE "organizationId" = ?1) AS members`).bind(LEGACY_ORG).first<{ org: number; members: number }>();
    return !!row?.org && !row.members;
  } catch {
    return false;
  }
}

export interface ClaimEnv {
  HEATMAPSEO_SECRET?: string;
  DATAFORSEO_LOGIN?: string;
  DATAFORSEO_PASSWORD?: string;
}

/**
 * Make `userId` the owner of the legacy workspace (everything stored before
 * accounts). Once: refused when it already has a member. If the workspace has
 * no saved DataForSEO key and the environment has one, that key is sealed into
 * it, since before accounts the environment's key was the owner's.
 */
export async function claimLegacy(db: D1, userId: string, env: ClaimEnv = {}, now = new Date()): Promise<boolean> {
  if (!(await legacyClaimable(db))) return false;
  const at = now.toISOString();
  const inserted = await db
    .prepare(`INSERT INTO member (id, "organizationId", "userId", role, "createdAt") SELECT ?1, ?2, ?3, 'owner', ?4 WHERE NOT EXISTS (SELECT 1 FROM member WHERE "organizationId" = ?2)`)
    .bind(newId(), LEGACY_ORG, userId, at)
    .run();
  if (!inserted.meta?.changes) return false;
  const login = env.DATAFORSEO_LOGIN?.trim();
  const password = env.DATAFORSEO_PASSWORD?.trim();
  if (login && password && usableSecret(env.HEATMAPSEO_SECRET)) {
    const stored = await loadStored(db, LEGACY_ORG, env.HEATMAPSEO_SECRET);
    if (!stored.values.DATAFORSEO_LOGIN && !stored.unreadable.includes("dataforseo_login")) {
      await db.batch([await sealStatement(db, LEGACY_ORG, env.HEATMAPSEO_SECRET, "dataforseo_login", login, at), await sealStatement(db, LEGACY_ORG, env.HEATMAPSEO_SECRET, "dataforseo_password", password, at)]);
    }
  }
  return true;
}

/* ───────────── Provider credentials per workspace ───────────── */

/**
 * The provider keys a workspace's runs use.
 *
 *   own       Lifetime: the DataForSEO key saved in its Settings
 *   platform  Free: the platform's key (DATAFORSEO_LOGIN / _PASSWORD in the environment)
 *   demo      generated sample data: no key, the demo switch, or HEATMAPSEO_PROVIDER=mock
 *
 * The Google Places key (autocomplete in the business picker) is the
 * workspace's own when it saved one, otherwise the platform's.
 */
export interface Creds {
  source: "own" | "platform" | "demo";
  dataforseo?: { login: string; password: string };
  places?: string;
}

export const isDemo = (c: Creds) => c.source === "demo" || !c.dataforseo;

export interface ProviderEnv {
  HEATMAPSEO_PROVIDER?: string;
  DATAFORSEO_LOGIN?: string;
  DATAFORSEO_PASSWORD?: string;
  GOOGLE_PLACES_API_KEY?: string;
  HEATMAPSEO_SECRET?: string;
}

const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/**
 * Pure: which keys a workspace on `plan` with these saved settings runs on.
 * A plan that allows its own key uses it once one is saved; until then, and on
 * plans without one, the platform's.
 */
export function resolveCreds(env: ProviderEnv, stored: Pick<Stored, "values" | "demo">, plan: Plan): Creds {
  const places = clean(stored.values.GOOGLE_PLACES_API_KEY) ?? clean(env.GOOGLE_PLACES_API_KEY);
  if (clean(env.HEATMAPSEO_PROVIDER) === "mock" || stored.demo) return { source: "demo", places };
  const rules = rulesFor(plan);
  const ownSaved = !!(clean(stored.values.DATAFORSEO_LOGIN) && clean(stored.values.DATAFORSEO_PASSWORD));
  const platformKey = !(rules.ownKey && ownSaved) && rules.platformKey;
  const login = platformKey ? clean(env.DATAFORSEO_LOGIN) : clean(stored.values.DATAFORSEO_LOGIN);
  const password = platformKey ? clean(env.DATAFORSEO_PASSWORD) : clean(stored.values.DATAFORSEO_PASSWORD);
  if (!login || !password) return { source: "demo", places };
  return { source: platformKey ? "platform" : "own", dataforseo: { login, password }, places };
}

export type DfsLogin = { login: string; password: string };

/**
 * The DataForSEO accounts a workspace's scans may run on. Scans use the plan's
 * included scans on the platform's key first, then the workspace's own key
 * (claimScan). Other tools use resolveCreds: the own key once saved.
 */
export interface ScanKeys {
  platform?: DfsLogin;
  own?: DfsLogin;
  /** Demo data: no key, or the demo switch is on. */
  demo: boolean;
}

/** Pure: the keys a workspace on `plan` may run scans on. */
export function scanKeys(env: ProviderEnv, stored: Pick<Stored, "values" | "demo">, plan: Plan): ScanKeys {
  if (clean(env.HEATMAPSEO_PROVIDER) === "mock" || stored.demo) return { demo: true };
  const rules = rulesFor(plan);
  const pair = (login: unknown, password: unknown) => {
    const l = clean(login);
    const p = clean(password);
    return l && p ? { login: l, password: p } : undefined;
  };
  const platform = rules.platformKey ? pair(env.DATAFORSEO_LOGIN, env.DATAFORSEO_PASSWORD) : undefined;
  const own = rules.ownKey ? pair(stored.values.DATAFORSEO_LOGIN, stored.values.DATAFORSEO_PASSWORD) : undefined;
  return { platform, own, demo: !platform && !own };
}

export type ScanKey = "platform" | "own";

export type ScanClaim = { key: ScanKey; allowance: Allowance } | { refusal: string };

/**
 * Pick the key a run of `units` included scans goes on, and take them: the
 * plan's included scans on the platform's key while they last, then the
 * workspace's own key (not counted). A refusal when neither can take it.
 * A self-host has no allowance. Use its workspace key if set, just like resolveCreds.
 * Grids bigger than the platform's limit skip straight to the own key.
 * Grid size and repeats are checked before this (scanRefusal with units 0).
 */
export async function claimScan(db: D1, orgId: string, plan: Plan, keys: ScanKeys, units: number, gridSize: number, now = Date.now()): Promise<ScanClaim> {
  // Grids bigger than the platform's limit run only on the workspace's own key.
  if (gridSize > rulesFor(plan).maxGrid) {
    if (keys.own) return { key: "own", allowance: { kind: "none" } };
    return { refusal: scanRefusal(plan, { gridSize, units, used: 0, now }) ?? "That grid is too big for this plan." };
  }
  if (keys.platform && !(plan === "selfhost" && keys.own)) {
    const a = allowance(plan, true);
    if (await takeAllowance(db, orgId, a, units, now)) return { key: "platform", allowance: a };
  }
  if (keys.own) return { key: "own", allowance: { kind: "none" } };
  if (!keys.platform) return { refusal: "This workspace has no DataForSEO key, so the scan can't run." };
  const a = allowance(plan, true);
  const org = await loadOrg(db, orgId, now);
  return { refusal: scanRefusal(plan, { gridSize, units, used: org ? allowanceUsed(a, org) : 0, now }) ?? "No scans left this month." };
}

/** Load a workspace's saved settings and resolve its keys. */
export async function workspaceCreds(db: D1, env: ProviderEnv, orgId: string, plan: Plan): Promise<{ creds: Creds; stored: Stored; keys: ScanKeys }> {
  const stored = await loadStored(db, orgId, env.HEATMAPSEO_SECRET);
  return { creds: resolveCreds(env, stored, plan), stored, keys: scanKeys(env, stored, plan) };
}
