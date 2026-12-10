import type { Metadata } from "next";
import { RunView } from "@/components/ai-visibility/run-view";

export const metadata: Metadata = { title: "AI visibility check · HeatmapSEO" };

export default async function CheckPage(props: PageProps<"/tools/ai-visibility/[id]">) {
  const { id } = await props.params;
  return <RunView key={id} id={id} />;
}
