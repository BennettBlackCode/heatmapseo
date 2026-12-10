"use client";

import Link from "next/link";
import { CaretDown, CaretLeft, CaretRight, CaretUp } from "@phosphor-icons/react";
import { btnOutline, focusRing, SegmentedControl } from "@/components/ui/controls";
import { Bone, Loading } from "@/components/ui/skeleton";
import { fmtDate, fmtDateYear, pct, rank1 } from "@/lib/geogrid/format";
import { FIRST_DIR, pageButtons, PER_PAGE, type ListState, type ListView, type ScanRow, type SortKey } from "@/lib/geogrid/scan-list";
import { fmtNum } from "@/tools/geogrid/grid";
import { repeatLabel } from "@/tools/geogrid/schedule";
import { sourceOf, SOURCE_LABEL } from "@/tools/geogrid/scan";
import { MiniHeatmap } from "./rank-pin";
import { RepeatMark } from "./repeat-chip";

/*
 * Columns drop by the table's own width (a container query on `@container/tbl`), not the screen's:
 *   1040+    every column
 *   860+     the client moves under the keyword
 *   620+     the numbers and the date only
 *   under    phones: thumbnail, keyword and client, avg rank with its change
 */
const cols =
  "grid items-center gap-3.5 px-5 grid-cols-[36px_minmax(0,1.5fr)_minmax(0,1fr)_56px_54px_48px_64px_52px_120px_88px_36px] @max-[1039px]/tbl:grid-cols-[36px_minmax(0,1fr)_56px_54px_48px_64px_52px_120px_88px_36px] @max-[859px]/tbl:grid-cols-[36px_minmax(0,1fr)_56px_54px_48px_64px_88px]";
const phoneRow = "@max-[619px]/tbl:grid-cols-[40px_minmax(0,1fr)_auto] @max-[619px]/tbl:gap-x-3 @max-[619px]/tbl:gap-y-0.5 @max-[619px]/tbl:px-3.5 @max-[619px]/tbl:py-2.5 @max-[619px]/tbl:min-h-[60px]";
const hideClient = "@max-[1039px]/tbl:hidden";
const hideMid = "@max-[859px]/tbl:hidden";
const hidePhone = "@max-[619px]/tbl:hidden";

const tag = "inline-block rounded-md bg-chip px-1.5 font-mono text-micro leading-4 font-medium whitespace-nowrap text-fg-muted";
const runPill = "inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent-soft px-2 py-0.5 font-mono text-micro leading-4 font-medium whitespace-nowrap text-accent before:size-1.5 before:rounded-full before:bg-current before:content-[''] before:animate-[gg-pulse_1.4s_ease-in-out_infinite] motion-reduce:before:animate-none";

const COLS: { key: SortKey | null; name: string; cls: string; right?: boolean; tip?: string }[] = [
  { key: null, name: "", cls: "" },
  { key: "keyword", name: "Keyword", cls: "" },
  { key: "client", name: "Client", cls: hideClient },
  { key: "avg", name: "Avg rank", cls: "", right: true, tip: "Average map rank across the grid. Lower is better." },
  { key: "change", name: "Change", cls: "", right: true, tip: "Avg rank change since the scan before." },
  { key: "top3", name: "Top 3", cls: "", right: true, tip: "Share of grid points ranked 1 to 3." },
  { key: "vis", name: "Visibility", cls: "", right: true },
  { key: null, name: "Grid", cls: hideMid },
  { key: null, name: "Repeats", cls: hideMid },
  { key: "date", name: "Date", cls: "", right: true },
  { key: "n", name: "Scans", cls: hideMid, right: true, tip: "How many times this keyword has been scanned." },
];

/** Sticky column headers. Clicking one sorts by it, and again flips the direction. */
export function ScanHead({ sort, onSort }: { sort: ListState["sort"]; onSort: (s: ListState["sort"]) => void }) {
  return (
    <div className={`${cols} sticky top-[60px] z-20 h-10 rounded-t-[15px] border-b border-border bg-surface-2 text-caption font-semibold whitespace-nowrap text-fg-muted nav:top-16 @max-[619px]/tbl:hidden`}>
      {COLS.map((c, i) => {
        if (!c.key) return <span key={i} className={c.cls}>{c.name}</span>;
        const key = c.key;
        const on = sort.key === key;
        const Icon = on && sort.dir === "asc" ? CaretUp : CaretDown;
        return (
          <span key={i} className={`${c.cls} ${c.right ? "text-right" : ""}`}>
            <button
              type="button"
              title={c.tip}
              aria-label={`Sort by ${c.name}${on ? `, ${sort.dir === "asc" ? "ascending" : "descending"}` : ""}`}
              onClick={() => onSort(on ? { key, dir: sort.dir === "asc" ? "desc" : "asc" } : { key, dir: FIRST_DIR[key] })}
              className={`inline-flex items-center gap-1 rounded font-semibold hover:text-fg-strong ${on ? "text-fg-strong" : ""} ${c.right ? "flex-row-reverse" : ""} ${focusRing}`}
            >
              {c.name}
              <Icon weight="bold" className={`size-3 ${on ? "" : "invisible"}`} />
            </button>
          </span>
        );
      })}
    </div>
  );
}

