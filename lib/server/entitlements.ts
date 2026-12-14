/**
 * What each plan may do. The one place the rules live: routes, the MCP
 * endpoint, the scheduler and the UI all ask here.
 *
 *   free      3 scans in total, on the platform's own DataForSEO key; grids up
 *             to 9×9; no repeating scans; one seat; share links carry a
 *             "Made with HeatmapSEO" badge; every other tool shows an upgrade
 *             prompt.
 *   pro       $39 a month, the one plan checkout sells. Every tool, white
 *             label, up to 5 seats, repeating scans. 300 scans a month on the
 *             platform's key with grids up to 9×9; then unlimited (fair use)
 *             on the workspace's own DataForSEO key once one is connected,
 *             with grids up to 21×21.
 *   lifetime  The same as Pro, granted by hand (early buyers, the legacy
 *             workspace). Never sold by checkout and never changed by billing.
 *   selfhost  An install without billing (no Stripe) has no plans at all, so
 *             every workspace on it reads as this one (tenant.ts loadOrg):
 *             every tool, any number of seats and repeating scans, no badge,
 *             grids up to 21×21 and Instant scans on the install's own
 *             DataForSEO key, and nothing counted. Never stored or sold. Only
 *             a workspace's own monthly spend cap still applies.
 *
 * Included scans are counted in 9×9 scans (SCAN_POINTS points). They reset at
 * the start of each calendar month (UTC) and don't roll over. Standard scans
 * use them first; once they're used, or for a grid bigger than 9×9, a
 * workspace with its own key runs on that key, uncounted (tenant.ts
 * claimScan). Instant scans cost about 3× and run on the own key only.
 *
 * A hidden monthly ceiling on platform spend stops any workspace on the
 * platform's key from running up its bill through lookups or retried points.
 *
 * Plans stored as "starter" or "agency" (the two plans of early December
 * 2026) read as Pro: toPlan.
 *
 * Enforced on the server where money is spent or things are created. The UI
 * only mirrors it.
 *
 * No Next.js imports: tests and the cron scheduler load this.
 */
export type Plan = "free" | "pro" | "lifetime" | "selfhost";

/** The plan checkout sells. */
export type PaidPlan = "pro";

/** The plans a workspace can be set to (selfhost isn't one: it comes from the install). */
export const PLANS: readonly Plan[] = ["free", "pro", "lifetime"];

export const isPlan = (v: unknown): v is Plan => v === "free" || v === "pro" || v === "lifetime";

/** A stored plan as a Plan: the old Starter and Agency are Pro, anything unknown is Free. */
export const toPlan = (v: unknown): Plan => (v === "starter" || v === "agency" ? "pro" : isPlan(v) ? v : "free");

/** Things a plan can be locked out of. */
export type Feature = "geogrid" | "schedules" | "gbp-audit" | "ai-visibility" | "citations" | "reviews" | "prospects" | "agents" | "branding" | "team" | "own-keys";

export interface PlanRules {
  name: string;
  /** "$39/mo", or null for plans checkout doesn't sell. */
  price: string | null;
  /** Members, counting pending invitations. */
  seats: number;
  /** Scans in the life of the workspace (Free); Infinity for none. */
  scans: number;
  /** Scans a month on the platform's key, in 9×9 scans; 0 for none. */
  included: number;
  /** Largest grid on the platform's key, points across. */
  maxGrid: number;
  /** Largest grid on the workspace's own key (when the plan allows one). */
  ownKeyMaxGrid: number;
  /** Active repeating scans. */
  schedules: number;
  /** Share links show "Made with HeatmapSEO". */
  badge: boolean;
  /** May run on the platform's DataForSEO key. */
  platformKey: boolean;
  /** May connect its own DataForSEO key, which then replaces the platform's. */
  ownKey: boolean;
  /** Hidden monthly ceiling on platform spend (USD) while on the platform's key, or null. */
  platformCapUsd: number | null;
  features: readonly Feature[];
}

const PRO: Omit<PlanRules, "name" | "price"> = {
  seats: 5,
  scans: Infinity,
  included: 300,
  maxGrid: 9,
  ownKeyMaxGrid: 21,
  schedules: 100,
  badge: false,
  platformKey: true,
  ownKey: true,
  platformCapUsd: 25,
  features: ["geogrid", "schedules", "gbp-audit", "ai-visibility", "citations", "reviews", "prospects", "agents", "branding", "team", "own-keys"],
};

