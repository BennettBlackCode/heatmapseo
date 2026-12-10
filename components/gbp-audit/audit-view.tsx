"use client";

import { PageCrumb } from "@/components/shell-context";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowsClockwise, CalendarBlank, DownloadSimple, FileCsv, Image as ImageIcon, LinkSimple, MagnifyingGlass, Trash } from "@phosphor-icons/react";
import { ShareLinkDialog } from "@/components/geogrid/share-dialog";
import { DemoBadge, focusRing, SelectMenu } from "@/components/ui/controls";
import { Popover } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { auditCsv, auditPng, auditSlug } from "@/lib/gbp-audit/export";
import { requestAudit } from "@/lib/gbp-audit/run";
import { auditStore, historyOf, useAudit, useAudits } from "@/lib/gbp-audit/store";
import { download } from "@/lib/geogrid/export";
import { fmtDateTime, fmtDateYear } from "@/lib/geogrid/format";
import { estimateLines } from "@/tools/gbp-audit/cost";
import { refOf, type Audit, type GbpAuditInput } from "@/tools/gbp-audit/types";
import { fmtUsd } from "@/tools/geogrid/grid";
import { CostEstimate, CostLines } from "./cost";
import { AuditReport, btnGhost, btnPrimary, NotesChip, ProfileLine } from "./report";
import { ReportSkeleton } from "@/components/ui/skeleton";

const item = `flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-small font-medium transition-colors hover:bg-hover disabled:opacity-40 ${focusRing}`;

/** Names the page in the top bar's breadcrumb. */
export const Crumb = ({ page }: { page?: string }) => <PageCrumb page={page} />;

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-[60dvh] place-items-center p-8 text-center">
      <div className="max-w-[340px]">
        <div className="mx-auto grid size-12 place-items-center rounded-full bg-chip">
          <MagnifyingGlass weight="bold" className="size-5" />
        </div>
        <h1 className="mt-4 text-h2 font-semibold">{title}</h1>
        <p className="mt-1.5 text-small leading-[1.5] text-fg-muted">{children}</p>
        <Link href="/tools/gbp-audit" className={`${btnPrimary} mt-5`}>
          All audits
        </Link>
      </div>
    </div>
  );
}

const Skeleton = () => <ReportSkeleton split="lg:grid-cols-[340px_1fr]" />;

export function AuditView({ id }: { id: string }) {
  const audit = useAudit(id);
  if (audit === undefined) return <Skeleton />;
  if (audit === null) return <Notice title="Audit not found">It may have been deleted, or it was stored in another browser.</Notice>;
  return <AuditScreen key={audit.id} audit={audit} />;
}

