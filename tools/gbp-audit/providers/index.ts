import type { Creds } from "@/lib/server/tenant";
import type { Business } from "@/tools/geogrid/types";
import { createDataForSeoAuditProvider } from "./dataforseo";
import { createMockAuditProvider } from "./mock";
import type { AuditProvider } from "./provider";

/** A fresh provider for one audit: the real one when the workspace has DataForSEO credentials, otherwise demo data. */
export function getAuditProvider(creds: Creds, business: Business): AuditProvider {
  return creds.dataforseo ? createDataForSeoAuditProvider(creds.dataforseo.login, creds.dataforseo.password) : createMockAuditProvider(business);
}
