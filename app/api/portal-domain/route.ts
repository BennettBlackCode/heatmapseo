import { crossSite } from "@/lib/server/app-settings";
import { json } from "@/lib/server/db";
import { DomainInputError, getDomain, hasDomainAddon, removeDomain, saasReady, setDomain } from "@/lib/server/portal-domains";
import { saasEnv } from "@/lib/server/saas-env";
import { apiWorkspace, MANAGERS, type Workspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * The workspace's white-label portal domain (one per workspace), for the app, scripts and agents.
 * Answers `{ addon, domain, cnameTarget }`: `domain` is null until one is set, then
 * `{ hostname, status: "pending" | "active" | "error", detail, dns: { type, name, target }, base }`.
 * Client portal links move to `https://<hostname>/<link>` once it is active.
 *
 * Changing it takes a session of the owner or an admin, or an API key.
 */
async function who(request: Request, change: boolean): Promise<Workspace | Response> {
  if (change && crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  if (change && ws.sessionId && !MANAGERS.includes(ws.role)) return json({ error: "Only the workspace's owner or an admin can do that." }, 403);
  return ws;
}

async function state(ws: Workspace) {
  const env = saasEnv();
  const [addon, domain] = await Promise.all([hasDomainAddon(ws.db, ws.id), getDomain(ws.db, env, ws.id)]);
  return { addon, available: saasReady(env), domain, cnameTarget: env.CF_SAAS_CNAME_TARGET ?? null };
}

export async function GET(request: Request) {
  const ws = await who(request, false);
  if (ws instanceof Response) return ws;
  return json(await state(ws));
}

/** Set the domain: `{ hostname: "reports.youragency.com" }`. The same one again checks it now. */
export async function PUT(request: Request) {
  const ws = await who(request, true);
  if (ws instanceof Response) return ws;
  const body = (await request.json().catch(() => null)) as { hostname?: unknown } | null;
  try {
    await setDomain(ws.db, saasEnv(), ws.id, body?.hostname);
    return json(await state(ws));
  } catch (e) {
    if (e instanceof DomainInputError) return json({ error: e.message }, 400);
    console.error("[portal-domain]", e);
    return json({ error: `Couldn't set up the domain: ${e instanceof Error ? e.message : "unexpected error"}` }, 502);
  }
}

/** Remove the domain. Client links go back to the app's own domain (/share/…). */
export async function DELETE(request: Request) {
  const ws = await who(request, true);
  if (ws instanceof Response) return ws;
  await removeDomain(ws.db, saasEnv(), ws.id);
  return json(await state(ws));
}
