import { crossSite } from "@/lib/server/app-settings";
import { AddonError, setDomainAddon } from "@/lib/server/billing";
import { billingEnv } from "@/lib/server/billing-env";
import { json } from "@/lib/server/db";
import { removeDomain } from "@/lib/server/portal-domains";
import { saasEnv } from "@/lib/server/saas-env";
import { apiWorkspace, MANAGERS } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * Owner or admin: the White-label portal add-on ($20/mo). `{ on: true }` adds it to the
 * Pro subscription and bills for the rest of the month now; `{ on: false }` takes it off
 * (credited on the next bill) and removes the workspace's custom domain. Answers `{ on }`.
 */
export async function POST(request: Request) {
  if (crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace(MANAGERS);
  if (ws instanceof Response) return ws;
  const body = (await request.json().catch(() => null)) as { on?: unknown } | null;
  if (typeof body?.on !== "boolean") return json({ error: "Send { on: true } or { on: false }." }, 400);
  try {
    const on = await setDomainAddon(billingEnv(), ws.db, ws.id, body.on);
    if (!on) await removeDomain(ws.db, saasEnv(), ws.id).catch((e) => console.warn("[addon] remove domain", e));
    return json({ on });
  } catch (e) {
    if (e instanceof AddonError) return json({ error: e.message }, 409);
    return json({ error: e instanceof Error ? e.message : "That didn't work." }, 502);
  }
}
