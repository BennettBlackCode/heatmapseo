import type { Metadata } from "next";
import { Setup } from "@/components/geogrid/setup";

export const metadata: Metadata = { title: "New scan · HeatmapSEO" };

export default async function NewScanPage(props: PageProps<"/tools/geogrid/new">) {
  const { from, business, q } = await props.searchParams;
  return <Setup from={typeof from === "string" ? from : undefined} business={typeof business === "string" ? business : undefined} query={typeof q === "string" ? q.slice(0, 300) : undefined} />;
}
