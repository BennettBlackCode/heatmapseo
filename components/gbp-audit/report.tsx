"use client";

import { useMemo, useState } from "react";
import { Check, Star, WarningCircle, X } from "@phosphor-icons/react";
import { Delta } from "@/components/geogrid/metrics";
import { focusRing, btnOutline, btnPrimary as uiBtnPrimary } from "@/components/ui/controls";
import { InfoTip, Tooltip } from "@/components/ui/tooltip";
import { fmtDate } from "@/lib/geogrid/format";
import { buildReport, scoreTone, type Cell, type Fix, type Report } from "@/tools/gbp-audit/report";
import type { Audit, AuditSummary, Profile } from "@/tools/gbp-audit/types";

export const btnGhost = btnOutline;
export const btnPrimary = uiBtnPrimary;
export const card = "rounded-card border border-border bg-surface";

/** The score uses the heatmap's own green, orange and red, so "good" looks the same everywhere. */
export const TONE_VAR = { good: "var(--rank-s1)", warn: "var(--rank-s5)", bad: "var(--rank-s7)" } as const;
const MAX_FIXES = 5;

/** The score as a ring: how full it is and its colour both say how the profile is doing. */
export function ScoreRing({ score, size = 132, stroke = 11, className = "" }: { score: number; size?: number; stroke?: number; className?: string }) {
  const r = 50 - stroke / 2;
  const c = 2 * Math.PI * r;
  const len = (Math.max(0, Math.min(100, score)) / 100) * c;
  return (
    <div className={`relative shrink-0 ${className}`} style={{ width: size, height: size }} role="img" aria-label={`Score ${score} out of 100`}>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth={stroke} style={{ stroke: "var(--track)" }} />
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${len} ${c - len}`} style={{ stroke: TONE_VAR[scoreTone(score)], transition: "stroke-dasharray .5s ease" }} />
      </svg>
      <span className="absolute inset-0 grid place-items-center font-semibold tracking-[-.04em] tabular-nums" style={{ fontSize: size * 0.34 }}>
        {score}
      </span>
    </div>
  );
}

function Tile({ name, value, tip }: { name: string; value: React.ReactNode; tip: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-inset bg-surface-2 px-3 pt-2.5 pb-3">
      <div className="flex items-center gap-0.5 text-caption font-medium whitespace-nowrap text-fg-muted">
        {name}
        <InfoTip label={name}>{tip}</InfoTip>
      </div>
      <div className="mt-1 font-mono text-[22px] leading-7 font-semibold tracking-[-.02em]">{value}</div>
    </div>
  );
}

function ScoreCard({ report, prev }: { report: Report; prev?: AuditSummary | null }) {
  return (
    <section aria-label="Score" className={`${card} p-5`}>
      <div className="flex items-center gap-5">
        <ScoreRing score={report.score} />
        <div className="min-w-0">
          <h2 className="flex items-center gap-0.5 text-title font-semibold">
            Score
            <InfoTip label="the score" width={272}>
              Out of 100. Every item in the table has a weight; reviews, the rating, categories and being claimed count most. Counts such as reviews and photos are measured against the competitors&apos; average, so the score says how this profile stands next to the ones it has to beat.
            </InfoTip>
          </h2>
          {prev && (
            <div className="mt-1 flex items-center gap-1.5 text-small font-medium">
              <Delta value={report.score - prev.score} whole since={fmtDate(prev.createdAt)} className="text-small" />
              {report.score === prev.score && <span>No change</span>}
              <span>since {fmtDate(prev.createdAt)}</span>
            </div>
          )}
        </div>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <Tile name="Competitors" value={report.rivalScore ?? "–"} tip="The average score of the competitors in this audit, measured the same way." />
        <Tile name="Gaps" value={report.fixes.length} tip="Items where this profile is behind the competitors or missing something Google shows." />
      </div>
    </section>
  );
}

function FixRow({ fix, n }: { fix: Fix; n: number }) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-chip font-mono text-caption font-semibold">{n}</span>
      <span className="flex min-w-0 flex-1 items-center gap-0.5">
        <span className="truncate text-small font-medium">{fix.title}</span>
        <InfoTip label={fix.title} width={272}>
          {fix.tip}
        </InfoTip>
      </span>
      <span className="flex shrink-0 items-baseline gap-1.5 text-small whitespace-nowrap tabular-nums">
        <span className={`max-w-[150px] truncate font-semibold text-bad ${isNumeric(fix.you) ? "font-mono" : ""}`}>{fix.you}</span>
        {fix.them && (
          <>
            <span className="text-caption font-medium">vs</span>
            <span className={`max-w-[150px] truncate font-medium ${isNumeric(fix.them) ? "font-mono" : ""}`}>{fix.them}</span>
          </>
        )}
      </span>
      <Tooltip focusable width={200} content={`Fixing this is worth about ${fix.points} point${fix.points === 1 ? "" : "s"} of the score.`}>
        <span className="inline-flex h-6 w-11 items-center justify-center rounded-full bg-good-soft font-mono text-caption font-semibold text-good max-sm:hidden">+{fix.points}</span>
      </Tooltip>
    </li>
  );
}

function FixCard({ report }: { report: Report }) {
  const [all, setAll] = useState(false);
  const shown = all ? report.fixes : report.fixes.slice(0, MAX_FIXES);
  return (
    <section aria-label="Fix first" className={`${card} flex flex-col p-5`}>
      <h2 className="flex items-center gap-0.5 text-title font-semibold">
        Fix first
        <InfoTip label="the fix list">The gaps worth the most score points, biggest first. The red value is yours; the one after “vs” is what the competitors have.</InfoTip>
      </h2>
      {shown.length ? (
        <ol className="mt-1.5 divide-y divide-border">
          {shown.map((fix, n) => (
            <FixRow key={fix.key} fix={fix} n={n + 1} />
          ))}
        </ol>
      ) : (
        <div className="grid flex-1 place-items-center py-8 text-center">
          <div>
            <div className="mx-auto grid size-10 place-items-center rounded-full bg-good-soft text-good">
              <Check weight="bold" className="size-[18px]" />
            </div>
            <p className="mt-3 text-small font-medium">Nothing to fix</p>
          </div>
        </div>
      )}
      {report.fixes.length > MAX_FIXES && (
        <button type="button" onClick={() => setAll((v) => !v)} className={`mt-1 self-start rounded-full px-2.5 py-1 text-caption font-medium underline decoration-border-strong underline-offset-2 hover:decoration-fg ${focusRing}`}>
          {all ? "Show fewer" : `Show all ${report.fixes.length}`}
        </button>
      )}
    </section>
  );
}

/** Pure numbers are set in the mono face; anything with words in it reads better in the text face. */
const isNumeric = (text: string) => /^[\d.,%/]+$/.test(text);

const PILL = { best: "bg-good-soft text-good", gap: "bg-bad-soft text-bad", plain: "" } as const;

function CellView({ cell, numeric }: { cell: Cell; numeric: boolean }) {
  const toned = cell.tone !== "plain";
  const body =
    cell.flag !== undefined ? (
      <span className={`inline-grid size-6 place-items-center rounded-full ${cell.flag ? "bg-good-soft text-good" : cell.tone === "gap" ? "bg-bad-soft text-bad" : "bg-chip"}`}>
        {cell.flag ? <Check weight="bold" className="size-3.5" aria-hidden /> : <X weight="bold" className="size-3" aria-hidden />}
        <span className="sr-only">{cell.text}</span>
      </span>
    ) : (
      <span title={numeric ? undefined : cell.text} className={`inline-block max-w-full truncate align-middle ${numeric ? "font-mono" : "tabular-nums"} ${toned ? `rounded-md px-2 py-0.5 font-semibold ${PILL[cell.tone]}` : "font-medium"}`}>
        {cell.text}
      </span>
    );
  if (!cell.more?.length) return body;
  return (
    <Tooltip focusable width={236} content={<span className="block">{cell.more.join(" · ")}</span>} className="inline-flex max-w-full">
      {body}
    </Tooltip>
  );
}

function ColumnHead({ name, score, href, you }: { name: string; score: number | null; href?: string; you?: boolean }) {
  return (
    <th scope="col" className={`px-3 pt-4 pb-3 text-left align-bottom font-normal ${you ? "bg-surface-2" : ""}`}>
      <span className="line-clamp-2 text-small leading-snug font-semibold" title={name}>
        {href ? (
          <a href={href} target="_blank" rel="noreferrer" className={`rounded underline-offset-2 hover:underline ${focusRing}`}>
            {name}
          </a>
        ) : (
          name
        )}
      </span>
      {score !== null && (
        <span className="mt-1.5 flex items-center gap-1.5 font-mono text-caption font-semibold">
          <i className="size-2 rounded-full" style={{ background: TONE_VAR[scoreTone(score)] }} />
          {score}
        </span>
      )}
    </th>
  );
}

const SOURCE: Record<Audit["competitorSource"], { label: string; tip: string }> = {
  scan: { label: "From geo-grid scan", tip: "The competitors are the businesses with the best average rank in this business's latest geo-grid scan: the listings it actually has to beat." },
  nearby: { label: "Nearby, same category", tip: "The competitors are the listings with the most reviews in the same primary category within 15 km." },
  given: { label: "Chosen competitors", tip: "The competitors were picked when the audit was set up." },
};

function HeadToHead({ audit, report }: { audit: Audit; report: Report }) {
  const rivals = audit.competitors;
  const source = SOURCE[audit.competitorSource];
  const numeric = isNumeric;
  return (
    <section aria-label="Head to head" className={`${card} overflow-hidden`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 pt-5 pb-1">
        <h2 className="flex-1 text-title font-semibold">Head to head</h2>
        {rivals.length > 0 && (
          <span className="inline-flex h-7 items-center gap-0.5 rounded-full bg-chip pr-1 pl-2.5 text-caption font-medium whitespace-nowrap">
            {source.label}
            {audit.competitorSource === "scan" && audit.sourceKeyword && <span className="ml-1 max-w-[160px] truncate">· {audit.sourceKeyword}</span>}
            <InfoTip label="how competitors were chosen">{source.tip}</InfoTip>
          </span>
        )}
      </div>
      <div className="scroll-quiet overflow-x-auto">
        <table className="w-full min-w-max border-separate border-spacing-0 text-small">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 w-[176px] bg-surface px-5 pt-4 pb-3 text-left align-bottom sm:min-w-[150px]">
                <span className="sr-only">Item</span>
              </th>
              <ColumnHead name={audit.subject.name} score={report.scores[0]} you />
              {rivals.length > 0 && <ColumnHead name="Competitor avg" score={report.rivalScore} />}
              {rivals.map((c, i) => (
                <ColumnHead key={c.key} name={c.name} score={report.scores[i + 1]} href={c.mapsUrl} />
              ))}
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" className="sticky left-0 z-10 border-t border-border bg-surface py-2.5 pr-2 pl-5 text-left font-medium whitespace-nowrap max-sm:max-w-[136px] max-sm:pl-4 max-sm:whitespace-normal">
                  <span className="inline-flex items-center gap-0.5">
                    {row.label}
                    <InfoTip label={row.label} width={260}>
                      {row.tip}
                    </InfoTip>
                  </span>
                </th>
                <td className="w-[150px] max-w-[190px] min-w-[128px] border-t border-border bg-surface-2 px-3 py-2.5">
                  <CellView cell={row.cells[0]} numeric={numeric(row.cells[0].text)} />
                </td>
                {rivals.length > 0 && (
                  <td className={`w-[150px] max-w-[190px] min-w-[128px] truncate border-t border-border px-3 py-2.5 font-medium ${numeric(row.avg) ? "font-mono" : ""}`} title={row.avg}>
                    {row.avg}
                  </td>
                )}
                {row.cells.slice(1).map((cell, i) => (
                  <td key={rivals[i].key} className="w-[150px] max-w-[190px] min-w-[128px] border-t border-border px-3 py-2.5">
                    <CellView cell={cell} numeric={numeric(cell.text)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function ProfileLine({ profile }: { profile: Pick<Profile, "rating" | "reviews" | "category" | "address"> }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small font-medium">
      {profile.rating != null && (
        <span className="inline-flex items-center gap-1 font-mono">
          <Star weight="fill" className="size-3.5 text-star" />
          {profile.rating.toFixed(1)}
          {profile.reviews != null && <span className="font-normal">({profile.reviews.toLocaleString("en-US")})</span>}
        </span>
      )}
      {profile.category && <span>{profile.category}</span>}
      {profile.address && <span className="min-w-0 truncate">{profile.address}</span>}
    </div>
  );
}

/** A lookup that didn't come back is said out loud, once, without taking over the page. */
export function NotesChip({ notes }: { notes: string[] }) {
  if (!notes.length) return null;
  return (
    <Tooltip
      focusable
      width={280}
      content={
        <span className="block space-y-1.5">
          {notes.map((n) => (
            <span key={n} className="block">
              {n}
            </span>
          ))}
        </span>
      }
      className="inline-flex shrink-0"
    >
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-warn-soft px-2.5 text-caption font-medium whitespace-nowrap text-warn">
        <WarningCircle weight="fill" className="size-3.5" />
        {notes.length} missing
      </span>
    </Tooltip>
  );
}

/**
 * The audit itself: score, fix list and the head-to-head table. Used by the
 * app's audit page and by the public share page, so it holds no actions.
 */
export function AuditReport({ audit, prev }: { audit: Audit; prev?: AuditSummary | null }) {
  const report = useMemo(() => buildReport(audit), [audit]);
  return (
    <div className="space-y-[18px]">
      <div className="grid gap-[18px] lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        <ScoreCard report={report} prev={prev} />
        <FixCard report={report} />
      </div>
      <HeadToHead audit={audit} report={report} />
    </div>
  );
}
