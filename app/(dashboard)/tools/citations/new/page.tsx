import type { Metadata } from "next";
import { CitationSetup } from "@/components/citations/setup";

export const metadata: Metadata = { title: "New citation check · HeatmapSEO" };

export default async function NewCitationPage(props: PageProps<"/tools/citations/new">) {
  const { from, business } = await props.searchParams;
  return <CitationSetup from={typeof from === "string" ? from : undefined} business={typeof business === "string" ? business : undefined} />;
}
