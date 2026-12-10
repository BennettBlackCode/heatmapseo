"use client";

import Link from "next/link";
import { AuditPreview, EmptyState } from "@/components/ui/empty-state";
import { PageHead, pageCta } from "@/components/ui/page-head";
import { useMemo } from "react";
import { Plus } from "@phosphor-icons/react";
import { Delta } from "@/components/geogrid/metrics";
import { focusRing } from "@/components/ui/controls";
import { historyOf, useAudits } from "@/lib/gbp-audit/store";
import { areaOf, fmtDate, fmtDateYear } from "@/lib/geogrid/format";
import type { AuditSummary } from "@/tools/gbp-audit/types";
import { ScoreRing } from "./report";
import { CardSkeleton } from "@/components/ui/skeleton";

function AuditCard({ audit, history }: { audit: AuditSummary; history: AuditSummary[] }) {
  const prev = history.length > 1 ? history[history.length - 2] : null;
  const facts: [string, React.ReactNode][] = [
    ["Competitors", audit.rivalScore ?? "–"],
    ["Gaps", audit.fixes],
    ["Audits", history.length],
  ];
  return (
    <Link href={`/tools/gbp-audit/${audit.id}`} className={`group flex items-center gap-[18px] rounded-card border border-border bg-surface p-[18px] transition-[border-color,box-shadow] hover:border-icon hover:shadow-card ${focusRing}`}>
      <ScoreRing score={audit.score} size={96} stroke={10} />
      <div className="flex min-w-0 flex-1 flex-col self-stretch">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-nav font-semibold">{audit.business.name}</h3>
            <p className="truncate text-small text-fg-muted">{[audit.business.category, areaOf(audit.business.address)].filter(Boolean).join(" · ")}</p>
          </div>
          {prev && <Delta value={audit.score - prev.score} whole since={fmtDate(prev.createdAt)} />}
        </div>
        <dl className="mt-auto grid grid-cols-3 gap-2 pt-3">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-caption font-medium text-fg-muted">{k}</dt>
              <dd className="font-mono text-title leading-6 font-medium whitespace-nowrap">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-2 text-caption font-medium">{fmtDateYear(audit.createdAt)}</div>
      </div>
    </Link>
  );
}

export function AuditList() {
  const { audits, loaded, storage } = useAudits();

  // One card per business, showing its newest audit.
  const groups = useMemo(() => {
    const seen = new Map<string, AuditSummary>();
    for (const a of audits) if (!seen.has(a.business.id)) seen.set(a.business.id, a);
    return [...seen.values()].map((audit) => ({ audit, history: historyOf(audits, audit.business.id) }));
  }, [audits]);

  return (
    <>
      <PageHead title="GBP audit">
        {groups.length > 0 && (
          <Link href="/tools/gbp-audit/new" className={pageCta}>
            <Plus weight="bold" className="size-4" /> New audit
          </Link>
        )}
      </PageHead>

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {!loaded && Array.from({ length: 4 }, (_, i) => <CardSkeleton key={i} rows={2} />)}
        {groups.map(({ audit, history }) => (
          <AuditCard key={audit.id} audit={audit} history={history} />
        ))}
      </div>

      {loaded && !groups.length && <EmptyState title="Audit a Google Business Profile" text="Score a profile against its top competitors and get a list of fixes." action={{ label: "New audit", href: "/tools/gbp-audit/new" }} preview={<AuditPreview />} />}
      {loaded && storage === "browser" && groups.some((g) => !g.audit.id.startsWith("demo-")) && <p className="mt-6 text-caption font-medium">Audits are stored in this browser.</p>}
    </>
  );
}
