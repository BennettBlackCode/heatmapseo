import { crossSite } from "@/lib/server/app-settings";
import { createPortal, orgBilling } from "@/lib/server/billing";
import { billingEnv } from "@/lib/server/billing-env";
import { json } from "@/lib/server/db";
import { apiWorkspace, MANAGERS } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** Owner or admin: open Stripe's billing portal (card, invoices, cancel). Answers `{ url }`. */
export async function POST(request: Request) {
  if (crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace(MANAGERS);
  if (ws instanceof Response) return ws;
  const billing = await orgBilling(ws.db, ws.id);
  if (!billing?.customerId) return json({ error: "This workspace has no billing yet." }, 404);
  try {
    return json({ url: await createPortal(billingEnv(), billing.customerId, `${new URL(request.url).origin}/settings`) });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "The billing portal couldn't open." }, 502);
  }
}
