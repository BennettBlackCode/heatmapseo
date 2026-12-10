"use client";

import { useMemo, useState } from "react";
import { ArrowSquareOut, Intersect, MagnifyingGlass, SealCheck, Star, X } from "@phosphor-icons/react";
import { focusRing } from "@/components/ui/controls";
import { InfoTip, Tooltip } from "@/components/ui/tooltip";
import { fmtDate, fmtTime, pct } from "@/lib/geogrid/format";
import type { CompetitorStat } from "@/tools/geogrid/grid";
import { rankColors } from "@/tools/geogrid/scale";
import type { Place, Scan } from "@/tools/geogrid/types";
import { RankPin } from "./rank-pin";

/** The on-demand panel beside the map (a bottom sheet on phones). Holds the competitor list or one point's results. */
export function SidePanel({ label, sheet, underBar = true, children }: { label: string; sheet: boolean; underBar?: boolean; children: React.ReactNode }) {
  return (
    <aside
      aria-label={label}
      className={`gg-fade-up absolute z-30 flex flex-col overflow-hidden border-border bg-surface shadow-float dark:border-border-strong ${sheet ? "inset-x-0 bottom-0 h-[62%] rounded-t-card border-t" : `right-3 bottom-3 w-[372px] rounded-card border ${underBar ? "top-[76px]" : "top-3"}`}`}
    >
      {children}
    </aside>
  );
}

const CloseButton = ({ onClose }: { onClose: () => void }) => (
  <button type="button" aria-label="Close" onClick={onClose} className={`-mr-1.5 grid size-8 shrink-0 place-items-center rounded-full text-fg-muted hover:bg-hover hover:text-fg ${focusRing}`}>
    <X weight="bold" className="size-3.5" />
  </button>
);

function PlaceMeta({ place }: { place: Place }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-caption text-fg-muted">
      {place.rating != null && (
        <span className="inline-flex items-center gap-1 font-mono whitespace-nowrap">
          <Star weight="fill" className="size-3 text-star" />
          {place.rating.toFixed(1)}
          {place.reviews != null && ` (${place.reviews.toLocaleString("en-US")})`}
        </span>
      )}
      {place.category && <span className="truncate">{place.category}</span>}
    </span>
  );
}

const YouTag = () => <span className="shrink-0 rounded-md bg-inverse px-1.5 py-px text-[10.5px] font-semibold tracking-wide text-inverse-fg">YOU</span>;

/**
 * Grid-wide competitors. Click one to redraw the whole map from their point of view,
 * or use its overlay button to put their ranks on the map beside yours.
 */
