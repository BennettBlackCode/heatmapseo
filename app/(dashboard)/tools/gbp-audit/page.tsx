import type { Metadata } from "next";
import { AuditList } from "@/components/gbp-audit/audit-list";

export const metadata: Metadata = { title: "GBP audit · HeatmapSEO" };

export default function AuditsPage() {
  return <AuditList />;
}
