/**
 * Who may reach the app. Decided in the Worker entry (custom-worker.ts) before
 * Next.js sees the request.
 *
 *   /share/<token>, /api/share/<token>   open, read-only: the route serves that one record
 *   /share/<token>/heatmap.png           open, read-only: that shared scan's heatmap image
 *   /favicon.ico, /privacy, /terms       open
 *   /api/billing/webhook (POST)          open: Stripe's events, checked by signature in the route
 *   /mcp                                 an API key, never a session: `Authorization: Bearer hs_…`
 *                                        (or the older ol_…, or `?key=`). Only a key of the right
 *                                        shape gets through here; the route then looks it up
 *                                        (app/mcp/route.ts) and turns away any it doesn't know.
 *                                        An OAuth access token (`Bearer hso_…`) works the same way.
 *                                        A POST with no credentials at all gets through too, and the
 *                                        route answers it only for the handshake and the tool list.
 *   /api/clients…, /api/portal-domain,   a session cookie, or an API key in the header
 *   /api/geogrid/scans/<id>/heatmap.png  (`Authorization: Bearer hs_…`, never `?key=`): the REST API
 *                                        for clients and their portals, and a scan's heatmap image.
 *                                        The route looks the key up (lib/server/workspace.ts apiWorkspace).
 *   /sign-in, /sign-up, password reset,  open (after SITE_PASSWORD, when one is set): the way in
 *   invitations, /api/auth/*
 *   /.well-known/oauth-…, and            open, even with SITE_PASSWORD: an MCP client's server calls
 *   /api/auth/oauth2/token|register|     these, with no browser and no cookie. The provider checks
 *   revoke                               each request itself (lib/server/auth.ts)
 *   /robots.txt                          answered by the Worker itself, before any of this (robotsTxt)
 *   everything else                      a session cookie, or off to /sign-in (pages) / 401 (API).
 *                                        The cookie's presence is checked here; every route and
 *                                        page then validates the session itself
 *                                        (lib/server/workspace.ts), so this is a first fence only.
 *
 * SITE_PASSWORD is optional: when set, HTTP basic auth is required in front of
 * everything but share links, favicon and /mcp, so a dev site can stay locked
 * during the move to accounts.
 *
 * No Next.js imports, so it can be tested on its own (tests/gate.test.ts).
 */
import { KEY_SHAPE, keyFromRequest } from "./api-keys";
import { accessTokenFromRequest, PROTECTED_RESOURCE_PATH } from "./oauth";

export const MCP_PATH = "/mcp";
export const WEBHOOK_PATH = "/api/billing/webhook";
/** REST routes an API key opens as well as a session: clients, their portals, the portal domain, and a scan's heatmap image. */
export const KEY_API = /^\/api\/(?:clients(?:\/|$)|portal-domain\/?$|geogrid\/scans\/[A-Za-z0-9_-]{1,64}\/heatmap\.png$)/;

/** An API key in the Authorization header (never the URL, for the REST API). */
export function bearerKey(request: Request): string | null {
  const key = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
  return key && KEY_SHAPE.test(key) ? key : null;
}

const PUBLIC = /^\/(?:api\/share|share)\/[A-Za-z0-9_-]{32}$|^\/share\/[A-Za-z0-9_-]{32}\/heatmap\.png$|^\/favicon\.ico$|^\/(?:privacy|terms)\/?$|^\/api\/email\/unsubscribe$/;
/** Open pages with nothing private on them: privacy, terms, and the signed unsubscribe link. */
const LEGAL = /^\/(?:privacy|terms)\/?$|^\/api\/email\/unsubscribe$/;

/** The way in: open to anyone (behind SITE_PASSWORD when it is set). */
const AUTH_PATHS = /^\/(?:sign-in|sign-up|forgot-password|reset-password)\/?$|^\/accept-invite\/[A-Za-z0-9_-]{1,64}\/?$|^\/api\/auth(?:\/|$)|^\/_next\/|^\/skills\//;

/** What an MCP client's own server calls to connect: discovery, and the token endpoints. No cookie is read, so any origin may ask. */
export const OAUTH_OPEN = /^\/\.well-known\/oauth-(?:protected-resource|authorization-server)(?:\/[a-z/]{1,40})?$|^\/api\/auth\/oauth2\/(?:token|register|revoke)$/;

/** Better Auth's session cookie (cookiePrefix "heatmapseo"), plain or with the __Secure- prefix it gets on https. */
const SESSION_COOKIE = /(?:^|;\s*)(?:__Secure-)?heatmapseo\.session_token=[^;\s]/;

