import { dataForSeoAccount, testPlacesKey } from "@/lib/server/account";
import { crossSite, getSettingsDb, heatmapseoSecret, settingsStatus } from "@/lib/server/app-settings";
import { billingOn } from "@/lib/server/billing-env";
import { json } from "@/lib/server/db";
import { can, lockedMessage } from "@/lib/server/entitlements";
import { usableSecret } from "@/lib/server/secrets";
import { deleteSettings, sealStatement } from "@/lib/server/settings";
import { apiWorkspace, MANAGERS, reloadWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/settings/keys/[provider]">;
type Provider = "dataforseo" | "places";
const isProvider = (p: string): p is Provider => p === "dataforseo" || p === "places";

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const message = (e: unknown) => (e instanceof Error ? e.message : "The check failed.");

interface Given {
  login?: string;
  password?: string;
  key?: string;
}

async function read(request: Request): Promise<Given> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  return { login: text(body?.login, 200), password: text(body?.password, 200), key: text(body?.key, 300) };
}

/** Try a key against its provider. Returns the DataForSEO balance, since that check reads the account. */
async function check(provider: Provider, given: Given): Promise<{ balanceUsd?: number }> {
  if (provider === "dataforseo") {
    if (!given.login || !given.password) throw new Error("Enter both the login and the password.");
    return { balanceUsd: (await dataForSeoAccount(given.login, given.password)).balanceUsd };
  }
  if (!given.key) throw new Error("Enter the key.");
  await testPlacesKey(given.key);
  return {};
}

/**
 * Test a key. With credentials in the body, those are tested (before saving
 * them); with an empty body, the workspace's own saved key is. The platform's
 * key is never tested or reported here. Free for DataForSEO; one autocomplete
 * request for Google Places.
 */
export async function POST(request: Request, ctx: Ctx) {
  const { provider } = await ctx.params;
  if (!isProvider(provider)) return json({ error: "Not found" }, 404);
  if (crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace(MANAGERS);
  if (ws instanceof Response) return ws;
  const given = await read(request);
  const typed = provider === "dataforseo" ? !!(given.login || given.password) : !!given.key;
  const saved = ws.stored.values;
  const using: Given = typed ? given : provider === "dataforseo" ? { login: saved.DATAFORSEO_LOGIN, password: saved.DATAFORSEO_PASSWORD } : { key: saved.GOOGLE_PLACES_API_KEY };
  if (!typed && !(provider === "dataforseo" ? using.login && using.password : using.key)) return json({ ok: false, error: "No key is set." });
  try {
    return json({ ok: true, ...(await check(provider, using)) });
  } catch (e) {
    return json({ ok: false, error: message(e) });
  }
}

/** Save a key for this workspace, sealed with HEATMAPSEO_SECRET. It is tested first: a key that doesn't work is not stored. */
export async function PUT(request: Request, ctx: Ctx) {
  const { provider } = await ctx.params;
  if (!isProvider(provider)) return json({ error: "Not found" }, 404);
  if (crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace(MANAGERS);
  if (ws instanceof Response) return ws;
  if (!can(ws.plan, "own-keys")) return json({ error: lockedMessage("own-keys", billingOn()), upgrade: true }, 403);
  const db = await getSettingsDb();
  if (!db) return json({ error: "Saving keys needs server storage: a D1 database with its migrations applied." }, 501);
  const secret = heatmapseoSecret();
  if (!usableSecret(secret)) return json({ error: "Keys can't be saved right now: the server's HEATMAPSEO_SECRET isn't set." }, 409);

  const given = await read(request);
  let checked: { balanceUsd?: number };
  try {
    checked = await check(provider, given);
  } catch (e) {
    return json({ error: message(e) }, 422);
  }
  const now = new Date().toISOString();
  if (provider === "dataforseo") await db.batch([await sealStatement(db, ws.id, secret, "dataforseo_login", given.login!, now), await sealStatement(db, ws.id, secret, "dataforseo_password", given.password!, now)]);
  else await (await sealStatement(db, ws.id, secret, "google_places_key", given.key!, now)).run();
  return json({ ...checked, status: await settingsStatus(await reloadWorkspace(ws)) });
}

/** Forget this workspace's saved key. */
export async function DELETE(request: Request, ctx: Ctx) {
  const { provider } = await ctx.params;
  if (!isProvider(provider)) return json({ error: "Not found" }, 404);
  if (crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace(MANAGERS);
  if (ws instanceof Response) return ws;
  const db = await getSettingsDb();
  if (!db) return json({ error: "No database is configured" }, 501);
  await deleteSettings(db, ws.id, provider === "dataforseo" ? ["dataforseo_login", "dataforseo_password"] : ["google_places_key"]).run();
  return json({ status: await settingsStatus(await reloadWorkspace(ws)) });
}
