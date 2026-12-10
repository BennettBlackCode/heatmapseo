"use client";

import { useMemo } from "react";
import { Compass, GridNine, IdentificationCard, ShieldCheck, Star, StarHalf, Storefront } from "@phosphor-icons/react";
import { ScoreRing } from "@/components/gbp-audit/report";
import { GridMap } from "@/components/geogrid/grid-map";
import { InfoTip } from "@/components/ui/tooltip";
import { fmtDateYear, pct } from "@/lib/geogrid/format";
import { activePoints, describeGrid, ranksOf } from "@/tools/geogrid/grid";
import { rankPin, type PinDatum } from "@/tools/geogrid/scale";
import { buildProspectReport, type CompetitorRow, type KeywordResult, type Move, type MoveArea, type ProspectReport as Report } from "@/tools/prospects/report";
import type { ProspectBundle } from "@/tools/prospects/types";

const card = "rounded-card border border-border bg-surface";
const big = "font-mono text-[26px] leading-9 font-semibold tracking-[-.03em] sm:text-[30px]";
const rank1 = (v: number | null | undefined) => (v == null ? "–" : v.toFixed(1));

/** Name, (i), big number: every headline figure on the report. */
function Figure({ name, tip, value, sub }: { name: string; tip: React.ReactNode; value: string; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-inset bg-surface-2 px-3.5 pt-3 pb-3.5">
      <div className="flex items-center gap-0.5 text-small font-medium whitespace-nowrap">
        <span className="truncate">{name}</span>
        <InfoTip label={name}>{tip}</InfoTip>
      </div>
      <div className={`mt-1 ${big}`}>{value}</div>
      {sub && <div className="mt-0.5 truncate text-caption font-medium">{sub}</div>}
    </div>
  );
}

const VERDICT_TONE = { Strong: "bg-good-soft text-good", Fair: "bg-warn-soft text-warn", Weak: "bg-bad-soft text-bad", Poor: "bg-bad-soft text-bad" } as const;