export const RULES: Record<Plan, PlanRules> = {
  free: { name: "Free", price: null, seats: 1, scans: 3, included: 0, maxGrid: 9, ownKeyMaxGrid: 9, schedules: 0, badge: true, platformKey: true, ownKey: false, platformCapUsd: 1, features: ["geogrid"] },
  pro: { name: "Pro", price: "$39/mo", ...PRO },
  lifetime: { name: "Lifetime", price: null, ...PRO },
  selfhost: { ...PRO, name: "Self-hosted", price: null, seats: Infinity, included: 0, maxGrid: 21, schedules: Infinity, platformCapUsd: null },
};

export const PRO_PRICE = RULES.pro.price!;

/** Any plan that has paid (or been given) something. */
export const isPaid = (plan: Plan) => plan !== "free";

/** On a Stripe subscription (not Free, not Lifetime). */
export const subscribed = (plan: Plan) => plan === "pro";

export const rulesFor = (plan: Plan) => RULES[plan] ?? RULES.free;
export const can = (plan: Plan, feature: Feature) => rulesFor(plan).features.includes(feature);

/** Largest grid a scan may use: bigger on the workspace's own key. */
export const maxGridFor = (plan: Plan, ownKey: boolean) => {
  const r = rulesFor(plan);
  return ownKey && r.ownKey ? r.ownKeyMaxGrid : r.maxGrid;
};

/**
 * Instant scans cost about 3× Standard, so on a plan they only run on a workspace's own key.
 * A self-host's key is its own money, so there they run on it too.
 */
export const instantAllowed = (plan: Plan, ownKey: boolean) => ownKey || plan === "selfhost";

export const INSTANT_NEEDS_OWN_KEY = "Instant scans run on your own DataForSEO key. Pick Standard: it uses your plan's included scans, and results arrive in a few minutes.";

/** Points in one counted scan: a 9×9 grid. */
export const SCAN_POINTS = 81;

/** How many included scans a grid of `points` points counts as: 9×9 or smaller is 1. Bigger grids run on the own key, uncounted. */
export const scanUnits = (points: number) => Math.max(1, Math.ceil(points / SCAN_POINTS));

