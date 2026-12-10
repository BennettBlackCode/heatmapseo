import { envOnly } from "@/tools/geogrid/providers";
import { siteOrigins } from "./site-origins";

/**
 * The marketing site (SITE_ORIGINS, e.g. https://heatmapseo.com) asks the app a few things with the
 * visitor's session cookie: is someone signed in (get-session), sign out, and who they are for the
 * support chat (/api/support). Only those endpoints get CORS, and only for these origins.
 * The cookie is sent because heatmapseo.com and app.heatmapseo.com are the same site (SameSite=Lax).
 */
const SITE_PATHS = new Set(["/api/auth/get-session", "/api/auth/sign-out", "/api/support"]);

/** The CORS headers for this request, or null when it isn't the site calling one of its endpoints. */
function corsHeaders(request: Request): Record<string, string> | null {
  const origin = request.headers.get("origin");
  if (!origin || !siteOrigins(envOnly("SITE_ORIGINS")).includes(origin)) return null;
  if (!SITE_PATHS.has(new URL(request.url).pathname)) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

/** Adds the site's CORS headers to a response (when they apply). */
export function withSiteCors(request: Request, response: Response): Response {
  const h = corsHeaders(request);
  if (!h) return response;
  const out = new Response(response.body, response);
  for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
  return out;
}

/** The answer to a CORS preflight from the site. */
export function sitePreflight(request: Request): Response {
  const h = corsHeaders(request);
  return new Response(null, { status: h ? 204 : 403, headers: h ?? {} });
}
