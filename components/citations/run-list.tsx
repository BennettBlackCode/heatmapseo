"use client";

import Link from "next/link";
import { CitationsPreview, EmptyState } from "@/components/ui/empty-state";
import { PageHead, pageCta } from "@/components/ui/page-head";
import { useMemo } from "react";
import { CircleNotch, Plus } from "@phosphor-icons/react";
import { ScoreRing } from "@/components/gbp-audit/report";
import { Delta } from "@/components/geogrid/metrics";
import { focusRing } from "@/components/ui/controls";
import { CardSkeleton } from "@/components/ui/skeleton";
import { historyOf, useCitationRuns } from "@/lib/citations/client";
import { areaOf, fmtDate, fmtDateYear } from "@/lib/geogrid/format";
import type { CitationSummary } from "@/tools/citations/types";
import { Notice } from "./run-view";

function RunCard({ run, history }: { run: CitationSummary; history: CitationSummary[] }) {
  const done = history.filter((r) => r.status !== "running");
  const prev = done.length > 1 && run.status !== "running" ? done[done.length - 2] : null;
  const running = run.status === "running";
  const facts: [string, React.ReactNode][] = [
    ["Live", running ? "–" : `${run.live}/${run.checked}`],
    ["To fix", running ? "–" : run.toFix],
    ["Checks", history.length],
  ];
  return (
    <Link href={`/tools/citations/${run.id}`} className={`group flex items-center gap-[18px] rounded-card border border-border bg-surface p-[18px] transition-[border-color,box-shadow] hover:border-icon hover:shadow-card ${focusRing}`}>
      {running ? (
        <span className="grid size-24 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
          <CircleNotch weight="bold" className="size-7 animate-spin motion-reduce:animate-none" aria-label="Running" />
        </span>
      ) : (
        <ScoreRing score={run.score} size={96} stroke={10} />
      )}
      <div className="flex min-w-0 flex-1 flex-col self-stretch">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-nav font-semibold">{run.business.name}</h3>
            <p className="truncate text-small">{[run.business.category, areaOf(run.business.address)].filter(Boolean).join(" · ")}</p>
          </div>
          {prev && <Delta value={run.score - prev.score} whole since={fmtDate(prev.createdAt)} />}
        </div>
        <dl className="mt-auto grid grid-cols-3 gap-2 pt-3">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-caption font-medium">{k}</dt>
              <dd className={`font-mono text-title leading-6 font-medium whitespace-nowrap ${k === "To fix" && typeof v === "number" && v > 0 ? "text-bad" : ""}`}>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-2 text-caption font-medium">{fmtDateYear(run.createdAt)}</div>
      </div>
    </Link>
  );
}

export function CitationList() {
  const { runs, loaded, error } = useCitationRuns();

  // One card per business, showing its newest check.
  const groups = useMemo(() => {
    const seen = new Map<string, CitationSummary>();
    for (const r of runs) if (!seen.has(r.business.id)) seen.set(r.business.id, r);
    return [...seen.values()].map((run) => ({ run, history: historyOf(runs, run.business.id) }));
  }, [runs]);

  if (loaded && error && !runs.length) return <Notice title="Citations need the database">{error}</Notice>;

  return (
    <>
      <PageHead title="Citations">
        {groups.length > 0 && (
          <Link href="/tools/citations/new" className={pageCta}>
            <Plus weight="bold" className="size-4" /> New check
          </Link>
        )}
      </PageHead>

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {!loaded && Array.from({ length: 4 }, (_, i) => <CardSkeleton key={i} rows={2} />)}
        {groups.map(({ run, history }) => (
          <RunCard key={run.id} run={run} history={history} />
        ))}
      </div>

      {loaded && !groups.length && <EmptyState title="Check a business's listings" text="Find the sites where its name, address or phone is missing or wrong." action={{ label: "New check", href: "/tools/citations/new" }} preview={<CitationsPreview />} />}
    </>
  );
}
