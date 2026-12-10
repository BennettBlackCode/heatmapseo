"use client";

import Link from "next/link";
import { AiPreview, EmptyState } from "@/components/ui/empty-state";
import { PageHead, pageCta } from "@/components/ui/page-head";
import { useMemo } from "react";
import { ArrowDown, ArrowUp, CircleNotch, Plus } from "@phosphor-icons/react";
import { focusRing } from "@/components/ui/controls";
import { useRuns } from "@/lib/ai-visibility/client";
import { ENGINES } from "@/tools/ai-visibility/engines";
import type { AiRun } from "@/tools/ai-visibility/types";
import { Bar, fmtDateYear, historyOf, Notice, pct } from "./ui";
import { CardSkeleton } from "@/components/ui/skeleton";

/** Change in visibility since the run before, in points. */
export function ScoreDelta({ now, before, className = "" }: { now: number | null | undefined; before: number | null | undefined; className?: string }) {
  if (now == null || before == null) return null;
  const points = Math.round((now - before) * 100);
  if (!points) return null;
  const Arrow = points > 0 ? ArrowUp : ArrowDown;
  return (
    <span className={`inline-flex items-center gap-px font-mono text-caption font-semibold whitespace-nowrap ${points > 0 ? "text-good" : "text-bad"} ${className}`}>
      <Arrow weight="bold" className="size-3" aria-hidden />
      <span className="sr-only">{points > 0 ? "Up" : "Down"}</span>
      {Math.abs(points)}
    </span>
  );
}

function RunCard({ run, history }: { run: AiRun; history: AiRun[] }) {
  const before = history.length > 1 ? history[history.length - 2] : null;
  const running = run.status === "running";
  const m = run.metrics;
  return (
    <Link href={`/tools/ai-visibility/${run.id}`} className={`group flex gap-[18px] rounded-card border border-border bg-surface p-[18px] transition-[border-color,box-shadow] hover:border-icon hover:shadow-card ${focusRing}`}>
      <div className="grid size-[112px] shrink-0 place-items-center rounded-inset bg-surface-2">
        <div className="text-center">
          {running && !m?.answered ? (
            <CircleNotch weight="bold" className="size-7 animate-spin text-accent motion-reduce:animate-none" aria-label="Running" />
          ) : (
            <div className="font-mono text-[32px] leading-9 font-semibold tracking-[-.03em]">{pct(m?.score)}</div>
          )}
          {!running && <ScoreDelta now={m?.score} before={before?.metrics?.score} />}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-nav font-semibold">{run.business.name}</h3>
            <p className="truncate text-small text-fg-muted">{run.area || run.business.address}</p>
          </div>
          {running ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent-soft px-2 py-0.5 text-micro font-semibold text-accent">
              <CircleNotch weight="bold" className="size-3 animate-spin motion-reduce:animate-none" />
              Running <span className="font-mono font-medium">{run.done}/{run.total}</span>
            </span>
          ) : run.status === "partial" ? (
            <span className="shrink-0 rounded-full bg-warn-soft px-2 py-0.5 text-micro font-medium text-warn">Incomplete</span>
          ) : null}
        </div>
        <dl className="mt-auto grid gap-1.5 pt-3">
          {(m?.byEngine ?? []).map((e) => (
            <div key={e.engine} className="flex items-center gap-2.5 text-caption font-medium">
              <dt className="w-[76px] shrink-0 truncate">{ENGINES[e.engine].label}</dt>
              <Bar value={e.answered ? e.mentioned / e.answered : 0} you className="min-w-0 flex-1" />
              <dd className="w-9 shrink-0 text-right font-mono">
                {e.mentioned}/{e.answered}
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-2.5 flex items-center gap-1.5 text-caption">
          <span className="rounded-md bg-chip px-1.5 py-px font-mono text-micro text-fg-muted">
            {run.prompts.length} prompt{run.prompts.length === 1 ? "" : "s"}
          </span>
          <span className="ml-auto truncate">
            {fmtDateYear(run.createdAt)}
            {history.length > 1 && ` · ${history.length} checks`}
          </span>
        </div>
      </div>
    </Link>
  );
}

export function RunList() {
  const { runs, loaded, error } = useRuns();

  // One card per business, showing its newest check.
  const groups = useMemo(() => {
    const seen = new Map<string, AiRun>();
    for (const r of runs) if (!seen.has(r.business.id)) seen.set(r.business.id, r);
    return [...seen.values()].map((run) => ({ run, history: historyOf(runs, run) }));
  }, [runs]);

  if (error) return <Notice title="Storage isn't set up" href="/" action="Overview">{error}</Notice>;

  return (
    <>
      <PageHead title="AI visibility">
        {groups.length > 0 && (
          <Link href="/tools/ai-visibility/new" className={pageCta}>
            <Plus weight="bold" className="size-4" /> New check
          </Link>
        )}
      </PageHead>

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {!loaded && Array.from({ length: 2 }, (_, i) => <CardSkeleton key={i} />)}
        {groups.map(({ run, history }) => <RunCard key={run.id} run={run} history={history} />)}
      </div>

      {loaded && !groups.length && <EmptyState title="See if AI recommends a business" text="Ask ChatGPT, Gemini and Claude what customers ask. See who they name." action={{ label: "New check", href: "/tools/ai-visibility/new" }} preview={<AiPreview />} />}
    </>
  );
}
