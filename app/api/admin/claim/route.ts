import { crossSite } from "@/lib/server/app-settings";
import { json } from "@/lib/server/db";
import { claimLegacy, LEGACY_ORG, setActiveWorkspace } from "@/lib/server/tenant";
import { apiWorkspace, appEnv, isAdminEmail } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * Admins only: take ownership of everything stored before accounts existed
 * (the 'legacy' workspace) and switch to it. Works once.
 */
export async function POST(request: Request) {
  if (crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  if (!isAdminEmail(ws.user.email)) return json({ error: "Not found" }, 404);
  if (!(await claimLegacy(ws.db, ws.user.id, appEnv()))) return json({ error: "The existing data has already been claimed." }, 409);
  if (ws.sessionId) await setActiveWorkspace(ws.db, ws.sessionId, LEGACY_ORG);
  return json({ ok: true });
}