/** Browser-based MCP clients call from another origin. Access is by key, never by cookie, so any origin may ask. */
export const MCP_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version, WWW-Authenticate",
  "Access-Control-Max-Age": "86400",
} as const;

/** Whether a request carries any credentials: an Authorization header of any kind, or `?key=`. */
export const carriesCredentials = (request: Request) => request.headers.has("Authorization") || new URL(request.url).searchParams.has("key");

/**
 * 401 for /mcp, as a JSON-RPC error so MCP clients show the reason. With `request`, it also says where to sign in
 * (RFC 9728), which is what makes Claude or ChatGPT open the sign-in page.
 */
export function mcpUnauthorized(request: Request | null, message = "Sign in to HeatmapSEO to use its tools, or send an API key (Settings → API keys) as: Authorization: Bearer <key>") {
  const signIn = request ? `, resource_metadata="${new URL(request.url).origin}${PROTECTED_RESOURCE_PATH}/mcp"${request.headers.has("Authorization") ? ', error="invalid_token"' : ""}` : "";
  return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message }, id: null }), {
    status: 401,
    headers: { "Content-Type": "application/json", "WWW-Authenticate": `Bearer realm="HeatmapSEO MCP"${signIn}`, "Cache-Control": "no-store", ...MCP_CORS },
  });
}

function basicAuthorized(request: Request, password: string): boolean {
  const header = request.headers.get("Authorization") ?? "";
  if (!header.startsWith("Basic ")) return false;
  let decoded = "";
  try {
    decoded = atob(header.slice(6));
  } catch {
    return false;
  }
  const given = decoded.slice(decoded.indexOf(":") + 1);
  // Constant-time compare.
  if (given.length !== password.length) return false;
  let diff = 0;
  for (let i = 0; i < password.length; i++) diff |= given.charCodeAt(i) ^ password.charCodeAt(i);
  return diff === 0;
}

/** Set by the Worker entry on requests that came in on an agency's portal domain; stripped from all others. */
export const PORTAL_HOST_HEADER = "x-hs-portal-host";

const TOKEN_PATH = /^\/(?:share\/)?([A-Za-z0-9_-]{32})\/?$/;
const TOKEN_IMAGE_PATH = /^\/(?:share\/)?([A-Za-z0-9_-]{32})\/heatmap\.png$/;
const API_TOKEN_PATH = /^\/api\/share\/[A-Za-z0-9_-]{32}$/;

const notFoundPage = () =>
  new Response("<!doctype html><meta charset=utf-8><meta name=robots content=noindex><title>Not found</title><p style=\"font:16px system-ui;margin:20vh auto;max-width:28rem;text-align:center;color:#555\">This page doesn't exist. Check the link you were sent.</p>", {
    status: 404,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
  });

/**
 * The app's own hosts, when portal domains are switched on: Cloudflare for SaaS is set up
 * (CF_SAAS_ZONE_ID) and the app's address is known (BETTER_AUTH_URL). Otherwise null, and every
 * host serves the whole app, so an install without portal domains (a self-host on its own domain)
 * never turns into a portal-only site.
 */
export function portalAppHosts(env: { BETTER_AUTH_URL?: unknown; CF_SAAS_ZONE_ID?: unknown }): string[] | null {
  if (typeof env.CF_SAAS_ZONE_ID !== "string" || !env.CF_SAAS_ZONE_ID.trim() || typeof env.BETTER_AUTH_URL !== "string") return null;
  try {
    return [new URL(env.BETTER_AUTH_URL.trim()).hostname.toLowerCase()];
  } catch {
    return null;
  }
}

/**
 * A request on an agency's white-label portal domain (any host that isn't the app's):
 * only client portals are served there. `/<link>` and `/share/<link>` become the share
 * page, `/<link>/heatmap.png` and `/share/<link>/heatmap.png` its heatmap image,
 * `/api/share/<link>` and Next's own files pass, and everything else is a 404.
 * Returns the request to serve (tagged with PORTAL_HOST_HEADER), a 404, or null when
 * the host is the app's own.
 */
export function portalHostRequest(request: Request, appHosts: string[]): Request | Response | null {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  if (onAppHost(host, appHosts)) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  const token = TOKEN_PATH.exec(url.pathname)?.[1];
  const image = TOKEN_IMAGE_PATH.exec(url.pathname)?.[1];
  const path = token ? `/share/${token}` : image ? `/share/${image}/heatmap.png` : API_TOKEN_PATH.test(url.pathname) || url.pathname.startsWith("/_next/") || url.pathname === "/favicon.ico" ? url.pathname : null;
  if (!path) return notFoundPage();
  const headers = new Headers(request.headers);
  headers.set(PORTAL_HOST_HEADER, host);
  headers.delete("Cookie"); // Nothing on a portal domain signs in.
  return new Request(new URL(path + url.search, url.origin), { method: request.method, headers, redirect: "manual" });
}

