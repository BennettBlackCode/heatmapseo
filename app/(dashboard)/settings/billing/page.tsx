import type { Metadata } from "next";
import { Settings } from "@/components/settings/settings";

export const metadata: Metadata = { title: "Billing · Settings · HeatmapSEO" };

export default function BillingPage() {
  return <Settings tab="billing" />;
}
