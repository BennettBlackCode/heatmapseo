import type { Metadata } from "next";
import { Setup } from "@/components/ai-visibility/setup";

export const metadata: Metadata = { title: "New AI visibility check · HeatmapSEO" };

export default async function NewCheckPage(props: PageProps<"/tools/ai-visibility/new">) {
  const { from, business } = await props.searchParams;
  return <Setup from={typeof from === "string" ? from : undefined} business={typeof business === "string" ? business : undefined} />;
}
