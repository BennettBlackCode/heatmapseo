import { crossSite } from "@/lib/server/app-settings";
import { billingReady, createCheckout, createPortal, orgBilling, PAYING } from "@/lib/server/billing";
import { billingEnv } from "@/lib/server/billing-env";
import { json } from "@/lib/server/db";
import { apiWorkspace, MANAGERS } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * Owner or admin: get onto Pro.
 *   No subscription yet   Stripe checkout; answers `{ url }` to send the browser to.
 *   Already paying        the billing portal; answers `{ url }`.
 */
export async function POST(request: Request) {
  if (crossSite(request)) return json({ error: "Cross-site request refused" }, 403);
  const ws = await apiWorkspace(MANAGERS);
  if (ws instanceof Response) return ws;
  const env = billingEnv();
  if (!billingReady(env)) return json({ error: "Billing isn't set up on this install. An admin can set the plan in Admin." }, 503);
  const billing = await orgBilling(ws.db, ws.id);
  if (!billing) return json({ error: "Workspace not found" }, 404);
  if (billing.plan === "lifetime") return json({ error: "This workspace is on Lifetime. Everything is already unlocked." }, 409);
  const origin = new URL(request.url).origin;
  try {
    const paying = !!(billing.customerId && billing.subscriptionId && billing.status && PAYING.has(billing.status));
    if (paying) return json({ url: await createPortal(env, billing.customerId!, `${origin}/settings`) });
    return json({ url: await createCheckout(env, { orgId: ws.id, email: ws.user.email, customerId: billing.customerId, origin }) });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Checkout couldn't start." }, 502);
  }
}