const onAppHost = (host: string, appHosts: string[]) => appHosts.includes(host) || host.endsWith(".workers.dev") || host === "localhost" || host === "127.0.0.1";

/**
 * The app is all behind sign-in, so crawlers are kept out of it. The pages anyone can open stay
 * fetchable, so a search engine can read their noindex (next.config.ts, app/layout.tsx) and drop any
 * copy it holds. A blocked URL can still be listed bare, and a share link's URL is its key.
 */
const APP_ROBOTS = `# HeatmapSEO is a signed-in app with nothing for search engines.
# Pages anyone can open stay fetchable so crawlers can see that they are noindex.
User-agent: *
Allow: /sign-in
Allow: /sign-up
Allow: /forgot-password
Allow: /reset-password
Allow: /accept-invite/
Allow: /share/
Allow: /privacy
Allow: /terms
Allow: /skills/
Disallow: /
`;

/** An agency's portal domain serves only share links, at /<link> as well as /share/<link>, and every page is noindex. */
const PORTAL_ROBOTS = `# This domain serves client reports, and every page here is noindex.
User-agent: *
Allow: /
`;

/**
 * /robots.txt for any host, answered by the Worker before the gate and portal routing: APP_ROBOTS on the
 * app, PORTAL_ROBOTS on an agency's portal domain. Null for any other request.
 */
export function robotsTxt(request: Request, appHosts: string[] | null): Response | null {
  const url = new URL(request.url);
  if (url.pathname !== "/robots.txt" || (request.method !== "GET" && request.method !== "HEAD")) return null;
  const portal = appHosts !== null && !onAppHost(url.hostname.toLowerCase(), appHosts);
  return new Response(request.method === "HEAD" ? null : portal ? PORTAL_ROBOTS : APP_ROBOTS, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600", "X-Robots-Tag": "noindex" },
  });
}

/** Which door the request came through, or the response that turns it away. */
export type Door = "share" | "favicon" | "legal" | "webhook" | "mcp" | "api" | "auth" | "site";

export const hasSessionCookie = (request: Request) => SESSION_COOKIE.test(request.headers.get("Cookie") ?? "");

export function gate(request: Request, sitePassword: string): Door | Response {
  const url = new URL(request.url);
  const path = url.pathname;

  if ((request.method === "GET" || request.method === "HEAD") && PUBLIC.test(path)) return path === "/favicon.ico" ? "favicon" : LEGAL.test(path) ? "legal" : "share";

  // Stripe's events: signed, never a session or the site password. The route checks the signature.
  if (path === WEBHOOK_PATH && request.method === "POST") return "webhook";

  if (path === MCP_PATH) {
    // A preflight carries no credentials by design; it only learns the CORS headers.
    if (request.method === "OPTIONS") return "mcp";
    // A POST with no credentials at all may still list the tools: the route answers only the handshake and the
    // lists (KEYLESS_METHODS in lib/server/mcp/server.ts) and gives everything else this same 401.
    return keyFromRequest(request) || accessTokenFromRequest(request) || (request.method === "POST" && !carriesCredentials(request)) ? "mcp" : mcpUnauthorized(request);
  }

  if (OAUTH_OPEN.test(path)) return "auth";

  // The REST API with a key: like /mcp, the key is the credential, not the site password.
  if (KEY_API.test(path) && bearerKey(request)) return "api";

  if (sitePassword && !basicAuthorized(request, sitePassword)) {
    return new Response("Password required", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="HeatmapSEO", charset="UTF-8"', "Cache-Control": "no-store" },
    });
  }

  if (path === "/api/acquisition" && request.method === "POST") return "auth";
  if (AUTH_PATHS.test(path)) return "auth";

  if (!hasSessionCookie(request)) {
    if (path.startsWith("/api/")) return Response.json({ error: "Sign in to continue." }, { status: 401, headers: { "Cache-Control": "no-store" } });
    const next = path === "/" ? "" : `?next=${encodeURIComponent(path + url.search)}`;
    return new Response(null, { status: 302, headers: { Location: `/sign-in${next}`, "Cache-Control": "no-store" } });
  }
  return "site";
}
