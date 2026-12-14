import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { UpgradeOffer } from "@/components/account/upgrade-offer";
import { MANAGERS, pageWorkspace } from "@/lib/server/workspace";

export const metadata: Metadata = { title: "Upgrade · HeatmapSEO" };

/** The Pro offer, where every upgrade prompt points. Checkout is Stripe. A self-host has no plans, so it goes home. */
export default async function UpgradePage() {
  const ws = await pageWorkspace();
  if (ws.plan === "selfhost") redirect("/");
  return <UpgradeOffer plan={ws.plan} manager={MANAGERS.includes(ws.role)} />;
}
