"use client";

import { PageCrumb } from "@/components/shell-context";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowsClockwise, CalendarBlank, CircleNotch, DownloadSimple, FileCsv, LinkSimple, MagnifyingGlass, Trash } from "@phosphor-icons/react";
import { CostEstimate, CostLines } from "@/components/gbp-audit/cost";
import { btnGhost, btnPrimary, card, NotesChip } from "@/components/gbp-audit/report";
import { ShareLinkDialog } from "@/components/geogrid/share-dialog";
import { DemoBadge, focusRing, SelectMenu } from "@/components/ui/controls";
import { Popover } from "@/components/ui/popover";
import { ReportSkeleton } from "@/components/ui/skeleton";
import { InfoTip, Tooltip } from "@/components/ui/tooltip";
import { deleteRun, fetchRun, historyOf, startRun, useCitationRun, useCitationRuns } from "@/lib/citations/client";
import { runCsv, runSlug } from "@/lib/citations/export";
import { download } from "@/lib/geogrid/export";
import { fmtDateTime, fmtDateYear } from "@/lib/geogrid/format";
import { estimateLines } from "@/tools/citations/cost";
import type { CitationRun, CitationSummary } from "@/tools/citations/types";
import { fmtUsd } from "@/tools/geogrid/grid";
import { CitationReport, NapLine } from "./report";

const item = `flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-small font-medium transition-colors hover:bg-hover disabled:opacity-40 ${focusRing}`;

/** Names the page in the top bar's breadcrumb. */
export const Crumb = ({ page }: { page?: string }) => <PageCrumb page={page} />;

export function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-[60dvh] place-items-center p-8 text-center">
      <div className="max-w-[340px]">
        <div className="mx-auto grid size-12 place-items-center rounded-full bg-chip">
          <MagnifyingGlass weight="bold" className="size-5" />
        </div>
        <h1 className="mt-4 text-h2 font-semibold">{title}</h1>
        <p className="mt-1.5 text-small leading-[1.5]">{children}</p>
        <Link href="/tools/citations" className={`${btnPrimary} mt-5`}>
          All checks
        </Link>
      </div>
    </div>
  );
}

