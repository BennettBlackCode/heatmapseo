import type { Metadata } from "next";
import { ReviewsSetup } from "@/components/reviews/setup";

export const metadata: Metadata = { title: "New reviews run · HeatmapSEO" };

export default async function NewReviewsPage(props: PageProps<"/tools/reviews/new">) {
  const { from, business } = await props.searchParams;
  return <ReviewsSetup from={typeof from === "string" ? from : undefined} business={typeof business === "string" ? business : undefined} />;
}
