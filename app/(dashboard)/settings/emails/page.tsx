import type { Metadata } from "next";
import { Settings } from "@/components/settings/settings";

export const metadata: Metadata = { title: "Emails · Settings · HeatmapSEO" };

export default function EmailsPage() {
  return <Settings tab="emails" />;
}
