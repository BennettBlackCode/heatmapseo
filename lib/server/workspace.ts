/**
 * Who is asking, and for which workspace. Every API route, server page and
 * the MCP route starts here; nothing reads customer data without a Workspace.
 *
 *   apiWorkspace()   for route handlers: the Workspace, or a 401/403 Response to return
 *   pageWorkspace()  for server pages and layouts: the Workspace, or a redirect to /sign-in
 *   keyWorkspace()   for /mcp: the Workspace an API key belongs to
 *
 * A signed-in user always has a workspace: the session's active one when they
 * are still a member of it, otherwise the first they joined, otherwise a new
 * one made for them now (lib/server/tenant.ts ensureWorkspace).
 */
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { envOnly } from "@/tools/geogrid/providers";
import type { Auth, AuthEnv } from "./auth";
import { getDb, json, type D1 } from "./db";
import { allowance, can, EntitlementError, lockedMessage, maxGridFor, resetsOn, rulesFor, type Plan } from "./entitlements";
import { verifyApiKey } from "./api-keys";
import { billingReady } from "./billing";
import { billingEnv } from "./billing-env";
import { saasReady } from "./portal-domains";
import { saasEnv } from "./saas-env";
import { bearerKey } from "./gate";
import { SpendCapError } from "./spend";
import type { Stored } from "./settings";
import { ensureWorkspace, loadOrg, roleIn, setActiveWorkspace, workspaceCreds, type Creds, type ProviderEnv, type Role, type ScanKeys } from "./tenant";

export interface Workspace {
  id: string;
  name: string;
  plan: Plan;
  /** Free scans taken so far. */
  scansUsed: number;
  /** Included scans taken this month. */
  monthUsed: number;
  role: Role;
  user: { id: string; name: string; email: string; image: string | null };
  /** Null for API-key (MCP) requests. */
  sessionId: string | null;
  /** The keys this workspace's tools use (its own once saved). Never sent to the browser. */
  creds: Creds;
  /** The keys its scans may use: included scans on the platform's first, then its own. Never sent to the browser. */
  keys: ScanKeys;
  stored: Stored;
  db: D1;
}

