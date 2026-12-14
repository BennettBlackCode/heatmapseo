import { billingOn } from "@/lib/server/billing-env";
import { json } from "@/lib/server/db";
import { createProspect, listProspects, ProspectInputError } from "@/lib/server/prospects";
import { getProspectDb, NO_PROSPECTS_DB } from "@/lib/server/prospects-db";
import { can, lockedMessage } from "@/lib/server/entitlements";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Every prospect report, newest first. */
export async function GET() {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const db = await getProspectDb();
  if (!db) return json({ error: NO_PROSPECTS_DB }, 501);
  return json({ prospects: await listProspects(db, ws.id) });
}

/**
 * Record a report for scans already started with POST /api/geogrid/scans (and an
 * audit already run with POST /api/gbp-audit/run). Free: the spending happened there.
 */
export async function POST(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  if (!can(ws.plan, "prospects")) return json({ error: lockedMessage("prospects", billingOn()), upgrade: true }, 403);
  const db = await getProspectDb();
  if (!db) return json({ error: NO_PROSPECTS_DB }, 501);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return json({ error: "Body must be JSON" }, 400);
  try {
    return json({ prospect: await createProspect(db, ws.id, body) });
  } catch (e) {
    if (e instanceof ProspectInputError) return json({ error: e.message }, 400);
    throw e;
  }
}
