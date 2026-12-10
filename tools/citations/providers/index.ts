import type { Creds } from "@/lib/server/tenant";
import { createDataForSeoCitations } from "./dataforseo";
import { mockCitations } from "./mock";
import type { CitationProvider } from "./provider";

/** The real provider when the workspace has DataForSEO credentials (lib/server/tenant.ts), otherwise demo data. */
export function getCitationProvider(creds: Creds): CitationProvider {
  return creds.dataforseo ? createDataForSeoCitations(creds.dataforseo.login, creds.dataforseo.password) : mockCitations;
}