const ENV_NAMES = ["BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "EMAIL_FROM", "EMAIL_LOG_LINKS", "EMAIL_BRAND", "EMAIL_ACCENT", "EMAIL_TIPS", "HEATMAPSEO_PROVIDER", "DATAFORSEO_LOGIN", "DATAFORSEO_PASSWORD", "GOOGLE_PLACES_API_KEY", "HEATMAPSEO_SECRET", "ADMIN_EMAILS", "SITE_ORIGINS"] as const;

export type AppEnv = AuthEnv & ProviderEnv & { ADMIN_EMAILS?: string };

/** Settings from the environment (process.env first, then the Worker's bindings), and the email binding. */
export function appEnv(): AppEnv {
  const out: Record<string, unknown> = {};
  for (const name of ENV_NAMES) out[name] = envOnly(name);
  try {
    out.EMAIL = (getCloudflareContext().env as unknown as { EMAIL?: unknown }).EMAIL;
  } catch {}
  return out as AppEnv;
}

let authReady = false;

/** The database, when it has the accounts tables (migration 0011). */
export async function getAuthDb(): Promise<D1 | null> {
  const db = await getDb();
  if (!db) return null;
  if (!authReady) {
    try {
      await db.prepare("SELECT 1 FROM organization LIMIT 1").first();
      authReady = true;
    } catch {
      console.warn("[auth] The accounts tables are missing. Run: wrangler d1 migrations apply DB");
      return null;
    }
  }
  return db;
}

/** Better Auth, loaded on first use: it is large, and most requests only need the session it set (one import, shared by every route). */
export async function getAuth(): Promise<Auth | null> {
  const db = await getAuthDb();
  if (!db) return null;
  const { authFor } = await import("./auth");
  const env = appEnv();
  if (envOnly("POSTHOG_PROJECT_TOKEN")) env.onSignup = (await import("./posthog")).recordSignup;
  return authFor(db, env);
}

/** "Continue with Google" is offered when the server has Google's keys. */
export const googleSignIn = (env: AppEnv = appEnv()) => !!(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());

/** Is this email an admin (ADMIN_EMAILS, comma-separated)? */
export function isAdminEmail(email: string | null | undefined, env: AppEnv = appEnv()) {
  if (!email) return false;
  const list = (env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return list.includes(email.toLowerCase());
}

async function build(db: D1, orgId: string, role: Role, user: Workspace["user"], sessionId: string | null, env: AppEnv): Promise<Workspace | null> {
  const org = await loadOrg(db, orgId);
  if (!org) return null;
  const { creds, stored, keys } = await workspaceCreds(db, env, org.id, org.plan);
  return { id: org.id, name: org.name, plan: org.plan, scansUsed: org.scansUsed, monthUsed: org.monthUsed, role, user, sessionId, creds, keys, stored, db };
}

/** The signed-in user's session, or null. */
export async function currentSession() {
  const auth = await getAuth();
  if (!auth) return null;
  try {
    return await auth.api.getSession({ headers: await headers() });
  } catch (e) {
    console.warn("[auth] getSession failed", e instanceof Error ? e.message : e);
    return null;
  }
}

/** The signed-in user's workspace, or null when no one is signed in. Once per request. */
export const currentWorkspace = cache(async (): Promise<Workspace | null> => {
  const db = await getAuthDb();
  const session = db ? await currentSession() : null;
  if (!db || !session?.user?.emailVerified) return null;
  const { user } = session;
  const env = appEnv();
  let orgId = (session.session as { activeOrganizationId?: string | null }).activeOrganizationId ?? null;
  let role = orgId ? await roleIn(db, user.id, orgId) : null;
  if (!orgId || !role) {
    orgId = await ensureWorkspace(db, user);
    role = (await roleIn(db, user.id, orgId)) ?? "member";
    await setActiveWorkspace(db, session.session.id, orgId);
  }
  return build(db, orgId, role, { id: user.id, name: user.name, email: user.email, image: user.image ?? null }, session.session.id, env);
});

/** The same workspace read again, after its settings changed. */
export async function reloadWorkspace(ws: Workspace): Promise<Workspace> {
  return (await build(ws.db, ws.id, ws.role, ws.user, ws.sessionId, appEnv())) ?? ws;
}

/** The workspace an MCP API key belongs to, acting as its first owner. */
export async function keyWorkspace(db: D1, orgId: string): Promise<Workspace | null> {
  const owner = await db
    .prepare(`SELECT u.id, u.name, u.email, u.image FROM member m JOIN "user" u ON u.id = m."userId" WHERE m."organizationId" = ?1 ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, m."createdAt" LIMIT 1`)
    .bind(orgId)
    .first<{ id: string; name: string; email: string; image: string | null }>();
  return build(db, orgId, "member", owner ?? { id: "", name: "Agent", email: "", image: null }, null, appEnv());
}

/** For route handlers: the Workspace, or the Response to send back. `roles` limits who may call it. */
export async function apiWorkspace(roles?: Role[]): Promise<Workspace | Response> {
  // An API key in the header acts as its workspace. The gate only lets keys reach the routes that take them (KEY_API).
  const key = bearerKey(new Request("http://x", { headers: await headers() }));
  if (key) {
    const db = await getAuthDb();
    const owner = db ? await verifyApiKey(db, key) : null;
    if (!db || !owner) return json({ error: "This API key is not valid. It may have been revoked: make a new one in Settings → API keys." }, 401);
    const kws = await keyWorkspace(db, owner.orgId);
    if (!kws) return json({ error: "This API key's workspace no longer exists." }, 401);
    if (!can(kws.plan, "agents")) return json({ error: lockedMessage("agents"), upgrade: true }, 403);
    if (roles && !roles.includes(kws.role)) return json({ error: "An API key can't do that. Sign in as the workspace's owner or an admin." }, 403);
    return kws;
  }
  const ws = await currentWorkspace();
  if (!ws) return json({ error: "Sign in to continue." }, 401);
  if (roles && !roles.includes(ws.role)) return json({ error: "Only the workspace's owner or an admin can do that." }, 403);
  return ws;
}

/** For server pages and layouts: the Workspace, or off to /sign-in. */
export async function pageWorkspace(): Promise<Workspace> {
  const ws = await currentWorkspace();
  if (!ws) redirect("/sign-in");
  return ws;
}

export const MANAGERS: Role[] = ["owner", "admin"];

/** A refusal (plan, spend cap) as the response a route sends; null for anything else. */
export function refusal(e: unknown): Response | null {
  if (e instanceof EntitlementError) return json({ error: e.message, upgrade: true }, e.status);
  if (e instanceof SpendCapError) return json({ error: e.message }, e.status);
  return null;
}

/** What the browser may know about the workspace. No keys. */
export function workspaceView(ws: Workspace) {
  const rules = rulesFor(ws.plan);
  const a = allowance(ws.plan, !!ws.keys.platform);
  return {
    id: ws.id,
    name: ws.name,
    plan: ws.plan,
    role: ws.role,
    scansUsed: ws.scansUsed,
    scansLeft: Number.isFinite(rules.scans) ? Math.max(0, rules.scans - ws.scansUsed) : null,
    /** This month's included scans on the platform's key; null on Free and on demo data. */
    month: a.kind === "monthly" ? { used: ws.monthUsed, included: a.max, resets: resetsOn() } : null,
    /** The workspace's own DataForSEO key is connected: scans go on it once the included ones are used, unlimited. */
    ownKey: !!ws.keys.own,
    features: rules.features,
    /** Largest grid this workspace can scan now: bigger once its own key is connected. */
    maxGrid: maxGridFor(ws.plan, !!ws.keys.own || ws.keys.demo),
    /** Largest grid on the included scans (HeatmapSEO's key). */
    platformMaxGrid: rules.maxGrid,
    /** Members allowed, pending invitations included; null for no limit (a self-host). */
    seats: Number.isFinite(rules.seats) ? rules.seats : null,
    user: ws.user,
    admin: isAdminEmail(ws.user.email),
    /** Stripe is set up on this install, so checkout works. Whether plans apply at all is the plan: "selfhost" means none (plansOn). */
    billing: billingReady(billingEnv()),
    /** Custom portal domains are set up on this install (Cloudflare for SaaS). */
    portalDomains: saasReady(saasEnv()),
  };
}

export type WorkspaceView = ReturnType<typeof workspaceView>;
