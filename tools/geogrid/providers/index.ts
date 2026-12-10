import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { Creds } from "../../../lib/server/tenant";
import { createDataForSeoProvider } from "./dataforseo";
import { mockProvider } from "./mock-provider";
import type { RankProvider } from "./provider";

/**
 * A setting by its environment name. Reads process.env first (Node, Docker,
 * Workers), then the Cloudflare env bindings, which is where .dev.vars lands
 * under `next dev`.
 */
export function envOnly(name: string): string | undefined {
  const value = read(name);
  // Before the rename these were OPENLOCAL_*: an install that still sets the old name keeps working.
  return value ?? (name.startsWith("HEATMAPSEO_") ? read(`OPENLOCAL_${name.slice(11)}`) : undefined);
}

function read(name: string): string | undefined {
  const fromProcess = process.env[name]?.trim();
  if (fromProcess) return fromProcess;
  try {
    const env = getCloudflareContext().env as unknown as Record<string, string | undefined>;
    const value = env[name];
    return typeof value === "string" ? value.trim() || undefined : undefined;
  } catch {
    return undefined;
  }
}

/** The real provider when the workspace has DataForSEO credentials (its own, or the platform's on the free plan), otherwise demo data. */
export function getProvider(creds: Creds): RankProvider {
  return creds.dataforseo ? createDataForSeoProvider(creds.dataforseo.login, creds.dataforseo.password) : mockProvider;
}
