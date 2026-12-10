import type { Metadata } from "next";
import { RunList } from "@/components/ai-visibility/run-list";

export const metadata: Metadata = { title: "AI visibility · HeatmapSEO" };

export default function AiVisibilityPage() {
  return <RunList />;
}
