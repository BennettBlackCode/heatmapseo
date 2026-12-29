/**
 * One short-lived visit across the marketing site and sign-up. The cookie only goes
 * to the app host, never to white-label domains. It has no authentication value.
 * First touch lives on the first $pageview, joined to sign_up by $session_id.
 */
const COOKIE = "__Host-hm_visit";
const NO_TRACKING = new Set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IS IE IT LV LI LT LU MT NL NO PL PT RO SK SI ES SE GB CH XX T1".split(" "));
const SITE = ["https://heatmapseo.com", "https://www.heatmapseo.com"];
const APP = "https://app.heatmapseo.com";
const SESSION = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export type Visit = { distinctId: string; event: "$pageview" | "sign_up_click" | "sign_up"; properties: Record<string, string | boolean> };

export function allowed(request: Request, country?: string) {
  const h = request.headers;
  return new URL(request.url).origin === APP && !!country && /^[A-Z]{2}$/.test(country) && !NO_TRACKING.has(country)
    && h.get("DNT") !== "1" && h.get("Sec-GPC") !== "1" && !/bot\b|crawler|spider|HeadlessChrome|preview|Uptizm/i.test(h.get("user-agent") || "");
}

function session(request: Request) {
  const value = request.headers.get("cookie")?.split(/;\s*/).find((part) => part.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
  return value && SESSION.test(value) ? value : crypto.randomUUID();
}

function visit(request: Request, event: Visit["event"]): Visit {
  const distinctId = session(request);
  const ua = request.headers.get("user-agent") || "";
  const properties: Visit["properties"] = { $process_person_profile: false, $session_id: distinctId };
  // A browser identifier does not imply the agent referred this visitor.
  const agent = /\b(Claude-Agent|Claude-User|ChatGPT-User|ChatGPT-Atlas|Perplexity-User)\b/i.exec(ua);
  if (agent) properties.agent_browser = agent[1];
  return { distinctId, event, properties };
}

/** Only public, known page types. No raw URLs, link text, ad click IDs, form data or referrer paths. */
export function publicEvent(request: Request, body: string) {
  const origin = request.headers.get("origin") || "";
  const data = new URLSearchParams(body);
  const path = data.get("path") || "";
  const event = data.get("event");
  if (origin === APP) {
    if (path !== "/sign-up" || event !== "$pageview") return;
  } else if (!SITE.includes(origin) || !/^\/(?:docs\/|local-rank-tracker\/|blog\/(?:[a-z0-9-]{1,120}\/)?)?$/.test(path)) return;
  if (event !== "$pageview" && event !== "sign_up_click") return;
  const record = visit(request, event);
  const p = record.properties;
  p.$current_url = origin + path;
  p.$host = new URL(origin).hostname;
  p.$pathname = path;
  const ref = data.get("ref") || "";
  if (/^[a-z0-9.-]{1,200}$/i.test(ref) && !/(^|\.)heatmapseo\.com$|^accounts\.google\.com$/i.test(ref)) {
    p.$referring_domain = ref.toLowerCase();
    p.$referrer = "https://" + p.$referring_domain + "/";
  }
  for (const key of ["utm_source", "utm_medium", "utm_campaign"]) {
    const value = data.get(key);
    if (value && /^[a-z0-9 _.-]{1,80}$/i.test(value)) p[key] = value;
  }
  const cookie = `${COOKIE}=${record.distinctId}; Path=/; Max-Age=1800; HttpOnly; Secure; SameSite=Lax`;
  return { record, cookie };
}

/** Only the database's user creation hook can emit this, never a button click or a reload. */
export function accountEvent(request: Request, accountId: string, method: "email" | "google") {
  const record = visit(request, "sign_up");
  record.properties.method = method;
  record.properties.account_id = accountId;
  return record;
}
