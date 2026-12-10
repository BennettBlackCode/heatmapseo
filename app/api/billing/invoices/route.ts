import { listInvoices, orgBilling } from "@/lib/server/billing";
import { billingEnv } from "@/lib/server/billing-env";
import { json } from "@/lib/server/db";
import { apiWorkspace, MANAGERS } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Owner or admin: the workspace's Stripe invoices, newest first. Answers `{ invoices }`. */
export async function GET() {
  const ws = await apiWorkspace(MANAGERS);
  if (ws instanceof Response) return ws;
  const billing = await orgBilling(ws.db, ws.id);
  if (!billing?.customerId) return json({ invoices: [] });
  try {
    return json({ invoices: await listInvoices(billingEnv(), billing.customerId) });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Invoices couldn't be loaded." }, 502);
  }
}
