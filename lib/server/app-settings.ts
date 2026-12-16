/**
 * The Settings page's view of the deployment, and the helpers its routes share.
 * Nothing here returns a secret: keys leave as masks.
 */
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { envOnly } from "@/tools/geogrid/providers";
import { tools } from "@/tools/registry";
import { listApiKeys, type ApiKeyInfo } from "./api-keys";
import { getDb, type D1 } from "./db";
import { rulesFor, type Plan } from "./entitlements";
import { listConnectedApps, type ConnectedApp } from "./oauth";
import { usableSecret } from "./secrets";
import { maskKey, maskLogin } from "./settings";
import { INCLUDED, LOOKUP_TOOL, readBudget, spendSummary } from "./spend";
import type { Workspace } from "./workspace";

let ready = false;

/** The database, when it also has the settings tables (migration 0005). Null otherwise: keys stay env-only and nothing is capped. */
export async function getSettingsDb(): Promise<D1 | null> {
  const db = await getDb();
  if (!db) return null;
  if (!ready) {
    try {
      await db.prepare("SELECT 1 FROM settings LIMIT 1").first();
      await db.prepare("SELECT 1 FROM spend LIMIT 1").first();
      ready = true;
    } catch {
      console.warn("[settings] The settings tables are missing. Run: wrangler d1 migrations apply DB");
      return null;
    }
  }
  return db;
}

/** The secret that seals saved keys. Environment only, by design. */
export const heatmapseoSecret = () => envOnly("HEATMAPSEO_SECRET");

/** The Worker's own env bindings, for code that is handed an env (the scheduler). */
export function workerEnv(): Record<string, unknown> {
  try {
    return getCloudflareContext().env as unknown as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * True for a request another site made the browser send. The settings routes
 * change keys and money limits, and a browser may attach credentials to such
 * requests on its own, so they are refused.
 */
export function crossSite(request: Request) {
  if (request.headers.get("Sec-Fetch-Site") === "cross-site") return true;
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  try {
    const host = new URL(origin).host;
    return host !== new URL(request.url).host && host !== request.headers.get("Host") && host !== request.headers.get("X-Forwarded-Host");
  } catch {
    return true;
  }
}

export interface KeyStatus {
  /** Where the key in use comes from: the workspace's own, the platform's (free plan). Null when there is none. */
  source: "saved" | "platform" | null;
  /** A masked form of the key in use. Never shown for the platform's key. */
  mask: string | null;
  /** A key is saved for this workspace (in use or not). */
  saved: boolean;
  /** A saved key exists but can't be decrypted: HEATMAPSEO_SECRET is missing or has changed. */
  unreadable: boolean;
}

export interface SettingsStatus {
  /** D1 with the settings tables. Without it nothing is recorded and agents can't connect. */
  storage: boolean;
  /** HEATMAPSEO_SECRET is set and long enough, so keys can be saved from the page. */
  secret: boolean;
  plan: Plan;
  /** What scans run on right now. */
  provider: "mock" | "dataforseo";
  dataforseo: KeyStatus;
  places: KeyStatus;
  /** `locked`: why the switch can't be changed ("env" = HEATMAPSEO_PROVIDER is set, "nokeys" = there is nothing real to switch to). */
  demo: { on: boolean; locked: "env" | "nokeys" | null };
  spend: { capUsd: number | null; monthUsd: number; pendingUsd: number; tools: { tool: string; name: string; usd: number; runs: number }[] };
  apiKeys: ApiKeyInfo[];
  /** Apps connected by signing in (OAuth), like Claude and ChatGPT. */
  apps: ConnectedApp[];
}

const toolName = (id: string) => (id === LOOKUP_TOOL ? "Business lookups" : id.endsWith(INCLUDED) ? "Included scans" : (tools.find((t) => t.id === id)?.name ?? id));

/** Everything the Settings page shows for a workspace. Keys leave as masks, and the platform's key not at all. */
export async function settingsStatus(ws: Workspace): Promise<SettingsStatus> {
  const db = await getSettingsDb();
  const secret = heatmapseoSecret();
  const { stored, creds } = ws;
  // Plans without their own key show the platform's; Pro shows the platform's until it saves its own.
  const platform = !rulesFor(ws.plan).ownKey || creds.source === "platform";
  const [budget, summary, apiKeys, apps] = await Promise.all([readBudget(db, ws), spendSummary(db, ws.id), db ? listApiKeys(db, ws.id).catch(() => []) : Promise.resolve([]), db ? listConnectedApps(db, ws.id).catch(() => []) : Promise.resolve([])]);

  // On its own key, what the workspace pays DataForSEO: included scans on our key aren't its money.
  const ownTools = creds.source === "own" ? summary.tools.filter((t) => !t.tool.endsWith(INCLUDED)) : summary.tools;
  const savedLogin = stored.values.DATAFORSEO_LOGIN && stored.values.DATAFORSEO_PASSWORD ? stored.values.DATAFORSEO_LOGIN : undefined;
  const dfsUnreadable = stored.unreadable.includes("dataforseo_login") || stored.unreadable.includes("dataforseo_password");
  const dataforseo: KeyStatus = platform
    ? { source: creds.source === "platform" || (creds.source === "demo" && envOnly("DATAFORSEO_LOGIN")) ? "platform" : null, mask: null, saved: !!savedLogin || dfsUnreadable, unreadable: dfsUnreadable }
    : { source: savedLogin ? "saved" : null, mask: savedLogin ? maskLogin(savedLogin) : null, saved: !!savedLogin || dfsUnreadable, unreadable: dfsUnreadable };
  const savedPlaces = stored.values.GOOGLE_PLACES_API_KEY;
  const places: KeyStatus = { source: savedPlaces ? "saved" : envOnly("GOOGLE_PLACES_API_KEY") ? "platform" : null, mask: savedPlaces ? maskKey(savedPlaces) : null, saved: !!savedPlaces || stored.unreadable.includes("google_places_key"), unreadable: stored.unreadable.includes("google_places_key") };

  const envDemo = envOnly("HEATMAPSEO_PROVIDER") === "mock";
  const hasKeys = dataforseo.source !== null;
  return {
    storage: !!db,
    secret: usableSecret(secret),
    plan: ws.plan,
    provider: creds.dataforseo ? "dataforseo" : "mock",
    dataforseo,
    places,
    demo: { on: envDemo || stored.demo || !hasKeys, locked: envDemo ? "env" : !hasKeys ? "nokeys" : null },
    spend: { capUsd: budget.ceiling ? stored.capUsd : budget.capUsd, monthUsd: ownTools.reduce((s, t) => s + t.usd, 0), pendingUsd: budget.pendingUsd, tools: ownTools.map((t) => ({ ...t, name: toolName(t.tool) })) },
    apiKeys,
    apps,
  };
}
