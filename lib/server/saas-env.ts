import { envOnly } from "@/tools/geogrid/providers";
import type { SaasEnv } from "./portal-domains";

/** Cloudflare for SaaS settings from the environment (process.env first, then the Worker's). */
export const saasEnv = (): SaasEnv => ({
  CF_SAAS_TOKEN: envOnly("CF_SAAS_TOKEN"),
  CF_SAAS_ZONE_ID: envOnly("CF_SAAS_ZONE_ID"),
  CF_SAAS_CNAME_TARGET: envOnly("CF_SAAS_CNAME_TARGET"),
  CF_SAAS_WORKER: envOnly("CF_SAAS_WORKER"),
});