export function CompetitorList({ scan, stats, viewIdx, onView, onClose, overlayIdx = null, onOverlay }: { scan: Scan; stats: CompetitorStat[]; viewIdx: number; onView: (idx: number) => void; onClose: () => void; overlayIdx?: number | null; onOverlay?: (idx: number) => void }) {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const position = useMemo(() => new Map(stats.map((s, n) => [s.idx, n + 1])), [stats]);
  const q = query.trim().toLowerCase();
  const filtered = q ? stats.filter((s) => scan.places[s.idx].name.toLowerCase().includes(q)) : stats;
  const shown = all || q ? filtered : filtered.slice(0, 25);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-5 pt-4 pb-3">
        <div className="flex items-center gap-1.5">
          <h2 className="text-title font-semibold">Competitors</h2>
          <span className="font-mono text-small font-medium">{stats.length}</span>
          <InfoTip label="competitors">Every business that showed up in this scan, best average rank first. Pick one to see the map from its side, or overlay its ranks on yours.</InfoTip>
          <span className="flex-1" />
          <CloseButton onClose={onClose} />
        </div>
        {stats.length > 12 && (
          <label className="mt-3 flex h-9 items-center gap-2 rounded-full bg-chip px-3 focus-within:ring-2 focus-within:ring-fg/70">
            <MagnifyingGlass weight="bold" className="size-3.5 text-icon" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a business" aria-label="Find a business in this scan" className="w-full bg-transparent text-small outline-none placeholder:text-fg-subtle" />
          </label>
        )}
      </div>
      {shown.length > 0 && (
        <div className="flex items-center gap-3 border-y border-border px-5 py-1.5 text-caption font-medium text-fg-muted">
          <span className="flex-1" />
          <span className="w-10 text-right">Top 3</span>
          <span className="w-[34px] text-center">Avg</span>
          {onOverlay && <span className="w-8" />}
        </div>
      )}
      <ul className="scroll-quiet min-h-0 flex-1 overflow-y-auto py-1.5">
        {shown.map((s) => {
          const place = scan.places[s.idx];
          const viewing = s.idx === viewIdx;
          const layered = s.idx === overlayIdx;
          return (
            <li key={place.key} className="flex items-center gap-1 px-2">
              <button type="button" aria-pressed={viewing} onClick={() => onView(s.idx)} className={`flex min-w-0 flex-1 items-center gap-3 rounded-[12px] px-3 py-2 text-left transition-colors ${focusRing} ${viewing ? "bg-selected" : "hover:bg-hover"}`}>
                <span className="w-6 shrink-0 font-mono text-caption">{position.get(s.idx)}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-small font-semibold">{place.name}</span>
                    {s.idx === scan.targetIdx && <YouTag />}
                    {place.claimed === false && <span className="shrink-0 rounded-md border border-border-strong px-1 text-[10.5px] font-medium">unclaimed</span>}
                  </span>
                  <PlaceMeta place={place} />
                </span>
                <span className="w-10 shrink-0 text-right font-mono text-caption font-medium">{pct(s.solv)}</span>
                <RankPin size={34} datum={{ kind: "rank", label: s.avgRank >= 99.5 ? "99+" : s.avgRank >= 10 ? s.avgRank.toFixed(0) : s.avgRank.toFixed(1), ...rankColors(s.avgRank) }} />
              </button>
              {onOverlay &&
                (s.idx === viewIdx ? (
                  <span className="w-8 shrink-0" />
                ) : (
                  <button
                    type="button"
                    aria-pressed={layered}
                    aria-label={layered ? `Hide ${place.name} from the map` : `Overlay ${place.name} on the map`}
                    title={layered ? "Hide overlay" : "Overlay on the map"}
                    onClick={() => onOverlay(s.idx)}
                    className={`grid size-8 shrink-0 place-items-center rounded-full transition-colors ${focusRing} ${layered ? "bg-rival text-rival-fg" : "text-fg hover:bg-hover"}`}
                  >
                    <Intersect weight={layered ? "fill" : "bold"} className="size-4" />
                  </button>
                ))}
            </li>
          );
        })}
        {!shown.length && <li className="px-5 py-8 text-center text-small">{q ? `Nothing matches “${query}”.` : scan.status === "running" ? "Still scanning…" : "No results yet."}</li>}
        {!all && !q && filtered.length > shown.length && (
          <li className="px-2 pt-1">
            <button type="button" onClick={() => setAll(true)} className={`w-full rounded-[12px] px-3 py-2.5 text-small font-medium hover:bg-hover ${focusRing}`}>
              Show all {filtered.length}
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

function RowDelta({ now, before }: { now: number; before: number | null | undefined }) {
  if (before === undefined) return null;
  if (before === null) return <span className="rounded-md bg-good-soft px-1.5 font-mono text-micro font-semibold text-good">new</span>;
  const d = before - now;
  if (d === 0) return null;
  return (
    <span className={`font-mono text-caption font-semibold ${d > 0 ? "text-good" : "text-bad"}`}>
      {d > 0 ? "↑" : "↓"}
      {Math.abs(d)}
    </span>
  );
}

/** Everything about one grid point: the rank there, what changed, and the full list. */
export function PointPanel({ scan, pointI, viewIdx, prev, onClose, onView }: { scan: Scan; pointI: number; viewIdx: number; prev?: Scan; onClose: () => void; onView: (idx: number) => void }) {
  const point = scan.points.find((p) => p.i === pointI);
  const subject = scan.places[viewIdx];
  const isYou = viewIdx === scan.targetIdx;

  // The same point in the previous scan, matched by listing key.
  const before = useMemo(() => {
    const p = prev?.points.find((x) => x.i === pointI && !x.error);
    if (!p || !prev) return null;
    return new Map(p.ranked.map((idx, n) => [prev.places[idx].key, n + 1]));
  }, [prev, pointI]);

  if (!point || point.error) {
    return (
      <div className="flex items-start gap-3 px-5 pt-4">
        <p className="flex-1 pt-1.5 text-small font-medium">{point?.error ? `This point failed: ${point.error}` : "This point hasn't been scanned yet."}</p>
        <CloseButton onClose={onClose} />
      </div>
    );
  }

  const at = point.ranked.indexOf(viewIdx);
  const rank = at === -1 ? null : at + 1;
  const was = before ? (before.get(subject.key) ?? null) : undefined;
  const moved = was === undefined || was === rank ? null : (was ?? scan.depth + 1) - (rank ?? scan.depth + 1);
  const mapsUrl = `https://www.google.com/maps/search/${encodeURIComponent(scan.keyword)}/@${point.lat},${point.lng},${scan.zoom}z`;
  const when = prev ? `${fmtDate(prev.createdAt)}${fmtDate(prev.createdAt) === fmtDate(scan.createdAt) ? `, ${fmtTime(prev.createdAt)}` : ""}` : "";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3.5 px-5 pt-4 pb-4">
        <RankPin rank={rank} size={46} />
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-baseline gap-x-2 text-title leading-snug font-semibold">
            {rank === null ? <>{isYou ? "Not" : `${subject.name}: not`} in the top {scan.depth}</> : <>{isYou ? "You rank" : `${subject.name} ranks`} #{rank}</>}
            {moved !== null && moved !== 0 && (
              <Tooltip focusable width={190} content={`${was === null ? "Not found" : `#${was}`} on ${when}.`}>
                <span className={`font-mono text-small font-semibold ${moved > 0 ? "text-good" : "text-bad"}`}>
                  {moved > 0 ? "↑" : "↓"}
                  {was === null ? "new" : rank === null ? "lost" : Math.abs(moved)}
                </span>
              </Tooltip>
            )}
          </h2>
          <a href={mapsUrl} target="_blank" rel="noreferrer" className={`mt-0.5 inline-flex items-center gap-1 rounded text-small font-medium text-fg-muted underline decoration-border-strong underline-offset-2 hover:text-fg hover:decoration-fg ${focusRing}`}>
            Google Maps <ArrowSquareOut weight="bold" className="size-3" />
          </a>
        </div>
        <span className="self-start">
          <CloseButton onClose={onClose} />
        </span>
      </div>
      <ol className="scroll-quiet min-h-0 flex-1 overflow-y-auto border-t border-border pt-1.5 pb-[84px]">{/* pb: the last rows scroll clear of the support chat bubble */}
        {point.ranked.map((idx, n) => {
          const place = scan.places[idx];
          const viewing = idx === viewIdx;
          return (
            <li key={place.key} className="px-2">
              <button type="button" onClick={() => onView(idx)} className={`flex w-full items-center gap-3 rounded-[12px] px-3 py-2 text-left transition-colors ${focusRing} ${viewing ? "bg-selected" : "hover:bg-hover"}`}>
                {viewing ? <RankPin rank={n + 1} size={26} /> : <span className="grid size-[26px] shrink-0 place-items-center font-mono text-caption font-medium">{n + 1}</span>}
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-small font-semibold">{place.name}</span>
                    {idx === scan.targetIdx && <YouTag />}
                    {place.claimed && idx !== scan.targetIdx && <SealCheck weight="fill" className="size-3.5 shrink-0 text-icon" aria-label="Claimed listing" />}
                  </span>
                  <PlaceMeta place={place} />
                </span>
                {before && <RowDelta now={n + 1} before={before.get(place.key) ?? null} />}
              </button>
            </li>
          );
        })}
        {!point.ranked.length && <li className="px-5 py-8 text-center text-small">No local results at this point.</li>}
      </ol>
    </div>
  );
}