function ChangeCell({ row }: { row: ScanRow }) {
  const na = "text-caption text-fg-subtle";
  if (row.kind === "none") return <span className={na}>–</span>;
  if (row.kind === "first") return <span className={na}>New</span>;
  if (row.change == null) return <span className={na}>–</span>;
  if (row.kind === "same") return <span className={`${na} font-mono`} title="No change">0.0</span>;
  const up = row.change > 0;
  return (
    <span className={`font-mono text-caption leading-none font-semibold whitespace-nowrap ${up ? "text-good" : "text-bad"}`}>
      <span aria-hidden className="text-[0.8em]">{up ? "▲" : "▼"}</span>
      <span className="sr-only">{up ? "Better by " : "Worse by "}</span>
      {Math.abs(row.change).toFixed(1)}
    </span>
  );
}

function RepeatCell({ row }: { row: ScanRow }) {
  const s = row.schedule;
  if (!s) return <span className={`text-caption text-icon ${hideMid}`} title="Not repeating">–</span>;
  return (
    <span className={`flex min-w-0 items-center gap-[7px] overflow-hidden text-caption text-fg-muted ${hideMid}`}>
      <RepeatMark schedule={s} />
      <span className="truncate">{s.active ? repeatLabel(s.rule) : "Paused"}</span>
    </span>
  );
}

/** One scan. The whole row opens it. */
export function ScanRowLink({ row, view }: { row: ScanRow; view: ListView }) {
  const { scan, m } = row;
  const running = scan.status === "running";
  const has = m.n > 0 && m.avgRank != null;
  const n = row.history.length;
  const source = sourceOf(scan);
  const flag = running ? (
    <span className={runPill} title={`Running: ${scan.points.length} of ${scan.total} points done`}>
      {scan.points.length}/{scan.total}
    </span>
  ) : scan.status === "partial" ? (
    <span className="inline-flex shrink-0 items-center rounded-full bg-warn-soft px-2 py-0.5 text-micro leading-4 font-medium whitespace-nowrap text-warn" title={`${scan.total - scan.points.filter((p) => !p.error).length} points did not come back`}>
      Incomplete
    </span>
  ) : null;
  const num = "text-right font-mono whitespace-nowrap";
  return (
    <Link href={`/tools/geogrid/${scan.id}`} className={`${cols} ${phoneRow} min-h-[52px] border-t border-line py-2 text-small transition-colors first:border-t-0 hover:bg-hover focus-visible:rounded-lg ${focusRing} focus-visible:ring-offset-0 @max-[619px]/tbl:first:rounded-t-[15px]`}>
      <span className="grid size-9 place-items-center rounded-lg bg-map-land p-1 @max-[619px]/tbl:row-span-2 @max-[619px]/tbl:size-10">
        <MiniHeatmap scan={scan} className="size-full" />
      </span>
      <span className="min-w-0 leading-[1.35] @max-[619px]/tbl:row-span-2">
        <span className="flex min-w-0 items-center gap-2">
          <b className="min-w-0 truncate font-semibold text-fg-strong">{scan.keyword}</b>
          {source !== "maps" && <i className={`${tag} font-sans not-italic text-fg`}>{SOURCE_LABEL[source]}</i>}
          {running ? <span className="hidden @max-[619px]/tbl:inline-flex">{flag}</span> : flag}
        </span>
        <span className="hidden truncate text-caption text-fg-muted @max-[1039px]/tbl:block">
          {scan.business.name}
          <span className="hidden @max-[619px]/tbl:inline"> · {fmtDate(scan.createdAt)}</span>
        </span>
      </span>
      <span className={`min-w-0 truncate whitespace-nowrap ${hideClient}`}>{scan.business.name}</span>
      <span className={`${num} font-semibold text-fg-strong @max-[619px]/tbl:col-start-3 @max-[619px]/tbl:row-start-1 @max-[619px]/tbl:self-end @max-[619px]/tbl:text-nav`}>{has ? rank1(m.avgRank) : "–"}</span>
      <span className="text-right whitespace-nowrap @max-[619px]/tbl:col-start-3 @max-[619px]/tbl:row-start-2 @max-[619px]/tbl:self-start">
        <ChangeCell row={row} />
      </span>
      <span className={`${num} ${hidePhone}`}>{has ? pct(m.solv) : "–"}</span>
      <span className={`${num} ${hidePhone}`}>{has ? pct(m.visibility) : "–"}</span>
      <span className={hideMid}>
        <i className={`${tag} not-italic`} title={`${row.grid}${scan.grid.shape === "circle" ? " circle" : ""}, ${fmtNum(scan.grid.spacing, 2)} ${scan.grid.unit} apart`}>
          {row.grid}
        </i>
      </span>
      <RepeatCell row={row} />
      <span className={`text-right whitespace-nowrap text-fg-muted ${hidePhone}`} title={fmtDateYear(scan.createdAt)}>
        {running ? flag : fmtDateYear(scan.createdAt)}
      </span>
      <span className={`${num} text-fg-subtle ${hideMid}`} title={view === "latest" ? `${n} scan${n === 1 ? "" : "s"} of this keyword` : `Scan ${row.idx} of ${n} for this keyword`}>
        {view === "latest" ? n : `${row.idx}/${n}`}
      </span>
    </Link>
  );
}

