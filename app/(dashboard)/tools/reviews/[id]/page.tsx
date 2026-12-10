import type { Metadata } from "next";
import { RunView } from "@/components/reviews/run-view";

export const metadata: Metadata = { title: "Reviews · HeatmapSEO" };

export default async function ReviewRunPage(props: PageProps<"/tools/reviews/[id]">) {
  const { id } = await props.params;
  return <RunView id={id} />;
}
