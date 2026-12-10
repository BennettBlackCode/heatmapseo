import type { Metadata } from "next";
import { UpgradeOffer } from "@/components/account/upgrade-offer";
import { MANAGERS, pageWorkspace } from "@/lib/server/workspace";

export const metadata: Metadata = { title: "Upgrade · HeatmapSEO" };

/** The Pro offer, where every upgrade prompt points. Checkout is Stripe. */
export default async function UpgradePage() {
  const ws = await pageWorkspace();
  return <UpgradeOffer plan={ws.plan} manager={MANAGERS.includes(ws.role)} />;
}