export function CitationView({ id }: { id: string }) {
  const { run, error, gone, setShareToken } = useCitationRun(id);
  if (gone) return <Notice title="Check not found">It may have been deleted.</Notice>;
  if (!run) return error ? <Notice title="Couldn't load this check">{error}</Notice> : <ReportSkeleton split="lg:grid-cols-[380px_1fr]" />;
  return <RunScreen key={run.id} run={run} error={error} onShareToken={setShareToken} />;
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Live status while a check runs: what it's doing, how far along, elapsed time. */
function RunProgress({ run }: { run: CitationRun }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const searches = run.searches.length;
  const searched = run.searches.filter((s) => s.state === "done" || s.state === "failed").length;
  const found = run.listings.filter((l) => l.status === "found");
  const read = found.filter((l) => l.page && l.page !== "pending").length;
  const total = searches + Math.max(found.length, 1);
  const share = run.phase === "search" ? (searched / Math.max(1, total)) * 0.9 : (searches + read) / Math.max(1, searches + found.length);
  const title = run.phase === "search" ? (searched ? `Searching ${searches - searched} more` : `Searching ${run.listings.filter((l) => l.status === "pending").length} directories`) : `Reading ${found.length - read} listing page${found.length - read === 1 ? "" : "s"}`;

  useEffect(() => {
    const was = document.title;
    document.title = `(${Math.round(share * 100)}%) ${was.replace(/^\(\d+%\) /, "")}`;
    return () => void (document.title = was.replace(/^\(\d+%\) /, ""));
  }, [share]);

  return (
    <section role="status" aria-label="Check progress" className={`${card} mt-[22px] border-accent/30 p-5`}>
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
          <CircleNotch weight="bold" className="size-4 animate-spin motion-reduce:animate-none" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-0.5 text-nav font-semibold">
            <span className="truncate">{title}</span>
            {run.phase === "search" && <InfoTip label="the queue">The Google searches wait in DataForSEO&apos;s queue, usually two to four minutes. You can leave this page; the check carries on where it stopped when you come back.</InfoTip>}
          </div>
          <div className="font-mono text-caption font-medium">
            {searched}/{searches} searches · {read}/{found.length} pages · {clock(now - new Date(run.createdAt).getTime())}
          </div>
        </div>
        <span className="font-mono text-title font-semibold">{Math.round(share * 100)}%</span>
      </div>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-chip">
        <div className="run-bar h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.max(4, share * 100)}%` }} />
      </div>
    </section>
  );
}

function RunScreen({ run, error, onShareToken }: { run: CitationRun; error: string | null; onShareToken: (t: string | null) => void }) {
  const router = useRouter();
  const { runs } = useCitationRuns();
  const [sharing, setSharing] = useState(false);
  const [rerunning, setRerunning] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [prevRun, setPrevRun] = useState<CitationRun | null>(null);

  const demo = run.provider === "mock";
  const running = run.status === "running";
  const history = useMemo(() => {
    const list = historyOf(runs, run.business.id);
    return list.some((r) => r.id === run.id) ? list : [...list, { id: run.id, createdAt: run.createdAt, score: run.score } as CitationSummary];
  }, [runs, run]);
  const at = history.findIndex((r) => r.id === run.id);
  const prev = at > 0 ? (history.slice(0, at).reverse().find((r) => r.status !== "running") ?? null) : null;
  const prevId = prev?.id;

  useEffect(() => {
    if (!prevId) return;
    let alive = true;
    void fetchRun(prevId).then((r) => alive && setPrevRun(r));
    return () => {
      alive = false;
    };
  }, [prevId]);

  const lines = estimateLines({ category: run.business.category, tier: run.tier });

  const rerun = async () => {
    setRerunning(true);
    setActionError(null);
    try {
      const next = await startRun({ business: run.business, nap: run.nap, tier: run.tier });
      router.push(`/tools/citations/${next.id}`);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "The check didn't start.");
      setRerunning(false);
    }
  };

  const remove = async () => {
    await deleteRun(run.id);
    const other = history.filter((r) => r.id !== run.id).pop();
    router.push(other ? `/tools/citations/${other.id}` : "/tools/citations");
  };

  const shareBlocked = running ? "Share the check once it has finished." : null;
  const shareButton = (
    <button type="button" aria-disabled={!!shareBlocked} onClick={() => !shareBlocked && setSharing(true)} className={`${btnGhost} ${shareBlocked ? "cursor-not-allowed opacity-45 hover:bg-surface" : ""}`}>
      <LinkSimple weight="bold" className="size-4" /> <span className="max-sm:sr-only">Share</span>
    </button>
  );
  const shownError = actionError ?? error;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        <Crumb page={fmtDateYear(run.createdAt)} />
        {demo && <DemoBadge />}
        <NotesChip notes={run.notes} />
        <div className="flex-1" />
        {history.length > 1 && (
          <SelectMenu
            label="Check date"
            align="end"
            icon={<CalendarBlank weight="bold" className="size-4 shrink-0" />}
            value={run.id}
            onChange={(next) => next !== run.id && router.push(`/tools/citations/${next}`)}
            options={[...history].reverse().map((r) => ({ value: r.id, label: fmtDateTime(r.createdAt), hint: r.status === "running" ? "…" : String(r.score) }))}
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
                onClick={() => {
                  download(`${runSlug(run)}.csv`, new Blob([runCsv(run)], { type: "text/csv" }));
                  close();
                }}
              >
                <FileCsv weight="bold" className="size-4" /> Table (CSV)
              </button>
              <div className="my-1 border-t border-border" />
              <button type="button" className={`${item} text-bad`} onClick={() => (confirmDelete ? void remove() : setConfirmDelete(true))}>
                <Trash weight="bold" className="size-4" /> {confirmDelete ? "Click again to delete" : "Delete check"}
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
            <button type="button" {...props} className={btnPrimary} disabled={rerunning || running}>
              <ArrowsClockwise weight="bold" className={`size-4 ${rerunning ? "animate-spin" : ""}`} /> Re-run
            </button>
          )}
        >
          {(close) => (
            <>
              <CostEstimate lines={lines} demo={demo} />
              <button
                type="button"
                disabled={rerunning}
                onClick={() => {
                  close();
                  void rerun();
                }}
                className={`${btnPrimary} mt-3 w-full disabled:opacity-40`}
              >
                Run check
              </button>
            </>
          )}
        </Popover>
      </div>
      {shownError && (
        <p role="alert" className="mt-3 inline-block rounded-full bg-bad-soft px-3 py-1 text-caption font-medium text-bad">
          {shownError}
        </p>
      )}

      <header className="mt-[26px] mb-[22px]">
        <h1 className="text-[30px] leading-[1.15] font-medium tracking-[-.03em] break-words md:text-display">{run.nap.name}</h1>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
          <NapLine run={run} />
          {!demo && run.cost > 0 && (
            <Tooltip
              focusable
              width={264}
              content={
                <>
                  What DataForSEO charged for this check{running ? " so far" : ""}.
                  <CostLines lines={run.costLines} />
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
      <div className={running ? "mt-[18px]" : ""}>
        <CitationReport run={run} prev={prev} prevRun={prevRun} />
      </div>

      {sharing && (
        <ShareLinkDialog token={run.shareToken ?? null} endpoint={`/api/citations/runs/${encodeURIComponent(run.id)}/share`} onToken={onShareToken} onClose={() => setSharing(false)}>
          A read-only page of this one check: the score, the directory table and the other sites found. No login. It never shows your other checks or what this one cost. Anyone with the link can open it until you turn it off; a new link gets a new address.
        </ShareLinkDialog>
      )}
    </>
  );
}
