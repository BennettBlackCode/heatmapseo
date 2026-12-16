/**
 * Signing in to the MCP server with OAuth, for clients like Claude and ChatGPT that send a person to
 * a sign-in page instead of asking for an API key.
 *
 * Better Auth's OAuth provider plugin is the authorization server (configured in ./auth.ts, served
 * under /api/auth/oauth2/*). This file is everything around it: finding it (/.well-known/…), checking
 * the access tokens it issued, and the list of connected apps in Settings.
 *
 * A token stands for one person in one workspace (its "referenceId"), chosen on /connect. It is checked
 * against the database on every call, so it stops working the moment the app is disconnected, or the
 * person is no longer an owner or admin there: the same people who may create an API key.
 *
 * No Next.js and no Better Auth imports: the Worker entry uses this too.
 */
import type { D1 } from "./d1";
import { sha256Hex } from "./secrets";

/** The one thing an app may ask for: to use this workspace's tools. `offline_access` lets it stay connected. */
export const OAUTH_SCOPES = ["mcp", "offline_access"] as const;
export const TOKEN_PREFIX = "hso_";
export const REFRESH_PREFIX = "hsr_";
/** "hso_" + the 32 letters the plugin generates. Anything else is turned away before the database is asked. */
export const TOKEN_SHAPE = /^hso_[A-Za-z]{32}$/;

export const PROTECTED_RESOURCE_PATH = "/.well-known/oauth-protected-resource";
export const AUTH_SERVER_PATH = "/.well-known/oauth-authorization-server";

/** The app's own address: BETTER_AUTH_URL, or wherever this request came in. */
export function appOrigin(baseUrl: string | undefined, fallback: string): string {
  try {
    return new URL(baseUrl?.trim() || fallback).origin;
  } catch {
    return new URL(fallback).origin;
  }
}

/** What a token is for (RFC 8707): the MCP server's exact address. */
export const mcpResource = (origin: string) => `${origin}/mcp`;

/** RFC 9728: tells a client which authorization server guards /mcp. */
export const protectedResource = (origin: string) => ({
  resource: mcpResource(origin),
  authorization_servers: [`${origin}/api/auth`],
  scopes_supported: [...OAUTH_SCOPES],
  bearer_methods_supported: ["header"],
  resource_name: "HeatmapSEO",
});

/** How a plugin-stored token is hashed, here and in ./auth.ts. */
export const hashToken = (token: string) => sha256Hex(token);

/** The OAuth access token a request carries, in the header only. */
export function accessTokenFromRequest(request: Request): string | null {
  const token = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
  return token && TOKEN_SHAPE.test(token) ? token : null;
}

export interface Grant {
  userId: string;
  orgId: string;
  clientId: string;
}

/**
 * Who a token stands for, when it is good: not expired or revoked, its app not disabled, issued for this
 * MCP server (`resource`), and its person still an owner or admin of the workspace. Null otherwise.
 */
export async function verifyAccessToken(db: D1, token: string | null, resource: string, now = new Date().toISOString()): Promise<Grant | null> {
  if (!token || !TOKEN_SHAPE.test(token)) return null;
  const row = await db
    .prepare(
      `SELECT t."userId", t."referenceId", t."clientId", t.resources, t.scopes FROM "oauthAccessToken" t
       JOIN "oauthClient" c ON c."clientId" = t."clientId" AND coalesce(c.disabled, 0) = 0
       JOIN member m ON m."userId" = t."userId" AND m."organizationId" = t."referenceId" AND m.role IN ('owner', 'admin')
       WHERE t.token = ?1 AND t.revoked IS NULL AND t."expiresAt" > ?2`,
    )
    .bind(await hashToken(token.slice(TOKEN_PREFIX.length)), now)
    .first<{ userId: string; referenceId: string; clientId: string; resources: string | null; scopes: string }>();
  if (!row || !list(row.scopes).includes("mcp")) return null;
  // A client that named no resource got a token with none. This server issues tokens for nothing but its own /mcp.
  const audience = list(row.resources);
  if (audience.length && !audience.includes(resource)) return null;
  return { userId: row.userId, orgId: row.referenceId, clientId: row.clientId };
}

