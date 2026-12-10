"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowsClockwise, CalendarBlank, Check, CircleNotch, DownloadSimple, FileCsv, Hourglass, LinkSimple, PencilSimple, Star, Trash, Warning } from "@phosphor-icons/react";
import Link from "next/link";
import { CostLines } from "@/components/gbp-audit/cost";
import { NotesChip } from "@/components/gbp-audit/report";
import { ShareLinkDialog } from "@/components/geogrid/share-dialog";
import { DemoBadge, focusRing, SelectMenu } from "@/components/ui/controls";
import { Popover } from "@/components/ui/popover";
import { ReportSkeleton } from "@/components/ui/skeleton";
import { InfoTip, Tooltip } from "@/components/ui/tooltip";
import { download } from "@/lib/geogrid/export";
import { fmtDateTime, fmtDateYear } from "@/lib/geogrid/format";
import { deleteRun, startRun, useRun, useRuns } from "@/lib/reviews/client";
import { runCsv, runSlug } from "@/lib/reviews/export";
import { fmtUsd } from "@/tools/geogrid/grid";
import { estimateLines } from "@/tools/reviews/cost";
import { againOf } from "@/tools/reviews/run";
import type { Contender, ReviewRun } from "@/tools/reviews/types";
import { CostEstimate } from "./cost";
import { btnGhost, btnPrimary, card, Crumb, Notice } from "./parts";
import { fmtPace, ReviewsReport } from "./report";
import { historyOf } from "./run-list";

const item = `flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-small font-medium transition-colors hover:bg-hover disabled:opacity-40 ${focusRing}`;

