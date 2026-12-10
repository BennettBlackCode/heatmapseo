"use client";

import { useMemo, useState } from "react";
import { ArrowSquareOut, Check, CircleNotch, Minus, Plus, Question, X } from "@phosphor-icons/react";
import { Delta } from "@/components/geogrid/metrics";
import { card, ScoreRing } from "@/components/gbp-audit/report";
import { focusRing, SegmentedControl, SelectMenu } from "@/components/ui/controls";
import { PanelSkeleton } from "@/components/ui/skeleton";
import { InfoTip, Tooltip } from "@/components/ui/tooltip";
import { fmtDate } from "@/lib/geogrid/format";
import { DIRECTORY } from "@/tools/citations/directories";
import { buildReport, compareRuns, FIELD_LABEL, FIELD_LETTER, verdictOf, type Change, type Report, type Verdict } from "@/tools/citations/report";
import { FIELDS, type CitationRun, type CitationSummary, type Field, type FieldCheck, type Listing } from "@/tools/citations/types";

/* ───────────── Overview ───────────── */

function Tile({ name, value, tip, tone }: { name: string; value: React.ReactNode; tip: React.ReactNode; tone?: "good" | "bad" }) {
  return (
    <div className="min-w-0 rounded-inset bg-surface-2 px-3 pt-2.5 pb-3">
      <div className="flex items-center gap-0.5 text-caption leading-tight font-medium">
        <span>{name}</span>
        <InfoTip label={name}>{tip}</InfoTip>
      </div>
      <div className={`mt-1 font-mono text-[22px] leading-7 font-semibold tracking-[-.02em] ${tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : ""}`}>{value}</div>
    </div>
  );
}

function ScoreCard({ report, prev, running }: { report: Report; prev?: CitationSummary | null; running: boolean }) {
  return (
    <section aria-label="Score" className={`${card} p-5`}>
      <div className="flex items-center gap-5">
        <ScoreRing score={report.score} />
        <div className="min-w-0">
          <h2 className="flex items-center gap-0.5 text-title font-semibold">
            Score
            <InfoTip label="the score" width={272}>
              Out of 100. Each directory counts by how much it matters (Yelp, Facebook, Apple Maps and BBB most). A listing with every detail right earns its full share, one with a wrong or missing detail about half, and no listing nothing. Directories we can&apos;t check, and details we couldn&apos;t see, don&apos;t count either way.
            </InfoTip>
          </h2>
          {prev && !running && (
            <div className="mt-1 flex items-center gap-1.5 text-small font-medium">
              <Delta value={report.score - prev.score} whole since={fmtDate(prev.createdAt)} className="text-small" />
              {report.score === prev.score && <span>No change</span>}
              <span>since {fmtDate(prev.createdAt)}</span>
            </div>
          )}
        </div>
      </div>
      <div className="mt-5 grid grid-cols-3 gap-2">
        <Tile name="Live" value={`${report.live}/${report.checked}`} tip="Directories where a listing for this business turned up, out of those that could be checked." />
        <Tile name="To fix" value={report.toFix} tone={report.toFix ? "bad" : undefined} tip="Listings that show a wrong or missing name, address, phone or website." />
        <Tile name="Not listed" value={report.missing} tip="Directories where no listing for this business turned up. Each is a citation to add." />
      </div>
    </section>
  );
}

