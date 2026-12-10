import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { D1 } from "./db";

let ready = false;

/** The database, or null when there is none or migration 0010 hasn't been applied. */
export async function getReviewsDb(): Promise<D1 | null> {
  let db: D1 | undefined;
  try {
    db = (getCloudflareContext().env as unknown as { DB?: D1 }).DB;
  } catch {
    return null;
  }
  if (!db) return null;
  if (!ready) {
    try {
      await db.prepare("SELECT 1 FROM review_runs LIMIT 1").first();
      ready = true;
    } catch {
      console.warn("[reviews] D1 is bound but the review_runs table is missing. Run: wrangler d1 migrations apply DB");
      return null;
    }
  }
  return db;
}