function AuditScreen({ audit }: { audit: Audit }) {
  const router = useRouter();
  const { audits, storage } = useAudits();
  const [sharing, setSharing] = useState(false);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState<"png" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const demo = audit.provider === "mock";
  const sample = audit.id.startsWith("demo-");
  const history = historyOf(audits, audit.business.id);
  const at = history.findIndex((a) => a.id === audit.id);
  const prev = at > 0 ? history[at - 1] : null;

  // Re-running keeps the same competitors, so two dates compare like for like (and the search isn't paid for twice).
  const again: GbpAuditInput = { business: audit.business, competitors: audit.competitors.length ? audit.competitors.map(refOf) : undefined, competitorSource: audit.competitorSource, sourceKeyword: audit.sourceKeyword, addons: audit.addons };
  const lines = estimateLines(again);

  const rerun = async () => {
    setRunning(true);
    setError(null);
    try {
      const next = await requestAudit(again);
      router.push(`/tools/gbp-audit/${next.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The audit didn't finish.");
      setRunning(false);
    }
  };

  const exportPng = async () => {
    setBusy("png");
    try {
      download(`${auditSlug(audit)}.png`, await auditPng(audit));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    await auditStore.remove(audit.id);
    const other = history.filter((a) => a.id !== audit.id).pop();
    router.push(other ? `/tools/gbp-audit/${other.id}` : "/tools/gbp-audit");
  };

  const shareBlocked = storage !== "d1" ? "Share links need server storage (a D1 database)." : sample ? "Sample audits can't be shared. Run your own audit first." : null;
  const shareButton = (
    <button type="button" aria-disabled={!!shareBlocked} onClick={() => !shareBlocked && setSharing(true)} className={`${btnGhost} ${shareBlocked ? "cursor-not-allowed opacity-45 hover:bg-surface" : ""}`}>
      <LinkSimple weight="bold" className="size-4" /> Share
    </button>
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        <Crumb page={fmtDateYear(audit.createdAt)} />
        {demo && <DemoBadge />}
        <NotesChip notes={audit.notes} />
        <div className="flex-1" />
        {history.length > 1 && (
          <SelectMenu
            label="Audit date"
            align="end"
            icon={<CalendarBlank weight="bold" className="size-4 shrink-0" />}
            value={audit.id}
            onChange={(next) => next !== audit.id && router.push(`/tools/gbp-audit/${next}`)}
            options={[...history].reverse().map((a) => ({ value: a.id, label: fmtDateTime(a.createdAt), hint: String(a.score) }))}
          />
        )}
        <Popover
          align="end"
          panelClassName="w-[220px] p-1.5"
          trigger={(props) => (
            <button type="button" {...props} className={btnGhost}>
              <DownloadSimple weight="bold" className="size-4" /> Export
            </button>
          )}
        >
          {(close) => (
            <>
              <button type="button" className={item} disabled={busy === "png"} onClick={() => void exportPng().then(close)}>
                <ImageIcon weight="bold" className="size-4" /> {busy === "png" ? "Rendering…" : "Image (PNG)"}
              </button>
              <button type="button" className={item} onClick={() => { download(`${auditSlug(audit)}.csv`, new Blob([auditCsv(audit)], { type: "text/csv" })); close(); }}>
                <FileCsv weight="bold" className="size-4" /> Table (CSV)
              </button>
              <div className="my-1 border-t border-border" />
              <button type="button" className={`${item} text-bad`} onClick={() => (confirmDelete ? void remove() : setConfirmDelete(true))}>
                <Trash weight="bold" className="size-4" /> {confirmDelete ? "Click again to delete" : "Delete audit"}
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
          panelClassName="w-[272px] p-4"
          trigger={(props) => (
            <button type="button" {...props} className={btnPrimary} disabled={running}>
              <ArrowsClockwise weight="bold" className={`size-4 ${running ? "animate-spin" : ""}`} /> {running ? "Auditing…" : "Re-run"}
            </button>
          )}
        >
          {(close) => (
            <>
              <CostEstimate lines={lines} demo={demo} />
              <button
                type="button"
                disabled={running}
                onClick={() => {
                  close();
                  void rerun();
                }}
                className={`${btnPrimary} mt-3 w-full disabled:opacity-40`}
              >
                Run audit
              </button>
            </>
          )}
        </Popover>
      </div>
      {error && (
        <p role="alert" className="mt-3 inline-block rounded-full bg-bad-soft px-3 py-1 text-caption font-medium text-bad">
          {error}
        </p>
      )}

      <header className="mt-[26px] mb-[22px]">
        <h1 className="text-[30px] leading-[1.15] font-medium tracking-[-.03em] md:text-display">{audit.subject.name}</h1>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
          <ProfileLine profile={audit.subject} />
          {!demo && audit.cost > 0 && (
            <Tooltip
              focusable
              width={264}
              content={
                <>
                  What DataForSEO charged for this audit.
                  <CostLines lines={audit.costLines} />
                </>
              }
              className="inline-flex"
            >
              <span className="inline-flex h-6 items-center rounded-full bg-chip px-2 font-mono text-caption font-medium">{fmtUsd(audit.cost)}</span>
            </Tooltip>
          )}
        </div>
      </header>

      <AuditReport audit={audit} prev={prev} />

      {sharing && (
        <ShareLinkDialog token={audit.shareToken ?? null} endpoint={`/api/gbp-audit/audits/${encodeURIComponent(audit.id)}/share`} onToken={(token) => auditStore.setShareToken(audit.id, token)} onClose={() => setSharing(false)}>
          A read-only page of this one audit: the score, the fix list and the head-to-head table. No login. It never shows your other audits or what this one cost. Anyone with the link can open it until you turn it off; a new link gets a new address.
        </ShareLinkDialog>
      )}
    </>
  );
}
