import type { Metadata } from "next";
import { ProspectView } from "@/components/prospects/report-view";

export const metadata: Metadata = { title: "Prospect report · HeatmapSEO" };

export default async function ProspectPage(props: PageProps<"/tools/prospects/[id]">) {
  const { id } = await props.params;
  return <ProspectView id={id} />;
}
