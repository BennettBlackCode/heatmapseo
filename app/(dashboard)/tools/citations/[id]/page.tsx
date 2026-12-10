import type { Metadata } from "next";
import { CitationView } from "@/components/citations/run-view";

export const metadata: Metadata = { title: "Citations · HeatmapSEO" };

export default async function CitationPage(props: PageProps<"/tools/citations/[id]">) {
  const { id } = await props.params;
  return <CitationView id={id} />;
}