function ScoreCard({ r, reviews }: { r: Report; reviews: { you: number | null; them: number | null } }) {
  return (
    <section aria-label="Local Visibility score" className={`${card} p-5 sm:p-[22px]`}>
      <div className="grid items-center gap-6 lg:grid-cols-[auto_minmax(0,1fr)]">
        <div className="flex items-center gap-5">
          {r.score == null ? <div className="grid size-[132px] shrink-0 place-items-center rounded-full border-[11px] border-track font-mono text-h2 font-semibold">–</div> : <ScoreRing score={r.score} />}
          <div className="min-w-0">
            <h2 className="flex items-center gap-0.5 text-title font-semibold">
              Local Visibility
              <InfoTip label="the Local Visibility score" width={300}>
                Out of 100, from what was measured: map-pack visibility over every grid point (40), share of points in the top 3 (20), reviews and rating next to the three best-ranking competitors (20) and the Business Profile audit score (20). A part with no data is left out and the rest re-weighted.
              </InfoTip>
            </h2>
            {r.verdict && <span className={`mt-2 inline-flex h-7 items-center rounded-full px-2.5 text-small font-semibold ${VERDICT_TONE[r.verdict]}`}>{r.verdict}</span>}
            {r.parts.length > 0 && (
              <dl className="mt-3 grid min-w-[150px] gap-x-4 gap-y-1 sm:grid-cols-2">
                {r.parts.map((p) => (
                  <div key={p.key} className="flex items-baseline justify-between gap-2 text-caption font-medium">
                    <dt>{p.label}</dt>
                    <dd className="font-mono">{Math.round(p.value * 100)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Figure name="Avg map rank" tip="The business's average position in the Google Maps results across every grid point and keyword. Not found counts as 21." value={rank1(r.overall.avgRank)} />
          <Figure name="Top 3" tip="Share of grid points where the business shows in the map pack's top 3: the three listings most searchers see." value={r.overall.n ? pct(r.overall.solv) : "–"} />
          <Figure name="Reviews" tip="The business's Google reviews, and the average of the three best-ranking competitors." value={reviews.you == null ? "–" : reviews.you.toLocaleString("en-US")} sub={reviews.them != null && `Top 3: ${Math.round(reviews.them).toLocaleString("en-US")}`} />
          <Figure name="GBP score" tip="The Business Profile audit score out of 100, measured against nearby competitors in the same category." value={r.auditScore == null ? "–" : String(r.auditScore)} sub={r.rivalAuditScore != null && `Competitors: ${r.rivalAuditScore}`} />
        </div>
      </div>
    </section>
  );
}

const AREA_ICON: Record<MoveArea, React.ElementType> = { maps: GridNine, coverage: Compass, reviews: Star, rating: StarHalf, profile: IdentificationCard, hold: ShieldCheck };
const IMPACT_TONE = { High: "bg-accent-soft text-accent", Medium: "bg-chip text-fg", Low: "bg-chip text-fg" } as const;

function MoveCard({ m, n }: { m: Move; n: number }) {
  const Icon = AREA_ICON[m.area];
  return (
    <li className={`${card} flex flex-col p-[18px]`}>
      <div className="flex items-center gap-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-inverse text-inverse-fg">
          <Icon weight="fill" className="size-4" />
        </span>
        <span className="font-mono text-caption font-semibold">{String(n).padStart(2, "0")}</span>
        <span className={`ml-auto inline-flex h-6 items-center rounded-full px-2 text-caption font-medium ${IMPACT_TONE[m.impact]}`}>{m.impact} impact</span>
      </div>
      <h3 className="mt-3.5 flex items-start gap-0.5 text-title leading-snug font-semibold">
        <span className="min-w-0">{m.title}</span>
        <InfoTip label={m.title} width={288}>
          {m.tip}
        </InfoTip>
      </h3>
      <div className="mt-auto pt-3.5">
        <div className="text-nav font-semibold">{m.you}</div>
        {m.them && <div className="mt-0.5 truncate text-small font-medium">{m.them}</div>}
      </div>
    </li>
  );
}

function KeywordMap({ k }: { k: KeywordResult }) {
  const scan = k.scan;
  const points = useMemo(() => activePoints(scan.grid), [scan.grid]);
  const pins = useMemo(() => {
    const ranks = ranksOf(scan, scan.targetIdx);
    const out = new Map<number, PinDatum>();
    for (const p of points) out.set(p.i, ranks.has(p.i) ? rankPin(ranks.get(p.i)) : rankPin(undefined));
    return out;
  }, [scan, points]);
  const waiting = scan.points.length < scan.total;
  return (
    <article className={`${card} overflow-hidden`}>
      <header className="flex items-start gap-3 px-[18px] pt-4 pb-3">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-title font-semibold">{k.keyword}</h3>
          <div className="mt-0.5 truncate text-caption font-medium">{describeGrid(scan.grid)}</div>
        </div>
        {waiting ? (
          <span className="mt-0.5 inline-flex h-7 shrink-0 items-center rounded-full bg-accent-soft px-2.5 font-mono text-caption font-semibold text-accent">
            {scan.points.length}/{scan.total}
          </span>
        ) : (
          <div className="shrink-0 text-right">
            <div className="flex items-center justify-end gap-0.5 text-caption font-medium">
              Avg rank
              <InfoTip label="average rank">Average map position over the grid. Not found counts as {scan.depth + 1}.</InfoTip>
            </div>
            <div className="font-mono text-stat leading-8 font-semibold tracking-[-.02em]">{rank1(k.m.avgRank)}</div>
          </div>
        )}
      </header>
      <div className="relative aspect-square bg-map-land">
        <GridMap className="absolute inset-0" grid={scan.grid} points={points} pins={pins} business={scan.business} padding={{ top: 44, right: 44, bottom: 44, left: 44 }} fitKey={scan.id} onReady={(h) => h?.map.scrollZoom.disable()} />
      </div>
      <dl className="grid grid-cols-3 divide-x divide-border border-t border-border">
        {[
          ["Top 3", k.m.n ? pct(k.m.solv) : "–"],
          ["Found", k.m.n ? pct(k.m.foundPct) : "–"],
          ["Leader", k.leader ? pct(k.leader.solv) : "–"],
        ].map(([name, value]) => (
          <div key={name} className="px-3 py-2.5 text-center">
            <dt className="text-caption font-medium">{name}</dt>
            <dd className="font-mono text-nav font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {k.leader && <div className="truncate border-t border-border px-[18px] py-2.5 text-caption font-medium">Leader · {k.leader.name}</div>}
    </article>
  );
}

function Competitors({ rows }: { rows: CompetitorRow[] }) {
  if (!rows.length) return null;
  const th = "px-3 py-2.5 text-left text-caption font-semibold whitespace-nowrap first:pl-5 last:pr-5";
  const td = "px-3 py-3 whitespace-nowrap first:pl-5 last:pr-5";
  return (
    <section aria-label="Competitors" className={`${card} overflow-hidden`}>
      <h2 className="flex items-center gap-0.5 px-5 pt-[18px] pb-2 text-title font-semibold">
        Competitors
        <InfoTip label="competitors" width={280}>
          The listings that rank best in the same grids, ordered by average map position across every keyword. Rating and reviews are what Google showed during the scan.
        </InfoTip>
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-small">
          <thead className="border-y border-border bg-surface-2">
            <tr>
              <th className={th}>Business</th>
              <th className={`${th} text-right`}>Rating</th>
              <th className={`${th} text-right`}>Reviews</th>
              <th className={`${th} text-right`}>Avg rank</th>
              <th className={`${th} text-right`}>Top 3</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((c, i) => (
              <tr key={c.key} className={c.you ? "bg-accent-soft" : ""}>
                <td className={`${td} max-w-[280px]`}>
                  <span className="flex items-center gap-2.5">
                    <span className="w-4 shrink-0 font-mono text-caption font-semibold">{i + 1}</span>
                    <span className="truncate font-semibold">{c.name}</span>
                    {c.you && <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-accent px-1.5 text-micro font-semibold text-accent-fg">You</span>}
                  </span>
                </td>
                <td className={`${td} text-right font-mono`}>
                  {c.rating == null ? (
                    "–"
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <Star weight="fill" className="size-3 text-star" />
                      {c.rating.toFixed(1)}
                    </span>
                  )}
                </td>
                <td className={`${td} text-right font-mono`}>{c.reviews == null ? "–" : c.reviews.toLocaleString("en-US")}</td>
                <td className={`${td} text-right font-mono font-semibold`}>{c.avgRank.toFixed(1)}</td>
                <td className={`${td} text-right font-mono`}>{pct(c.solv)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * The prospect report itself: the same component in the dashboard and behind
 * the share link. `header` sits above the title (crumbs and buttons, or the
 * agency's mark); `footer` below everything.
 */
export function ProspectReport({ bundle, header, footer }: { bundle: ProspectBundle; header?: React.ReactNode; footer?: React.ReactNode }) {
  const { prospect, scans, audit } = bundle;
  const r = useMemo(() => buildProspectReport(scans, audit, prospect.keywords), [scans, audit, prospect.keywords]);
  const b = prospect.business;
  const you = r.competitors.find((c) => c.you);
  const top3 = r.competitors.filter((c) => !c.you).slice(0, 3).map((c) => c.reviews).filter((v): v is number => v != null);
  const reviews = { you: you?.reviews ?? audit?.subject.reviews ?? b.reviews ?? null, them: top3.length ? top3.reduce((a, c) => a + c, 0) / top3.length : null };

  return (
    <>
      {header}
      <header className="mt-[26px] mb-[22px] flex items-start gap-4">
        <span className="mt-1 grid size-12 shrink-0 place-items-center rounded-full bg-inverse text-inverse-fg max-sm:hidden">
          <Storefront weight="fill" className="size-[22px]" />
        </span>
        <div className="min-w-0">
          <h1 className="text-[30px] leading-[1.15] font-medium tracking-[-.03em] md:text-display">{b.name}</h1>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 text-small font-medium">
            {b.rating != null && (
              <span className="inline-flex items-center gap-1 font-mono">
                <Star weight="fill" className="size-3.5 text-star" />
                {b.rating.toFixed(1)}
                {b.reviews != null && ` (${b.reviews.toLocaleString("en-US")})`}
              </span>
            )}
            {b.category && <span>{b.category}</span>}
            {b.address && <span className="truncate">{b.address}</span>}
            <span className="inline-flex h-6 items-center rounded-full bg-chip px-2 text-caption font-medium">{fmtDateYear(prospect.createdAt)}</span>
          </div>
        </div>
      </header>

      <ScoreCard r={r} reviews={reviews} />

      {r.moves.length > 0 && (
        <section aria-label="Next moves" className="mt-9">
          <h2 className="mb-3.5 flex items-center gap-0.5 text-h2 font-semibold">
            Next moves
            <InfoTip label="next moves" width={272}>
              The biggest gaps the scans and audit found, most valuable first. Each one quotes the numbers behind it.
            </InfoTip>
          </h2>
          <ol className="grid gap-[14px] sm:grid-cols-2 xl:grid-cols-4">
            {r.moves.map((m, i) => (
              <MoveCard key={m.key} m={m} n={i + 1} />
            ))}
          </ol>
        </section>
      )}

      <section aria-label="Heatmaps" className="mt-9">
        <h2 className="mb-3.5 flex items-center gap-0.5 text-h2 font-semibold">
          Heatmaps
          <InfoTip label="heatmaps" width={272}>
            Where the business ranks in Google Maps when someone searches from each point of the grid. Green is the top 3; red is far down or not found.
          </InfoTip>
        </h2>
        <div className={`grid gap-[18px] ${r.keywords.length > 1 ? "md:grid-cols-2" : "max-w-[640px]"} ${r.keywords.length > 2 ? "xl:grid-cols-3" : ""}`}>
          {r.keywords.map((k) => (
            <KeywordMap key={k.keyword} k={k} />
          ))}
        </div>
      </section>

      <div className="mt-9">
        <Competitors rows={r.competitors} />
      </div>

      {footer && <div className="mt-10">{footer}</div>}
    </>
  );
}