/** "Jan 1": when this month's included scans start again. */
export function resetsOn(now = Date.now()) {
  const d = new Date(now);
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  return next.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/**
 * Which count a scan comes out of: Free's lifetime scans, a paid plan's
 * monthly included scans while it runs on the platform's key, or nothing
 * (its own key, demo data, or a self-host).
 */
export type Allowance = { kind: "lifetime" | "monthly"; max: number } | { kind: "none" };

export function allowance(plan: Plan, onPlatform: boolean): Allowance {
  const r = rulesFor(plan);
  if (!onPlatform || plan === "selfhost") return { kind: "none" };
  if (Number.isFinite(r.scans)) return { kind: "lifetime", max: r.scans };
  return { kind: "monthly", max: r.included };
}

const FEATURE_NAME: Record<Feature, string> = {
  geogrid: "Geo-grid scans",
  schedules: "Repeating scans",
  "gbp-audit": "The GBP audit",
  "ai-visibility": "AI visibility",
  citations: "Citations",
  reviews: "Reviews",
  prospects: "Prospect reports",
  agents: "Agents (MCP)",
  branding: "White label",
  team: "Team members",
  "own-keys": "Unlimited scans on your own DataForSEO key",
};

export const featureName = (f: Feature) => FEATURE_NAME[f];

const SINGULAR: readonly Feature[] = ["gbp-audit", "branding", "own-keys", "ai-visibility"];

export const lockedMessage = (f: Feature) => {
  const one = SINGULAR.includes(f);
  return `${FEATURE_NAME[f]} ${one ? "is" : "are"} on the Pro plan. Upgrade for ${PRO_PRICE} to unlock ${one ? "it" : "them"}.`;
};

/** Thrown when a plan doesn't allow something. Routes answer 403 with `upgrade: true`. */
export class EntitlementError extends Error {
  readonly status = 403;
  readonly upgrade = true;
  constructor(message: string) {
    super(message);
    this.name = "EntitlementError";
  }
}

/** Throws EntitlementError when the plan lacks `feature`. */
export function assertFeature(plan: Plan, feature: Feature) {
  if (!can(plan, feature)) throw new EntitlementError(lockedMessage(feature));
}

export interface ScanAsk {
  /** Points across. */
  gridSize: number;
  /** Included scans this request counts as: scanUnits(points) × keywords. 0 for demo data. */
  units: number;
  /** Repeats on a schedule. */
  repeats?: boolean;
  /** Used so far from the count this scan comes out of (allowance): Free's lifetime scans or this month's. */
  used: number;
  /** Runs on the platform's key. Scans on the workspace's own key aren't counted. Default true. */
  onPlatform?: boolean;
  /** The workspace has its own DataForSEO key connected (or runs on demo data): bigger grids allowed. */
  ownKey?: boolean;
  now?: number;
}

const plural = (n: number, word = "scan") => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Why a scan can't start on this plan, or null when it can. Demo data is never limited: callers skip this for it. */
export function scanRefusal(plan: Plan, ask: ScanAsk): string | null {
  const r = rulesFor(plan);
  const max = maxGridFor(plan, !!ask.ownKey);
  if (ask.gridSize > max) {
    if (!r.ownKey) return `Free scans grids up to ${max}×${max}. Upgrade to Pro for ${PRO_PRICE} for 9×9 grids, or bigger on your own key.`;
    if (max < r.ownKeyMaxGrid) return `Grids bigger than ${max}×${max} run on your own DataForSEO key. Connect it in Settings for grids up to ${r.ownKeyMaxGrid}×${r.ownKeyMaxGrid}.`;
    return `Grids go up to ${max}×${max}.`;
  }
  if (ask.repeats && !can(plan, "schedules")) return lockedMessage("schedules");
  const a = allowance(plan, ask.onPlatform ?? true);
  if (a.kind === "none" || ask.used + ask.units <= a.max) return null;
  const left = Math.max(0, a.max - ask.used);
  if (a.kind === "lifetime") {
    return left
      ? `${plural(left, "free scan")} left, and this makes ${ask.units}. Pick fewer keywords, or upgrade to Pro for ${PRO_PRICE} for 300 scans a month.`
      : `You've used your ${a.max} free scans. Upgrade to Pro for ${PRO_PRICE} for 300 scans a month.`;
  }
  const resets = `They start again on ${resetsOn(ask.now)}.`;
  const way = "Connect your own DataForSEO key in Settings for unlimited scans.";
  return left ? `${plural(left)} left this month, and this needs ${ask.units}. ${way} ${resets}` : `You've used this month's ${a.max} included scans. ${way} ${resets}`;
}

/** Why another repeating scan can't be added, or null. `active` is how many are on now. */
export function scheduleRefusal(plan: Plan, active: number): string | null {
  if (!can(plan, "schedules")) return lockedMessage("schedules");
  const max = rulesFor(plan).schedules;
  return active >= max ? `That's the fair-use limit of ${max} active repeating scans. Pause or delete one first.` : null;
}

/** Why another person can't be invited or join, or null. Pending invitations hold a seat. */
export function seatRefusal(plan: Plan, members: number, pending: number): string | null {
  const seats = rulesFor(plan).seats;
  if (members + pending < seats) return null;
  if (seats <= 1) return lockedMessage("team");
  return `All ${seats} seats are taken (pending invitations count). Remove someone or cancel an invitation first.`;
}

/**
 * The spend ceiling that applies: the workspace's own cap, or the plan's platform ceiling (only while it runs on the platform's key), whichever is lower.
 * `ceilingUsd` replaces the plan's ceiling for one workspace (set by an admin; Infinity lifts it).
 */
export function effectiveCap(plan: Plan, ownCapUsd: number | null, ceilingUsd?: number | null, onPlatform = true): number | null {
  const planCeiling = onPlatform ? rulesFor(plan).platformCapUsd : null;
  const ceiling = planCeiling === null ? null : ceilingUsd === undefined || ceilingUsd === null ? planCeiling : Number.isFinite(ceilingUsd) ? ceilingUsd : null;
  if (ceiling === null) return ownCapUsd;
  return ownCapUsd === null ? ceiling : Math.min(ownCapUsd, ceiling);
}
