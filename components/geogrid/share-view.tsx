"use client";

import { useEffect, useMemo, useState } from "react";
import { LinkBreak, X } from "@phosphor-icons/react";
import { BrandCredit } from "@/components/branding/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { focusRing } from "@/components/ui/controls";
import { fmtDateYear, fmtTime } from "@/lib/geogrid/format";
import { useMediaQuery } from "@/lib/geogrid/hooks";
import { useViewSettings } from "@/lib/geogrid/view-settings";
import { activePoints, competitorStats, computeMetrics, ranksOf } from "@/tools/geogrid/grid";
import { rankPin, type PinDatum } from "@/tools/geogrid/scale";
import { SharedCitations } from "@/components/citations/shared";
import { SharedAudit } from "@/components/gbp-audit/shared-audit";
import { isRunLike as isCitationRunLike, type CitationRun } from "@/tools/citations/types";
import { isAuditLike, type Audit } from "@/tools/gbp-audit/types";
import { SharedReviews } from "@/components/reviews/shared";
import { isRunLike as isReviewRunLike, type ReviewRun } from "@/tools/reviews/types";
import { isScanLike } from "@/tools/geogrid/scan";
import type { Scan } from "@/tools/geogrid/types";
import { CompetitorList, PointPanel, SidePanel } from "./drawer";
import { GridMap, type GridMapHandle } from "./grid-map";
import { CompetitorsButton, MapControls } from "./map-chrome";
import { OpenChip, SummaryCard, type KeywordOption } from "./summary-card";
import { MapSkeleton } from "@/components/ui/skeleton";

const Brand = () => (
  <>
    <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
      <BrandCredit />
    </span>
    <div className="w-[96px]">
      <ThemeToggle />
    </div>
  </>
);

/**
 * The public, read-only view behind a share link: one scan, or one GBP audit.
 * It loads through /api/share/<token> only, so it works without the site
 * password and never touches the lists, settings or anything that costs money.
 */
export function ShareView({ token }: { token: string }) {
  const [state, setState] = useState<{ scan?: Scan; scans?: Scan[]; audit?: Audit; reviews?: ReviewRun; citations?: CitationRun; gone?: boolean }>({});

  useEffect(() => {
    let alive = true;
    fetch(`/api/share/${encodeURIComponent(token)}`)
      .then(async (r) => (r.ok ? ((await r.json()) as { scan?: unknown; scans?: unknown; audit?: unknown; reviews?: unknown; citations?: unknown }) : null))
      .then((body) => alive && setState(Array.isArray(body?.scans) && body.scans.length && body.scans.every(isScanLike) ? { scans: body.scans as Scan[] } : isScanLike(body?.scan) ? { scan: body.scan } : isAuditLike(body?.audit) ? { audit: body.audit } : isReviewRunLike(body?.reviews) ? { reviews: body.reviews } : isCitationRunLike(body?.citations) ? { citations: body.citations } : { gone: true }))
      .catch(() => alive && setState({ gone: true }));
    return () => {
      alive = false;
    };
  }, [token]);

  if (state.gone) {
    return (
      <div className="grid min-h-dvh place-items-center p-8 text-center">
        <div className="max-w-[320px]">
          <div className="mx-auto grid size-12 place-items-center rounded-full bg-chip">
            <LinkBreak weight="bold" className="size-5" />
          </div>
          <h1 className="mt-4 text-h2 font-semibold">This link is off</h1>
          <p className="mt-1.5 text-small leading-[1.5] text-fg-muted">Ask whoever sent it for a new one.</p>
        </div>
      </div>
    );
  }
  if (state.audit) return <SharedAudit audit={state.audit} />;
  if (state.reviews) return <SharedReviews run={state.reviews} />;
  if (state.citations) return <SharedCitations run={state.citations} />;
  if (state.scans) return <SharedScans scans={state.scans} />;
  if (!state.scan) return <div className="h-dvh"><MapSkeleton /></div>;
  return <SharedScan scan={state.scan} />;
}

/** A business link: every keyword's newest scan, switched in place like the app's keyword chips. */
function SharedScans({ scans }: { scans: Scan[] }) {
  const [id, setId] = useState(scans[0].id);
  const scan = scans.find((s) => s.id === id) ?? scans[0];
  const keywords = useMemo(() => scans.map((s) => ({ id: s.id, keyword: s.keyword, avgRank: computeMetrics([...ranksOf(s, s.targetIdx).values()], s.depth).avgRank })), [scans]);
  return <SharedScan scan={scan} keywords={keywords} onPickKeyword={setId} />;
}

