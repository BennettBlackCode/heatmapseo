import type { Metadata } from "next";
import { ScanView } from "@/components/geogrid/scan-view";

export const metadata: Metadata = { title: "Scan · HeatmapSEO" };

export default async function ScanPage(props: PageProps<"/tools/geogrid/[id]">) {
  const { id } = await props.params;
  return <ScanView initialId={id} />;
}
