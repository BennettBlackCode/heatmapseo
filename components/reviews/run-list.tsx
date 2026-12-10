"use client";

import Link from "next/link";
import { ReviewsPreview, EmptyState } from "@/components/ui/empty-state";
import { PageHead, pageCta } from "@/components/ui/page-head";
import { useMemo } from "react";
import { CircleNotch, Plus } from "@phosphor-icons/react";
import { focusRing } from "@/components/ui/controls";
import { CardSkeleton } from "@/components/ui/skeleton";
import { useRuns } from "@/lib/reviews/client";
import { areaOf, fmtDateYear } from "@/lib/geogrid/format";
import type { RunSummary } from "@/tools/reviews/types";
import { Notice } from "./parts";
import { fmtPace } from "./report";

/** A business's runs, oldest first. */
export const historyOf = (runs: RunSummary[], businessId: string) => runs.filter((r) => r.business.id === businessId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

function RunCard({ run, history }: { run: RunSummary; history: RunSummary[] }) {
  const running = run.status === "running";
  const prev = history.length > 1 ? history[history.length - 2] : null;
  const change = prev?.velocity != null && run.velocity != null ? run.velocity - prev.velocity : null;
  const facts: [string, React.ReactNode][] = [
    ["Fastest rival", run.rivalVelocity === null ? "–" : `${fmtPace(run.rivalVelocity)}/mo`],
    ["Place", run.place === null ? "–" : `${run.place} of ${run.businesses}`],
    ["Runs", history.length],
  ];
  return (
    <Link href={`/tools/reviews/${run.id}`} className={`group flex gap-[18px] rounded-card border border-border bg-surface p-[18px] transition-[border-color,box-shadow] hover:border-icon hover:shadow-card ${focusRing}`}>
      <div className="grid size-[104px] shrink-0 place-items-center rounded-inset bg-surface-2">
        {running ? (
          <CircleNotch weight="bold" className="size-7 animate-spin text-accent motion-reduce:animate-none" aria-label="Running" />
        ) : (
          <div className="text-center">
            <div className="font-mono text-[34px] leading-9 font-semibold tracking-[-.03em]">{fmtPace(run.velocity)}</div>
            <div className="mt-0.5 text-caption font-medium">per month</div>
            {change !== null && Math.abs(change) >= 0.1 && (
              <div className={`font-mono text-caption font-semibold ${change > 0 ? "text-good" : "text-bad"}`}>
                {change > 0 ? "▲" : "▼"}
                {fmtPace(Math.abs(change))}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-nav font-semibold">{run.business.name}</h3>
            <p className="truncate text-small text-fg-muted">{[run.business.category, areaOf(run.business.address)].filter(Boolean).join(" · ")}</p>
          </div>
          {running && (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent-soft px-2 py-0.5 text-micro font-semibold text-accent">
              Running{" "}
              <span className="font-mono font-medium">
                {run.done}/{run.businesses}
              </span>
            </span>
          )}
          {run.status === "failed" && <span className="shrink-0 rounded-full bg-bad-soft px-2 py-0.5 text-micro font-semibold text-bad">Failed</span>}
        </div>
        <dl className="mt-auto grid grid-cols-3 gap-2 pt-3">
          {facts.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="truncate text-caption font-medium text-fg-muted">{k}</dt>
              <dd className="truncate font-mono text-title leading-6 font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-2 text-caption font-medium">{fmtDateYear(run.createdAt)}</div>
      </div>
    </Link>
  );
}

export function RunList() {
  const { runs, loaded, error } = useRuns();

  // One card per business, showing its newest run.
  const groups = useMemo(() => {
    const seen = new Map<string, RunSummary>();
    for (const r of runs) if (!seen.has(r.business.id)) seen.set(r.business.id, r);
    return [...seen.values()].map((run) => ({ run, history: historyOf(runs, run.business.id) }));
  }, [runs]);

  if (error) return <Notice title="Storage isn't set up" href="/" action="Overview">{error}</Notice>;

  return (
    <>
      <PageHead title="Reviews">
        {groups.length > 0 && (
          <Link href="/tools/reviews/new" className={pageCta}>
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

      {loaded && !groups.length && <EmptyState title="Compare reviews with competitors" text="See who gets more reviews each month, and which ones still need a reply." action={{ label: "New check", href: "/tools/reviews/new" }} preview={<ReviewsPreview />} />}
    </>
  );
}
