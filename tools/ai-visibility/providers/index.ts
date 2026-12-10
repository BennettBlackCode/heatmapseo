import type { Creds } from "@/lib/server/tenant";
import { createDataForSeoAi } from "./dataforseo";
import { mockAi } from "./mock";
import type { AiProvider } from "./provider";

/** The real provider when the workspace has DataForSEO credentials (lib/server/tenant.ts), otherwise demo data. */
export function getAiProvider(creds: Creds): AiProvider {
  return creds.dataforseo ? createDataForSeoAi(creds.dataforseo.login, creds.dataforseo.password) : mockAi;
}
