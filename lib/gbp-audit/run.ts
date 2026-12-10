"use client";

import { isAuditLike, type Audit, type GbpAuditInput } from "@/tools/gbp-audit/types";
import { auditStore } from "./store";

/**
 * Run an audit on the server and put the result in the store. One request, one
 * audit: it is never retried here, because a retry would be billed again.
 */
export async function requestAudit(input: GbpAuditInput): Promise<Audit> {
  const res = await fetch("/api/gbp-audit/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  const body = (await res.json().catch(() => null)) as { audit?: unknown; stored?: boolean; error?: string } | null;
  if (!res.ok || !isAuditLike(body?.audit)) throw new Error(body?.error || `The audit didn't finish (${res.status}).`);
  await auditStore.add(body.audit, !!body.stored);
  return body.audit;
}
