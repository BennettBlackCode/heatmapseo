import type { Metadata } from "next";
import { ProspectList } from "@/components/prospects/prospect-list";

export const metadata: Metadata = { title: "Prospects · HeatmapSEO" };

export default function ProspectsPage() {
  return <ProspectList />;
}
