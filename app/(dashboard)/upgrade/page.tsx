import type { Metadata } from "next";
import { UpgradeOffer } from "@/components/account/upgrade-offer";
import { billingReady } from "@/lib/server/billing";
import { billingEnv } from "@/lib/server/billing-env";
import { isAdminEmail, MANAGERS, pageWorkspace } from "@/lib/server/workspace";

export const metadata: Metadata = { title: "Upgrade · HeatmapSEO" };

/** The Pro offer, where every upgrade prompt points. Checkout is Stripe; without Stripe (a self-host) it says how plans are set instead. */
export default async function UpgradePage() {
  const ws = await pageWorkspace();
  return <UpgradeOffer plan={ws.plan} manager={MANAGERS.includes(ws.role)} billing={billingReady(billingEnv())} admin={isAdminEmail(ws.user.email)} />;
}
