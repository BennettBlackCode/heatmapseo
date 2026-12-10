import type { Metadata } from "next";
import { AuditView } from "@/components/gbp-audit/audit-view";

export const metadata: Metadata = { title: "Audit · HeatmapSEO" };

export default async function AuditPage(props: PageProps<"/tools/gbp-audit/[id]">) {
  const { id } = await props.params;
  return <AuditView id={id} />;
}
