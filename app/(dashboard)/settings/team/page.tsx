import type { Metadata } from "next";
import { Settings } from "@/components/settings/settings";

export const metadata: Metadata = { title: "Team · HeatmapSEO" };

export default function TeamPage() {
  return <Settings tab="team" />;
}
