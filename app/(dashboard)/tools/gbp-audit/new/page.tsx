import type { Metadata } from "next";
import { AuditSetup } from "@/components/gbp-audit/audit-setup";

export const metadata: Metadata = { title: "New audit · HeatmapSEO" };

export default async function NewAuditPage(props: PageProps<"/tools/gbp-audit/new">) {
  const { from, business } = await props.searchParams;
  return <AuditSetup from={typeof from === "string" ? from : undefined} business={typeof business === "string" ? business : undefined} />;
}
