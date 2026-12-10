import { getCloudflareContext } from "@opennextjs/cloudflare";
import { runScheduler, type SchedulerEnv } from "./scheduler";

/** One scheduler tick now, so points go out (or results come in) without waiting for the cron. Ticks never overlap. */
export async function nudgeScheduler() {
  try {
    return await runScheduler({ ...(getCloudflareContext().env as unknown as SchedulerEnv), SCHEDULER_SUBREQUESTS: "30" });
  } catch (e) {
    console.warn("[scheduler] nudge", e);
    return null; // the cron tick will do it
  }
}
