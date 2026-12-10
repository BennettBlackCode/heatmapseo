import type { Metadata } from "next";
import { Settings } from "@/components/settings/settings";

export const metadata: Metadata = { title: "API keys · Settings · HeatmapSEO" };

export default function ApiKeysPage() {
  return <Settings tab="api-keys" />;
}
