import type { Metadata } from "next";
import { ScanList } from "@/components/geogrid/scan-list";

export const metadata: Metadata = { title: "Scans · HeatmapSEO" };

export default function ScansPage() {
  return <ScanList />;
}