export function SharedScan({ scan, keywords, onPickKeyword }: { scan: Scan; keywords?: KeywordOption[]; onPickKeyword?: (id: string) => void }) {
  const settings = useViewSettings();
  const desktop = useMediaQuery("(min-width: 1024px)");
  const [viewKey, setViewKey] = useState<string | null>(null);
  const [point, setPoint] = useState<number | null>(null);
  const [rivalsOpen, setRivalsOpen] = useState(false);
  const [handle, setHandle] = useState<GridMapHandle | null>(null);

  const found = viewKey ? scan.places.findIndex((p) => p.key === viewKey) : -1;
  const viewIdx = found === -1 ? scan.targetIdx : found;
  const asCompetitor = viewIdx !== scan.targetIdx;
  const subject = scan.places[viewIdx];
  const target = scan.places[scan.targetIdx];

  const points = useMemo(() => activePoints(scan.grid), [scan.grid]);
  const ranks = useMemo(() => ranksOf(scan, viewIdx), [scan, viewIdx]);
  const pins = useMemo(() => {
    const out = new Map<number, PinDatum>();
    for (const p of points) out.set(p.i, ranks.has(p.i) ? rankPin(ranks.get(p.i)) : { kind: "off", label: "", title: "No data at this point" });
    return out;
  }, [points, ranks]);
  const metrics = useMemo(() => computeMetrics([...ranks.values()], scan.depth), [ranks, scan.depth]);
  const stats = useMemo(() => competitorStats(scan), [scan]);
  const viewAs = (idx: number) => setViewKey(idx === scan.targetIdx || idx === viewIdx ? null : scan.places[idx].key);
  const selected = point !== null && points.some((p) => p.i === point) ? point : null;
  const panelOpen = selected !== null || rivalsOpen;

  return (
    <div data-palette={settings.palette} className="relative h-dvh overflow-hidden bg-bg">
      <GridMap
        className="absolute inset-0"
        grid={scan.grid}
        points={points}
        pins={pins}
        glow={settings.glow}
        palette={settings.palette}
        selected={selected}
        onPinClick={(i) => setPoint((cur) => (cur === i ? null : i))}
        business={scan.business}
        spot={asCompetitor && subject.lat != null && subject.lng != null ? { lat: subject.lat, lng: subject.lng, label: subject.name } : null}
        popKey={`${scan.id}|${subject.name}`}
        padding={desktop ? { top: 78, right: panelOpen ? 420 : 76, bottom: 48, left: 400 } : { top: 64, right: 22, bottom: 190, left: 22 }}
        zoomOut={desktop ? 0.35 : 0}
        onReady={setHandle}
      />

      {asCompetitor && (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-3 max-lg:pr-16 lg:pl-[372px]">
          <div className="gg-fade-up pointer-events-auto flex max-w-full items-center gap-2 rounded-full bg-inverse py-1.5 pr-1.5 pl-4 text-small font-medium text-inverse-fg shadow-float">
            <span className="truncate">{subject.name}</span>
            <button type="button" aria-label={`Back to ${target.name}`} onClick={() => setViewKey(null)} className={`grid size-7 shrink-0 place-items-center rounded-full bg-inverse-fg/15 hover:bg-inverse-fg/25 ${focusRing}`}>
              <X weight="bold" className="size-3" />
            </button>
          </div>
        </div>
      )}

      <div className={`absolute top-3 z-10 flex flex-col items-end gap-2 transition-[right] duration-300 ${desktop && panelOpen ? "right-[396px]" : "right-3"}`}>
        {!panelOpen && <CompetitorsButton count={stats.length} onClick={() => setRivalsOpen(true)} />}
        <MapControls handle={handle} grid={scan.grid} />
      </div>

      <SummaryCard
        name={subject.name}
        rating={subject.rating}
        reviews={subject.reviews}
        demo={scan.provider === "mock"}
        keywords={keywords ?? [{ id: scan.id, keyword: scan.keyword, avgRank: metrics.avgRank }]}
        onPickKeyword={onPickKeyword}
        currentKeywordId={scan.id}
        m={metrics}
        depth={scan.depth}
        meta={
          <>
            <span>{fmtDateYear(scan.createdAt)}</span>
            <span className="font-mono font-normal">{fmtTime(scan.createdAt)}</span>
            <OpenChip open={scan.openAtScan} />
          </>
        }
        actions={<Brand />}
        sheet={!desktop}
        underBar={false}
      />

      {panelOpen && (
        <SidePanel label={selected !== null ? "Results at this point" : "Competitors"} sheet={!desktop} underBar={false}>
          {selected !== null ? <PointPanel key={selected} scan={scan} pointI={selected} viewIdx={viewIdx} onClose={() => setPoint(null)} onView={viewAs} /> : <CompetitorList scan={scan} stats={stats} viewIdx={viewIdx} onView={viewAs} onClose={() => setRivalsOpen(false)} />}
        </SidePanel>
      )}
    </div>
  );
}
