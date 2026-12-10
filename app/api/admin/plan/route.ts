import { json } from "@/lib/server/db";
import { isPlan } from "@/lib/server/entitlements";
import { setPlan } from "@/lib/server/tenant";
import { apiWorkspace, isAdminEmail } from "@/lib/server/workspace";
import { crossSite } from "@/lib/server/app-settings";

export const dynamic = "force-dynamic";

/** Admins only (ADMIN_EMAILS): set a workspace's plan, `{ orgId, plan: "free" | "pro" | "lifetime" }`. Lifetime is granted only here. */
export async function POST(request: Request) {
  if (crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  if (!isAdminEmail(ws.user.email)) return json({ error: "Not found" }, 404);
  const body = (await request.json().catch(() => null)) as { orgId?: unknown; plan?: unknown } | null;
  if (typeof body?.orgId !== "string" || !isPlan(body.plan)) return json({ error: "Send { orgId, plan }" }, 400);
  return (await setPlan(ws.db, body.orgId, body.plan)) ? json({ ok: true }) : json({ error: "Not found" }, 404);
}
