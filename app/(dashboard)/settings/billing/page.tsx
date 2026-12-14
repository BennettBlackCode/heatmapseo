import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Settings } from "@/components/settings/settings";
import { pageWorkspace } from "@/lib/server/workspace";

export const metadata: Metadata = { title: "Billing · Settings · HeatmapSEO" };

/** Plan, add-ons and invoices. A self-host has no plans or billing, so it goes to Settings. */
export default async function BillingPage() {
  if ((await pageWorkspace()).plan === "selfhost") redirect("/settings");
  return <Settings tab="billing" />;
}