const pg = `grid h-8 min-w-8 place-items-center rounded-lg px-1.5 font-mono text-small leading-none font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${focusRing}`;

/** "Showing 51 to 100 of 412", rows per page, and numbered pages. */
export function Pager({ page, pages, from, to, total, per, onPage, onPer }: { page: number; pages: number; from: number; to: number; total: number; per: number; onPage: (p: number) => void; onPer: (n: number) => void }) {
  const b = "font-mono font-medium text-fg";
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-t border-border px-5 py-3 text-small text-fg-muted max-nav:justify-center max-nav:px-3.5">
      <span className="max-nav:w-full max-nav:text-center">
        Showing <b className={b}>{from + 1}</b> to <b className={b}>{to}</b> of <b className={b}>{total}</b>
      </span>
      <span className="flex items-center gap-2 text-caption text-fg-subtle max-nav:hidden">
        Rows
        <SegmentedControl size="sm" label="Rows per page" options={PER_PAGE.map((n) => ({ value: String(n), label: n }))} value={String(per)} onChange={(v) => onPer(Number(v))} />
      </span>
      {pages > 1 && (
        <nav aria-label="Pages" className="ml-auto flex items-center gap-1 max-nav:ml-0">
          <button type="button" aria-label="Previous page" disabled={page === 1} onClick={() => onPage(page - 1)} className={`${pg} text-fg-muted enabled:hover:bg-hover enabled:hover:text-fg`}>
            <CaretLeft weight="bold" className="size-3.5" />
          </button>
          {pageButtons(page, pages).map((p, i) =>
            p === 0 ? (
              <span key={`gap${i}`} aria-hidden className="w-5 text-center text-fg-subtle">
                …
              </span>
            ) : (
              <button key={p} type="button" aria-label={`Page ${p}`} aria-current={p === page ? "page" : undefined} onClick={() => onPage(p)} className={`${pg} ${p === page ? "bg-inverse text-inverse-fg" : "text-fg-muted hover:bg-hover hover:text-fg"}`}>
                {p}
              </button>
            ),
          )}
          <button type="button" aria-label="Next page" disabled={page === pages} onClick={() => onPage(page + 1)} className={`${pg} text-fg-muted enabled:hover:bg-hover enabled:hover:text-fg`}>
            <CaretRight weight="bold" className="size-3.5" />
          </button>
        </nav>
      )}
    </div>
  );
}

/** Nothing passes the filters. */
export function NoMatch({ onClear }: { onClear: () => void }) {
  return (
    <div className="grid justify-items-center px-6 pt-16 pb-[72px] text-center">
      <svg viewBox="0 0 100 100" aria-hidden className="mb-[18px] size-[76px] rounded-inset bg-surface-2 p-2.5">
        {Array.from({ length: 25 }, (_, i) => (
          <circle key={i} cx={10 + (i % 5) * 20} cy={10 + Math.floor(i / 5) * 20} r={i === 12 ? 7 : 3.2} style={{ fill: `var(--${i === 12 ? "icon" : "border-strong"})` }} />
        ))}
      </svg>
      <h2 className="text-[20px] font-medium text-fg-strong">No scans match</h2>
      <p className="mt-1.5 mb-[18px] text-small text-fg-muted">Try taking a filter off.</p>
      <button type="button" onClick={onClear} className={btnOutline}>
        Clear filters
      </button>
    </div>
  );
}

/** The page while scans load: the toolbar and a card of rows. */
export function ScanListSkeleton() {
  return (
    <Loading>
      <div className="mb-4 flex flex-wrap gap-2">
        <Bone className="h-9 w-[240px] rounded-[10px] max-nav:h-10 max-nav:w-full" />
        {[130, 120, 104, 132].map((w) => (
          <Bone key={w} className="h-9 rounded-[10px] max-nav:hidden" style={{ width: w }} />
        ))}
      </div>
      <div className="rounded-card border border-border bg-surface">
        <div className="h-10 rounded-t-[15px] border-b border-border bg-surface-2 max-sm:hidden" />
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex min-h-[52px] items-center gap-3.5 border-t border-line px-5 py-2 first:border-t-0 max-sm:px-3.5">
            <Bone className="size-9 shrink-0 rounded-lg" />
            <Bone className="h-3 w-[30%]" />
            <Bone className="ml-auto h-3 w-12" />
            <Bone className="h-3 w-20 max-sm:hidden" />
          </div>
        ))}
      </div>
    </Loading>
  );
}
