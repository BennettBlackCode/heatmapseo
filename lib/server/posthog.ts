import { getCloudflareContext } from "@opennextjs/cloudflare";
import { PostHog } from "posthog-node/edge";
import { accountEvent, allowed, type Visit } from "./acquisition";

type Bindings = { HEATMAPSEO_HOSTED?: string; POSTHOG_PROJECT_TOKEN?: string; POSTHOG_HOST?: string };

/** Resolve the current request here. Better Auth itself is cached across requests. */
export function captureFor(request: Request) {
  const { env, cf, ctx } = getCloudflareContext<{ country?: string }>();
  const { HEATMAPSEO_HOSTED, POSTHOG_PROJECT_TOKEN: token, POSTHOG_HOST: host } = env as Bindings;
  if (HEATMAPSEO_HOSTED !== "true" || !token || !host || !allowed(request, cf?.country)) return;
  return (record: Visit) => {
    const client = new PostHog(token, { host, disableGeoip: true, fetchRetryCount: 1 });
    ctx.waitUntil(client.captureImmediate(record).catch(() => console.warn("[analytics] PostHog delivery failed")));
  };
}

export function recordSignup(request: Request, userId: string, method: "email" | "google") {
  captureFor(request)?.(accountEvent(request, userId, method));
}
