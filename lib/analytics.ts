/**
 * Google Analytics, for counting sign-ups. Off unless GOOGLE_ANALYTICS_ID is set (lib/server/analytics.ts).
 *
 * Only the sign-up pages load it. Workspaces, client portals and share links never do, and leaving the sign-up
 * page turns it off, so nothing a customer opens afterwards in the same tab is counted.
 *
 * Addresses are cut to their path and campaign tags before the tag loads. Google's page_location, page_referrer and
 * ignore_referrer settings don't do it: the automatic page view still sends the real ones (checked 2026-12-15).
 */

type Gtag = (...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Gtag;
  }
}

/** Where analytics cookies need consent first: the EEA, the UK and Switzerland. Google gets cookieless counts there. */
const CONSENT_REGIONS = "AT BE BG HR CY CZ DK EE FI FR DE GR HU IS IE IT LV LI LT LU MT NL NO PL PT RO SK SI ES SE GB CH".split(" ");

const CAMPAIGN = /^(?:utm_[a-z_]+|gclid|gbraid|wbraid)$/;

/** An address without its query, except campaign tags: "/sign-up?email=…&utm_source=x" → "/sign-up?utm_source=x". */
export function cleanAddress(href: string): string {
  if (!URL.canParse(href)) return "";
  const url = new URL(href);
  const kept = new URLSearchParams([...url.searchParams].filter(([name]) => CAMPAIGN.test(name)));
  return `${url.origin}${url.pathname}${kept.size ? `?${kept}` : ""}`;
}

const setOff = (id: string, off: boolean) => {
  (window as unknown as Record<string, boolean>)[`ga-disable-${id}`] = off;
};

/**
 * Load the tag and count this page. Returns false on a local address, where nothing is counted.
 * `returning`: back from Google's sign-in, so Google isn't credited as the site that sent this visitor.
 */
export function startAnalytics(id: string, { returning = false, onBlocked }: { returning?: boolean; onBlocked?: () => void } = {}): boolean {
  if (/^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname)) return false;
  setOff(id, false);
  if (window.gtag) return true;
  const address = cleanAddress(window.location.href);
  // With no state of its own, Next.js keeps its router on the new address too.
  if (address !== window.location.href) window.history.replaceState(null, "", address);
  const from = returning ? "" : cleanAddress(document.referrer);
  Object.defineProperty(document, "referrer", { configurable: true, get: () => from });
  if (!returning && location.origin === "https://app.heatmapseo.com" && location.pathname === "/sign-up") {
    try {
      const entry = new URLSearchParams({ event: "$pageview", path: "/sign-up", ref: from ? new URL(from).hostname : "" });
      const params = new URL(address).searchParams;
      for (const key of ["utm_source", "utm_medium", "utm_campaign"]) {
        const value = params.get(key);
        if (value) entry.set(key, value.slice(0, 80));
      }
      navigator.sendBeacon("/api/acquisition", entry);
    } catch { /* Blocking analytics must never interrupt sign-up. */ }
  }
  const layer = (window.dataLayer ??= []);
  window.gtag = function () {
    // gtag.js only reads `arguments` objects, not arrays.
    // eslint-disable-next-line prefer-rest-params
    layer.push(arguments);
  };
  const ads = { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" };
  window.gtag("consent", "default", { ...ads, analytics_storage: "granted" });
  window.gtag("consent", "default", { ...ads, analytics_storage: "denied", region: CONSENT_REGIONS });
  window.gtag("js", new Date());
  window.gtag("config", id, { allow_google_signals: false, allow_ad_personalization_signals: false });
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  if (onBlocked) script.onerror = onBlocked;
  document.head.appendChild(script);
  return true;
}

/** Stop counting in this tab. The script stays loaded, but sends nothing. */
export const stopAnalytics = (id: string) => setOff(id, true);

/** A new account. `done` runs once Google has it, or after 1.5 seconds. */
export function countSignUp(method: "email" | "google", done?: () => void) {
  window.gtag?.("event", "sign_up", { method, ...(done ? { event_callback: done, event_timeout: 1500 } : {}) });
}
