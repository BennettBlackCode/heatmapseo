import { getSettingsDb } from "@/lib/server/app-settings";
import { json } from "@/lib/server/db";
import { capMessage, INCLUDED, readBudget, spendByDay } from "@/lib/server/spend";
import { apiWorkspace } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * "Would a run needing up to `?need=` dollars fit under the workspace's monthly cap?"
 *
 * A courtesy for setup screens, so a scan that can't finish is refused before
 * it starts. The cap itself is enforced where the money is spent (the rank and
 * audit routes, the scheduler, the MCP tools), not here.
 */
export async function GET(request: Request) {
  const ws = await apiWorkspace();
  if (ws instanceof Response) return ws;
  const url = new URL(request.url);
  const need = Number(url.searchParams.get("need"));
  const db = await getSettingsDb();
  // `?days=1`: also this month's spend per day and tool, for the Overview chart.
  const [budget, all] = await Promise.all([readBudget(db, ws), url.searchParams.get("days") ? spendByDay(db, ws.id) : Promise.resolve(undefined)]);
  // On its own key, only what the workspace pays: included scans on our key are left out.
  const days = ws.creds.source === "own" ? all?.filter((d) => !d.tool.endsWith(INCLUDED)) : all;
  const error = capMessage(budget, Number.isFinite(need) && need > 0 ? need : 0);
  // The free plan's platform ceiling is internal: it isn't shown as a cap.
  return json({ ok: !error, error, ledger: budget.ledger, capUsd: budget.ceiling ? null : budget.capUsd, monthUsd: budget.spentUsd, pendingUsd: budget.pendingUsd, days });
}
