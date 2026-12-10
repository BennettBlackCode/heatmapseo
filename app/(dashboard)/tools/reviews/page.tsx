import type { Metadata } from "next";
import { RunList } from "@/components/reviews/run-list";

export const metadata: Metadata = { title: "Reviews · HeatmapSEO" };

export default function ReviewsPage() {
  return <RunList />;
}