function list(value: string | null): string[] {
  try {
    const v: unknown = JSON.parse(value ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/* ───────────── The connect page ───────────── */

export interface ClientView {
  name: string;
  /** Where the person is sent afterwards. The name is the app's own claim; this is what can be trusted. */
  host: string;
}

/** The app asking to connect, for /connect. Null when it isn't registered, or the address isn't one of its own. */
export async function clientView(db: D1, clientId: string, redirectUri: string): Promise<ClientView | null> {
  const row = await db.prepare(`SELECT name FROM "oauthClient" WHERE "clientId" = ?1 AND coalesce(disabled, 0) = 0`).bind(clientId).first<{ name: string | null }>();
  if (!row) return null;
  try {
    const url = new URL(redirectUri);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    const host = local ? "this computer" : url.host || `the ${url.protocol.replace(":", "")} app`;
    return { name: row.name?.trim().slice(0, 60) || host, host };
  } catch {
    return null;
  }
}

/**
 * The provider sends someone who isn't signed in to /sign-in with its signed request in the query. This is
 * where they go once they are: the same request, asked again. It survives Google and the confirmation email,
 * which only carry a path. Null when the query isn't an OAuth request.
 */
export function resumeAuthorize(query: Record<string, string | string[] | undefined>): string | null {
  if (!query.sig || !query.client_id || !query.response_type) return null;
  const out = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    // The signature and its bookkeeping are made again; a prompt to sign in has just been answered.
    if (name === "sig" || name === "exp" || name === "prompt" || name.startsWith("ba_")) continue;
    for (const v of Array.isArray(value) ? value : [value]) if (v !== undefined) out.append(name, v);
  }
  return `/api/auth/oauth2/authorize?${out}`;
}

/* ───────────── Connected apps ───────────── */

export interface ConnectedApp {
  id: string;
  name: string;
  /** Who connected it. */
  by: string;
  connectedAt: string;
}

/** The apps that can act as this workspace now: a consent with a token that still works, or can be refreshed. */
export async function listConnectedApps(db: D1, orgId: string, now = new Date().toISOString()): Promise<ConnectedApp[]> {
  const live = (table: string) => `EXISTS (SELECT 1 FROM "${table}" t WHERE t."clientId" = k."clientId" AND t."userId" = k."userId" AND t."referenceId" = k."referenceId" AND t.revoked IS NULL AND t."expiresAt" > ?2)`;
  const { results } = await db
    .prepare(
      `SELECT k.id, c.name, u.email, k."updatedAt" AS at FROM "oauthConsent" k
       JOIN "oauthClient" c ON c."clientId" = k."clientId"
       JOIN "user" u ON u.id = k."userId"
       WHERE k."referenceId" = ?1 AND (${live("oauthRefreshToken")} OR ${live("oauthAccessToken")})
       ORDER BY k."updatedAt" DESC`,
    )
    .bind(orgId, now)
    .all<{ id: string; name: string | null; email: string; at: string }>();
  return results.map((r) => ({ id: r.id, name: r.name?.trim().slice(0, 60) || "App", by: r.email, connectedAt: r.at }));
}

/** Disconnects an app: its tokens stop working at once, and it has to ask again. False when it isn't this workspace's. */
export async function disconnectApp(db: D1, orgId: string, id: string): Promise<boolean> {
  const row = await db.prepare(`SELECT "clientId", "userId" FROM "oauthConsent" WHERE id = ?1 AND "referenceId" = ?2`).bind(id, orgId).first<{ clientId: string; userId: string }>();
  if (!row) return false;
  const of = `WHERE "clientId" = ?1 AND "userId" = ?2 AND "referenceId" = ?3`;
  await db.batch(["oauthAccessToken", "oauthRefreshToken", "oauthConsent"].map((t) => db.prepare(`DELETE FROM "${t}" ${of}`).bind(row.clientId, row.userId, orgId)));
  return true;
}

/** Ends every app connection a person made, in every workspace. For a password reset, which ends their sessions too. */
export async function disconnectUser(db: D1, userId: string) {
  await db.batch(["oauthAccessToken", "oauthRefreshToken", "oauthConsent"].map((t) => db.prepare(`DELETE FROM "${t}" WHERE "userId" = ?1`).bind(userId)));
}

const DAY = 24 * 3600_000;

/** Clears tokens past their end, and apps that registered but hold no connection after 90 days. Anyone may register one. */
export async function purgeOAuth(db: D1, now = Date.now()) {
  const before = (ms: number) => new Date(now - ms).toISOString();
  await db.batch([
    db.prepare(`DELETE FROM "oauthAccessToken" WHERE "expiresAt" < ?1`).bind(before(DAY)),
    db.prepare(`DELETE FROM "oauthRefreshToken" WHERE "expiresAt" < ?1`).bind(before(DAY)),
    db.prepare(`DELETE FROM "oauthClient" WHERE "createdAt" < ?1 AND NOT EXISTS (SELECT 1 FROM "oauthRefreshToken" t WHERE t."clientId" = "oauthClient"."clientId") AND NOT EXISTS (SELECT 1 FROM "oauthAccessToken" t WHERE t."clientId" = "oauthClient"."clientId")`).bind(before(90 * DAY)),
  ]);
}
