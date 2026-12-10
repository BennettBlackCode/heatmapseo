import type { Metadata } from "next";
import { Settings } from "@/components/settings/settings";

export const metadata: Metadata = { title: "Whitelabel · Settings · HeatmapSEO" };

export default function WhitelabelPage() {
  return <Settings tab="whitelabel" />;
}