export function RunView({ id }: { id: string }) {
  const { run, error, gone, setShareToken } = useRun(id);
  if (gone) return <Notice title="Run not found">It may have been deleted.</Notice>;
  if (!run) return error ? <Notice title="Couldn't load this run">{error}</Notice> : <ReportSkeleton />;
  return <RunScreen key={run.id} run={run} error={error} onShareToken={setShareToken} />;
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Live status while the reviews are read: overall bar, elapsed time, and where each business is. */
function RunProgress({ run }: { run: ReviewRun }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const done = run.contenders.filter((c) => c.status === "done" || c.status === "failed").length;
  const total = run.contenders.length;
  useEffect(() => {
    const was = document.title.replace(/^\(\d+\/\d+\) /, "");
    document.title = `(${done}/${total}) ${was}`;
    return () => void (document.title = was);
  }, [done, total]);
  const share = total ? done / total : 0;
  const posted = !!run.postedAt;
  const icon = (c: Contender) =>
    c.status === "done" ? <Check weight="bold" className="size-3.5" /> : c.status === "failed" ? <Warning weight="bold" className="size-3.5" /> : c.status === "queued" ? <Hourglass weight="bold" className="size-3.5" /> : <CircleNotch weight="bold" className="size-3.5 animate-spin motion-reduce:animate-none" />;

  return (
    <section role="status" aria-label="Run progress" className={`${card} mt-[22px] border-accent/30 p-5 sm:p-[22px]`}>
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
          <CircleNotch weight="bold" className="size-4 animate-spin motion-reduce:animate-none" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-0.5 text-nav font-semibold">
            {posted ? "Reading reviews" : "Sending to DataForSEO"}
            {run.priority === "standard" && <InfoTip label="standard queue">The standard queue can take up to 45 minutes. You can leave this page; the run picks up where it stopped when you come back.</InfoTip>}
          </div>
          <div className="font-mono text-caption font-medium">
            {done} of {total} businesses · {clock(now - new Date(run.createdAt).getTime())}
          </div>
        </div>
        <span className="font-mono text-title font-semibold">{Math.round(share * 100)}%</span>
      </div>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-chip">
        <div className="run-bar h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.max(4, share * 100)}%` }} />
      </div>
      <ul className="mt-4 flex flex-wrap gap-2">
        {run.contenders.map((c, i) => (
          <li key={i} className={`inline-flex h-8 max-w-full items-center gap-2 rounded-full px-3 text-caption font-semibold ${c.status === "done" ? "bg-good-soft text-good" : c.status === "failed" ? "bg-bad-soft text-bad" : "bg-chip"}`}>
            {icon(c)}
            <span className="truncate">{c.name}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RunScreen({ run, error, onShareToken }: { run: ReviewRun; error: string | null; onShareToken: (t: string | null) => void }) {
  const router = useRouter();
  const { runs } = useRuns();
  const [sharing, setSharing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const demo = run.provider === "mock";
  const running = run.status === "running";
  const history = (() => {
    const list = historyOf(runs, run.business.id);
    return list.some((r) => r.id === run.id) ? list : [...list, { id: run.id, createdAt: run.createdAt, velocity: null } as (typeof list)[number]];
  })();
  const you = run.contenders.find((c) => c.you);

  const again = againOf(run);
  const lines = estimateLines({ depth: again.depth, priority: again.priority, items: [{ name: run.business.name, reviews: you?.total }, ...again.competitors.map((c) => ({ name: c.name, reviews: c.reviews }))] });

  const rerun = async () => {
    setStarting(true);
    setProblem(null);
    try {
      const next = await startRun(again);
      router.push(`/tools/reviews/${next.id}`);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The run didn't start.");
      setStarting(false);
    }
  };

  const remove = async () => {
    await deleteRun(run.id);
    const other = history.filter((r) => r.id !== run.id).pop();
    router.push(other ? `/tools/reviews/${other.id}` : "/tools/reviews");
  };

  const shareBlocked = running ? "Share links open once the run has finished." : null;
  const shareButton = (
    <button type="button" aria-disabled={!!shareBlocked} onClick={() => !shareBlocked && setSharing(true)} className={`${btnGhost} ${shareBlocked ? "cursor-not-allowed opacity-45 hover:bg-surface" : ""}`}>
      <LinkSimple weight="bold" className="size-4" /> <span className="max-sm:sr-only">Share</span>
    </button>
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        <Crumb page={fmtDateYear(run.createdAt)} />
        {demo && <DemoBadge />}
        <NotesChip notes={run.notes} />
        <div className="flex-1" />
        {history.length > 1 && (
          <SelectMenu
            label="Run date"
            align="end"
            icon={<CalendarBlank weight="bold" className="size-4 shrink-0" />}
            value={run.id}
            onChange={(next) => next !== run.id && router.push(`/tools/reviews/${next}`)}
            options={[...history].reverse().map((r) => ({ value: r.id, label: fmtDateTime(r.createdAt), hint: r.velocity == null ? undefined : `${fmtPace(r.velocity)}/mo` }))}
          />
        )}
        <Popover
          align="end"
          panelClassName="w-[220px] p-1.5"
          trigger={(props) => (
            <button type="button" {...props} className={btnGhost} aria-label="Export">
              <DownloadSimple weight="bold" className="size-4" /> <span className="max-sm:sr-only">Export</span>
            </button>
          )}
        >
          {(close) => (
            <>
              <button
                type="button"
                className={item}
                disabled={running}
                onClick={() => {
                  download(`${runSlug(run)}.csv`, new Blob([runCsv(run)], { type: "text/csv" }));
                  close();
                }}
              >
                <FileCsv weight="bold" className="size-4" /> Table (CSV)
              </button>
              <Link href={`/tools/reviews/new?from=${run.id}`} className={item}>
                <PencilSimple weight="bold" className="size-4" /> Change and run
              </Link>
              <div className="my-1 border-t border-border" />
              <button type="button" className={`${item} text-bad`} onClick={() => (confirmDelete ? void remove() : setConfirmDelete(true))}>
                <Trash weight="bold" className="size-4" /> {confirmDelete ? "Click again to delete" : "Delete run"}
              </button>
            </>
          )}
        </Popover>
        {shareBlocked ? (
          <Tooltip width={220} content={shareBlocked}>
            {shareButton}
          </Tooltip>
        ) : (
          shareButton
        )}
        <Popover
          align="end"
          panelClassName="w-[280px] p-4"
          trigger={(props) => (
            <button type="button" {...props} className={`${btnPrimary} disabled:opacity-40`} disabled={starting || running}>
              <ArrowsClockwise weight="bold" className={`size-4 ${starting ? "animate-spin" : ""}`} /> Re-run
            </button>
          )}
        >
          {(close) => (
            <>
              <CostEstimate lines={lines} demo={demo} />
              <button
                type="button"
                disabled={starting}
                onClick={() => {
                  close();
                  void rerun();
                }}
                className={`${btnPrimary} mt-3 w-full disabled:opacity-40`}
              >
                Run again
              </button>
            </>
          )}
        </Popover>
      </div>
      {(error || problem) && (
        <p role="alert" className="mt-3 inline-block rounded-full bg-bad-soft px-3 py-1 text-caption font-medium text-bad">
          {problem ?? error}
        </p>
      )}

      <header className="mt-[26px]">
        <h1 className="text-[30px] leading-[1.15] font-medium tracking-[-.03em] md:text-display">{run.business.name}</h1>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 text-small font-medium">
          {you?.rating != null && (
            <span className="inline-flex items-center gap-1 font-mono">
              <Star weight="fill" className="size-3.5 text-star" />
              {you.rating.toFixed(1)}
              {you.total != null && <span className="font-normal">({you.total.toLocaleString("en-US")})</span>}
            </span>
          )}
          {run.business.category && <span>{run.business.category}</span>}
          <span>
            {run.contenders.length - 1} competitor{run.contenders.length === 2 ? "" : "s"}
            {run.competitorSource === "scan" && run.sourceKeyword ? ` · scan “${run.sourceKeyword}”` : ""}
          </span>
          {!demo && run.cost > 0 && (
            <Tooltip
              focusable
              width={280}
              content={
                <>
                  What DataForSEO charged for this run. The estimate was up to {fmtUsd(run.estimate)}.
                  <CostLines lines={run.contenders.map((c) => ({ label: c.name, calls: c.reviews?.length ?? 0, usd: c.cost ?? 0 }))} />
                </>
              }
              className="inline-flex"
            >
              <span className="inline-flex h-6 items-center rounded-full bg-chip px-2 font-mono text-caption font-medium">{fmtUsd(run.cost)}</span>
            </Tooltip>
          )}
        </div>
      </header>

      {running && <RunProgress run={run} />}
      {run.status === "failed" && (
        <div className={`${card} mt-[22px] p-5 text-small font-medium`}>
          <div className="font-semibold text-bad">No reviews came back</div>
          <ul className="mt-1.5 space-y-1">
            {run.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-[22px]">
        <ReviewsReport run={run} />
      </div>

      {sharing && (
        <ShareLinkDialog token={run.shareToken ?? null} endpoint={`/api/reviews/runs/${encodeURIComponent(run.id)}/share`} onToken={onShareToken} onClose={() => setSharing(false)}>
          A read-only page of this one run: the takeaways, the chart, the ranking and the newest reviews. No login. It never shows your other runs or what this one cost. Anyone with the link can open it until you turn it off.
        </ShareLinkDialog>
      )}
    </>
  );
}