function FieldBars({ report }: { report: Report }) {
  return (
    <section aria-label="Details" className={`${card} flex flex-col p-5`}>
      <h2 className="flex items-center gap-0.5 text-title font-semibold">
        Details
        <InfoTip label="details" width={272}>
          How many live listings show each detail correctly. Red is wrong or missing. Details we couldn&apos;t see (a page that blocks robots and a snippet that doesn&apos;t show it) are left out. {report.fromPage} detail{report.fromPage === 1 ? " was" : "s were"} read from listing pages and {report.fromSnippet} from Google&apos;s snippets.
        </InfoTip>
      </h2>
      <dl className="mt-4 grid flex-1 content-center gap-4">
        {report.fields.map((b) => {
          const known = b.ok + b.wrong + b.missing;
          const off = b.wrong + b.missing;
          return (
            <div key={b.field} className="grid grid-cols-[72px_minmax(0,1fr)_56px] items-center gap-3 text-small font-medium">
              <dt>{FIELD_LABEL[b.field]}</dt>
              <dd className="flex h-2.5 overflow-hidden rounded-full bg-track" aria-label={`${b.ok} correct, ${off} wrong or missing`}>
                {known > 0 && (
                  <>
                    <span className="h-full bg-good" style={{ width: `${(b.ok / known) * 100}%` }} />
                    {off > 0 && <span className="h-full border-l-2 border-surface bg-bad" style={{ width: `${(off / known) * 100}%` }} />}
                  </>
                )}
              </dd>
              <dd className="text-right font-mono whitespace-nowrap">
                {b.ok}
                <span className="font-normal">/{known}</span>
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

const CHANGE: Record<Change["kind"], { label: string; tone: string }> = {
  fixed: { label: "Fixed", tone: "bg-good-soft text-good" },
  new: { label: "New listing", tone: "bg-good-soft text-good" },
  broke: { label: "Now wrong", tone: "bg-bad-soft text-bad" },
  lost: { label: "Gone", tone: "bg-bad-soft text-bad" },
};

function Changes({ changes, since }: { changes: Change[]; since: string }) {
  return (
    <section aria-label="Changes" className={`${card} p-5`}>
      <h2 className="flex items-center gap-0.5 text-title font-semibold">
        Since {fmtDate(since)}
        <InfoTip label="changes">What changed since the check on {fmtDate(since)}: details that were fixed or went wrong, and listings that appeared or disappeared.</InfoTip>
      </h2>
      {changes.length ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {changes.map((c) => (
            <li key={`${c.dir}-${c.kind}`} className="inline-flex h-8 max-w-full items-center gap-2 rounded-full border border-border pr-1 pl-3 text-small font-medium">
              <span className="truncate">{DIRECTORY[c.dir]?.name ?? c.dir}</span>
              {c.fields && <span className="font-mono text-caption whitespace-nowrap">{c.fields.map((f) => FIELD_LETTER[f]).join(" ")}</span>}
              <span className={`inline-flex h-6 items-center rounded-full px-2 text-caption font-semibold whitespace-nowrap ${CHANGE[c.kind].tone}`}>{CHANGE[c.kind].label}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-small font-medium">No changes.</p>
      )}
    </section>
  );
}

/* ───────────── Directory table ───────────── */

export const VERDICT: Record<Verdict, { label: string; tone: string }> = {
  good: { label: "Correct", tone: "bg-good-soft text-good" },
  fix: { label: "Needs fix", tone: "bg-bad-soft text-bad" },
  missing: { label: "Not listed", tone: "bg-chip" },
  unchecked: { label: "Can't check", tone: "bg-chip" },
  pending: { label: "Checking", tone: "bg-accent-soft text-accent" },
};

function uncheckedWhy(l: Listing) {
  const d = DIRECTORY[l.dir];
  if (l.status === "failed") return "The search for this directory didn't come back, so we can't say either way.";
  if (d?.check === "none") return `${d.name} has no public listing pages for Google to show, so it can't be checked from search. Check it at ${d.claim?.replace(/^https?:\/\//, "") ?? d.domain}.`;
  return `No listing turned up, but Google shows too few ${d?.name ?? "of its"} pages for that to mean it isn't there.`;
}

function FieldIcon({ field, check, listing }: { field: Field; check: FieldCheck | undefined; listing: Listing }) {
  if (!check) return <span className="inline-grid size-6 place-items-center rounded-full" aria-hidden />;
  const s = check.state;
  const from = check.from === "page" ? "the listing page" : "Google's snippet";
  const tip =
    s === "ok"
      ? `${FIELD_LABEL[field]} matches${check.seen ? `: ${check.seen}` : ""} (from ${from}).`
      : s === "wrong"
        ? `Shows ${check.seen} (from ${from}).`
        : s === "missing"
          ? `The listing page shows no ${FIELD_LABEL[field].toLowerCase()}.`
          : listing.page === "blocked"
            ? `Couldn't tell: the page blocks robots and Google's snippet doesn't show the ${FIELD_LABEL[field].toLowerCase()}.`
            : `Couldn't tell from the page or the snippet.`;
  const tone = s === "ok" ? "bg-good-soft text-good" : s === "unknown" ? "bg-chip text-icon" : "bg-bad-soft text-bad";
  const Icon = s === "ok" ? Check : s === "wrong" ? X : s === "missing" ? Minus : Question;
  return (
    <Tooltip focusable width={240} content={tip} className="inline-flex">
      <span className={`inline-grid size-6 place-items-center rounded-full ${tone}`}>
        <Icon weight="bold" className="size-3.5" aria-hidden />
        <span className="sr-only">
          {FIELD_LABEL[field]}: {s}
        </span>
      </span>
    </Tooltip>
  );
}

const ORDER: Record<Verdict, number> = { fix: 0, missing: 1, good: 2, pending: 3, unchecked: 4 };
type Filter = "all" | Verdict;
type Sort = "weight" | "status" | "name";

function seenLine(l: Listing) {
  return FIELDS.filter((f) => l.fields?.[f].state === "wrong" && l.fields[f].seen).map((f) => ({ field: f, seen: l.fields![f].seen! }));
}

function Row({ l }: { l: Listing }) {
  const d = DIRECTORY[l.dir];
  const v = verdictOf(l);
  const searching = v === "pending";
  const seen = seenLine(l);
  const link = l.status === "found" ? l.url : v === "missing" ? d?.claim : undefined;
  return (
    <li className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[minmax(0,1.3fr)_112px_repeat(4,32px)_minmax(0,1fr)_32px] sm:px-5">
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-small font-semibold">{d?.name ?? l.dir}</span>
        </div>
        {seen.length > 0 && (
          <div className="mt-0.5 truncate text-caption font-medium text-bad sm:hidden">
            {seen.map((s) => `${FIELD_LABEL[s.field]}: ${s.seen}`).join(" · ")}
          </div>
        )}
      </div>
      <div className="flex items-center gap-1 justify-self-end sm:justify-self-start">
        <span className={`inline-flex h-6 items-center gap-1 rounded-full px-2 text-caption font-semibold whitespace-nowrap ${VERDICT[v].tone}`}>
          {searching && <CircleNotch weight="bold" className="size-3 animate-spin motion-reduce:animate-none" />}
          {VERDICT[v].label}
        </span>
        {v === "unchecked" && <InfoTip label={`why ${d?.name ?? "this"} can't be checked`}>{uncheckedWhy(l)}</InfoTip>}
      </div>
      <div className="col-span-2 flex items-center gap-2 sm:contents">
        {FIELDS.map((f) => (
          <div key={f} className="flex items-center gap-1 sm:justify-center">
            <span className="font-mono text-micro font-semibold sm:hidden">{FIELD_LETTER[f]}</span>
            {l.status === "found" ? <FieldIcon field={f} check={l.fields?.[f]} listing={l} /> : <span className="inline-grid size-6 place-items-center text-icon">–</span>}
          </div>
        ))}
        <div className="min-w-0 flex-1 max-sm:hidden">
          {seen.length > 0 && (
            <span className="block truncate text-caption font-medium text-bad" title={seen.map((s) => `${FIELD_LABEL[s.field]}: ${s.seen}`).join("\n")}>
              {seen.map((s) => s.seen).join(" · ")}
            </span>
          )}
        </div>
        <div className="ml-auto flex justify-end sm:ml-0">
          {link && (
            <Tooltip width={180} content={l.status === "found" ? "Open the listing" : `Add a listing on ${d?.name}`}>
              <a href={link} target="_blank" rel="noreferrer" aria-label={l.status === "found" ? `Open the ${d?.name} listing` : `Add a listing on ${d?.name}`} className={`grid size-8 place-items-center rounded-full text-icon transition-colors hover:bg-hover hover:text-fg ${focusRing}`}>
                {l.status === "found" ? <ArrowSquareOut weight="bold" className="size-4" /> : <Plus weight="bold" className="size-4" />}
              </a>
            </Tooltip>
          )}
        </div>
      </div>
    </li>
  );
}

function DirectoryTable({ run }: { run: CitationRun }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("weight");
  const counts = useMemo(() => {
    const c: Record<Verdict, number> = { good: 0, fix: 0, missing: 0, unchecked: 0, pending: 0 };
    for (const l of run.listings) c[verdictOf(l)]++;
    return c;
  }, [run.listings]);
  const rows = useMemo(() => {
    const list = run.listings.filter((l) => filter === "all" || verdictOf(l) === filter);
    const w = (l: Listing) => DIRECTORY[l.dir]?.weight ?? 0;
    const name = (l: Listing) => DIRECTORY[l.dir]?.name ?? l.dir;
    return [...list].sort((a, b) => (sort === "name" ? name(a).localeCompare(name(b)) : sort === "status" ? ORDER[verdictOf(a)] - ORDER[verdictOf(b)] || w(b) - w(a) : w(b) - w(a)));
  }, [run.listings, filter, sort]);
  const opt = (value: Filter, label: string, n: number) => ({ value, label: `${label} ${n}` });
  const filters = [opt("all", "All", run.listings.length), opt("fix", "Needs fix", counts.fix), opt("good", "Correct", counts.good), opt("missing", "Not listed", counts.missing), opt("unchecked", "Can't check", counts.unchecked)].filter((o) => o.value === "all" || !o.label.endsWith(" 0"));
  if (counts.pending) filters.push(opt("pending", "Checking", counts.pending));

  return (
    <section aria-label="Directories" className={`${card} overflow-hidden`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 px-5 pt-5 pb-3">
        <h2 className="flex flex-1 items-center gap-0.5 text-title font-semibold whitespace-nowrap">
          Directories
          <InfoTip label="the directory table" width={280}>
            N, A, P and W are the name, address, phone and website each listing shows, checked against the business&apos;s own. A tick matches, a cross is wrong, a dash is missing and a question mark couldn&apos;t be seen. Hover one for what the listing shows.
          </InfoTip>
        </h2>
        <SelectMenu label="Sort" align="end" value={sort} onChange={setSort} options={[{ value: "weight", label: "Importance" }, { value: "status", label: "Status" }, { value: "name", label: "Name" }]} />
      </div>
      <div className="scroll-quiet overflow-x-auto px-5 pb-3">
        <SegmentedControl size="sm" label="Show" value={filter} onChange={setFilter} options={filters} />
      </div>
      <div className="hidden grid-cols-[minmax(0,1.3fr)_112px_repeat(4,32px)_minmax(0,1fr)_32px] items-center gap-x-3 border-t border-border px-5 py-2 text-caption font-semibold sm:grid">
        <span>Directory</span>
        <span>Status</span>
        {FIELDS.map((f) => (
          <span key={f} className="text-center" title={FIELD_LABEL[f]}>
            {FIELD_LETTER[f]}
          </span>
        ))}
        <span>Shows</span>
        <span />
      </div>
      <ul className="divide-y divide-border border-t border-border">
        {rows.map((l) => (
          <Row key={l.dir} l={l} />
        ))}
      </ul>
    </section>
  );
}

/* ───────────── Other sites ───────────── */

function Others({ run }: { run: CitationRun }) {
  if (!run.others.length) return null;
  return (
    <section aria-label="Other places listed" className={`${card} overflow-hidden`}>
      <h2 className="flex items-center gap-0.5 px-5 pt-5 pb-3 text-title font-semibold">
        Other places listed
        <InfoTip label="other places" width={272}>
          Sites outside the directory list that mention the business, found by searching its name. A red phone is a different number: often an old one worth correcting.
        </InfoTip>
      </h2>
      <ul className="divide-y divide-border border-t border-border">
        {run.others.map((o) => (
          <li key={o.url}>
            <a href={o.url} target="_blank" rel="noreferrer" className={`flex items-center gap-3 px-4 py-3 transition-colors hover:bg-hover sm:px-5 ${focusRing}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-small font-semibold">{o.domain}</span>
                <span className="block truncate text-caption font-medium">{o.title}</span>
              </span>
              {o.phone === "ok" && <span className="inline-flex h-6 items-center rounded-full bg-good-soft px-2 text-caption font-semibold whitespace-nowrap text-good">Phone matches</span>}
              {o.phone === "wrong" && <span className="inline-flex h-6 items-center rounded-full bg-bad-soft px-2 font-mono text-caption font-semibold whitespace-nowrap text-bad">{o.phoneSeen}</span>}
              <ArrowSquareOut weight="bold" className="size-4 shrink-0 text-icon" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The check itself: score, field bars, changes since the last check, the
 * directory table and other sites. Used by the app's check page and the public
 * share page, so it holds no actions.
 */
export function CitationReport({ run, prev, prevRun }: { run: CitationRun; prev?: CitationSummary | null; prevRun?: CitationRun | null }) {
  const report = useMemo(() => buildReport(run), [run]);
  const running = run.status === "running";
  const changes = useMemo(() => (prevRun && !running ? compareRuns(prevRun, run) : null), [prevRun, run, running]);
  return (
    <div className="space-y-[18px]">
      <div className="grid gap-[18px] lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        {running && !report.checked ? (
          <>
            <PanelSkeleton lines={4} height={262} />
            <PanelSkeleton lines={4} height={262} />
          </>
        ) : (
          <>
            <ScoreCard report={report} prev={prev} running={running} />
            <FieldBars report={report} />
          </>
        )}
      </div>
      {changes && prevRun && <Changes changes={changes} since={prevRun.createdAt} />}
      <DirectoryTable run={run} />
      <Others run={run} />
    </div>
  );
}

/** "901 Reinli St, Austin, TX · (512) 690-4932 · radiantplumbing.com": what the check compared against. */
export function NapLine({ run }: { run: CitationRun }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small font-medium">
      {run.nap.address && <span className="min-w-0">{run.nap.address}</span>}
      {run.nap.phone && <span className="font-mono whitespace-nowrap">{run.nap.phone}</span>}
      {run.nap.website && <span className="whitespace-nowrap">{run.nap.website}</span>}
    </div>
  );
}
