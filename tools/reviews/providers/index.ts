import type { Creds } from "@/lib/server/tenant";
import { createDataForSeoReviews } from "./dataforseo";
import { mockReviewsProvider } from "./mock";
import type { ReviewsProvider } from "./provider";

/** The real provider when the workspace has DataForSEO credentials (lib/server/tenant.ts), otherwise demo data. */
export function getReviewsProvider(creds: Creds): ReviewsProvider {
  return creds.dataforseo ? createDataForSeoReviews(creds.dataforseo.login, creds.dataforseo.password) : mockReviewsProvider;
}
