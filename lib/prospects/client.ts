"use client";

/**
 * The browser side of prospect reports. Running one reuses the ordinary routes,
 * so the spend cap and the ledger apply exactly as they do for any scan or audit:
 *   1. POST /api/geogrid/scans   one queued scan per keyword (the cheap mode)
 *   2. POST /api/gbp-audit/run   optional; never retried, a retry would be billed again
 *   3. POST /api/prospects       records the report (free)
 */
import { requestAudit } from "@/lib/gbp-audit/run";
import type { AddonId } from "@/tools/gbp-audit/types";
import type { Business, GridSpec, Scan } from "@/tools/geogrid/types";
import type { Prospect, ProspectBundle } from "@/tools/prospects/types";

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) throw new Error(body?.error || `That didn't work (${res.status}).`);
  return body;
}
const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const listProspects = () => call<{ prospects: Prospect[] }>("/api/prospects").then((r) => r.prospects);
export const loadBundle = (id: string) => call<ProspectBundle & { prospect: Prospect }>(`/api/prospects/${encodeURIComponent(id)}`);
export const removeProspect = (id: string) => call(`/api/prospects/${encodeURIComponent(id)}`, { method: "DELETE" });
/** Ask the server to collect queued results now instead of at the next cron tick. */
export const collectNow = () => fetch("/api/geogrid/scans/collect", { method: "POST" }).catch(() => undefined);

export type RunStep = "scans" | "audit" | "saving";

export interface RunInput {
  business: Business;
  keywords: string[];
  grid: Omit<GridSpec, "center" | "disabled">;
  audit: { addons: AddonId[]; competitorCount: number } | null;
}

/** Run everything a report needs and record it. Returns the new report and any audit problem (the report is made without it). */
export async function runProspect(input: RunInput, onStep: (s: RunStep) => void): Promise<{ prospect: Prospect; auditError: string | null }> {
  onStep("scans");
  const grid: GridSpec = { ...input.grid, center: { lat: input.business.lat, lng: input.business.lng }, disabled: [] };
  const { scans } = await call<{ scans: Scan[] }>("/api/geogrid/scans", post({ business: input.business, keywords: input.keywords, grid, depth: 20 }));

  let auditId: string | null = null;
  let auditError: string | null = null;
  if (input.audit) {
    onStep("audit");
    try {
      const audit = await requestAudit({ business: input.business, competitorCount: input.audit.competitorCount, addons: input.audit.addons });
      auditId = audit.id;
    } catch (e) {
      auditError = e instanceof Error ? e.message : "The audit didn't finish.";
    }
  }

  onStep("saving");
  const { prospect } = await call<{ prospect: Prospect }>("/api/prospects", post({ business: input.business, keywords: scans.map((s) => s.keyword), scanIds: scans.map((s) => s.id), auditId }));
  return { prospect, auditError };
}
