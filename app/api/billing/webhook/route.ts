import { handleEvent, verifySignature } from "@/lib/server/billing";
import { billingEnv } from "@/lib/server/billing-env";
import { getDb, json } from "@/lib/server/db";
import { billingEmail } from "@/lib/server/lifecycle";
import { appEnv } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/**
 * Stripe's events. Open past the gate (no session, no site password); the
 * signature is the only way in. Answers 400 to anything unsigned so Stripe
 * shows it as failed, 500 on our errors so Stripe retries.
 */
export async function POST(request: Request) {
  const env = billingEnv();
  const payload = await request.text();
  if (!env.STRIPE_WEBHOOK_SECRET || !(await verifySignature(payload, request.headers.get("Stripe-Signature"), env.STRIPE_WEBHOOK_SECRET))) {
    return json({ error: "Bad signature" }, 400);
  }
  const db = await getDb();
  if (!db) return json({ error: "No database" }, 500);
  try {
    const event = JSON.parse(payload) as { type: string; data: { object: Record<string, unknown> } };
    const org = await handleEvent(env, db, event);
    // Pro started, payment failed, cancelled: to the workspace's owners. Never fails the webhook.
    await billingEmail(db, { ...appEnv(), ...env }, event, org);
    return json({ received: true, org });
  } catch (e) {
    console.error("[billing] webhook failed", e);
    return json({ error: "Webhook failed" }, 500);
  }
}
