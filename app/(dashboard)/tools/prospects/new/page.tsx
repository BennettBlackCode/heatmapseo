import type { Metadata } from "next";
import { ProspectSetup } from "@/components/prospects/setup";

export const metadata: Metadata = { title: "New prospect report · HeatmapSEO" };

export default function NewProspectPage() {
  return <ProspectSetup />;
}
