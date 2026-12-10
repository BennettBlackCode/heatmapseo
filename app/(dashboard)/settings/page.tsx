import type { Metadata } from "next";
import { Settings } from "@/components/settings/settings";

export const metadata: Metadata = { title: "Setup · Settings · HeatmapSEO" };

export default function SettingsPage() {
  return <Settings tab="setup" />;
}
