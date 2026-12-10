import type { Metadata } from "next";
import { CitationList } from "@/components/citations/run-list";

export const metadata: Metadata = { title: "Citations · HeatmapSEO" };

export default function CitationsPage() {
  return <CitationList />;
}
