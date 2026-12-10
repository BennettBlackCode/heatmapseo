"use client";

import { useEffect, useMemo, useState } from "react";
import { CaretLeft, CaretRight, Check, DownloadSimple, X } from "@phosphor-icons/react";
import { BrandMark, useBranding } from "@/components/branding/brand";
import { Change } from "@/components/clients/parts";
import { ScoreRing } from "@/components/gbp-audit/report";
import { GridMap, type GridMapHandle } from "@/components/geogrid/grid-map";
import { MapControls } from "@/components/geogrid/map-chrome";
import { MiniHeatmap, RankPin } from "@/components/geogrid/rank-pin";
import { ThemeToggle } from "@/components/theme-toggle";
import { btnOutline, focusRing } from "@/components/ui/controls";
import { summarySentence, type PortalData, type PortalKeyword, type PortalRivals } from "@/lib/clients/portal";
import { fmtDate, fmtDateYear, pct } from "@/lib/geogrid/format";
import { activePoints, computeMetrics, gridLabel, ranksOf } from "@/tools/geogrid/grid";
import { fromSummary } from "@/tools/geogrid/scan";
import { rankPin, type PinDatum } from "@/tools/geogrid/scale";
import type { Scan } from "@/tools/geogrid/types";
import { KeywordChart, TrendChart } from "./charts";

const card = "rounded-card border border-border bg-surface";
const nextFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" });
const metricsOf = (s: Scan) => computeMetrics([...ranksOf(s, s.targetIdx).values()], s.depth);

function SectionHead({ title, sub, small = false }: { title: string; sub?: string; small?: boolean }) {
  return (
    <div className="mb-[18px] flex flex-col gap-1">
      <h2 className={`leading-[1.2] font-medium tracking-[-.025em] text-fg-strong ${small ? "text-[22px]" : "text-[26px] max-nav:text-[22px]"}`}>{title}</h2>
      {sub && <p className="text-small text-fg-muted">{sub}</p>}
    </div>
  );
}

/* ───────────── Top bar and hero ───────────── */

const NAV: { id: string; label: string; on: (d: PortalData) => boolean }[] = [
  { id: "trend", label: "Rank trend", on: (d) => d.sections.trend },
  { id: "heatmaps", label: "Heatmaps", on: (d) => d.sections.heatmaps },
  { id: "kw-trend", label: "By keyword", on: (d) => d.sections.trend && d.keywords.length > 1 },
  { id: "profile", label: "Google profile", on: (d) => d.sections.audit },
  { id: "reviews", label: "Reviews", on: (d) => d.sections.reviews },
  { id: "citations", label: "Citations", on: (d) => d.sections.citations },
  { id: "ai", label: "AI answers", on: (d) => d.sections.ai },
];

function TopBar({ data }: { data: PortalData }) {
  const b = useBranding();
  const links = NAV.filter((n) => n.on(data));
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    const spy = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) setCurrent(en.target.id);
    }, { rootMargin: "-30% 0px -60% 0px" });
    document.querySelectorAll("section[id]").forEach((s) => spy.observe(s));
    return () => spy.disconnect();
  }, []);
  const mark = <BrandMark />;
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-[14px] print:static">
      <div className="mx-auto flex h-16 max-w-[1184px] items-center gap-5 px-8 max-nav:h-auto max-nav:flex-wrap max-nav:gap-x-3 max-nav:gap-y-0 max-nav:px-4">
        <div className="flex min-w-0 shrink-0 items-center max-nav:h-14 max-nav:flex-1">
          {b.footerUrl ? (
            <a href={b.footerUrl} target="_blank" rel="noreferrer" className={`flex min-w-0 rounded-md hover:opacity-80 ${focusRing}`}>
              {mark}
            </a>
          ) : (
            mark
          )}
        </div>
        <nav aria-label="Sections" className="scroll-quiet flex min-w-0 flex-1 justify-center gap-0.5 overflow-x-auto print:hidden max-nav:order-3 max-nav:-mx-4 max-nav:w-[calc(100%+32px)] max-nav:flex-none max-nav:justify-start max-nav:border-t max-nav:border-line max-nav:px-3 max-nav:py-1.5">
          {links.length > 1 &&
            links.map((l) => (
              <a key={l.id} href={`#${l.id}`} aria-current={current === l.id ? "true" : undefined} className={`shrink-0 rounded-lg px-[11px] py-1.5 text-small font-medium whitespace-nowrap transition-colors ${focusRing} ${current === l.id ? "bg-chip text-fg-strong" : "text-fg-muted hover:bg-hover hover:text-fg"}`}>
                {l.label}
              </a>
            ))}
        </nav>
        <ThemeToggle className="print:hidden" />
      </div>
    </header>
  );
}

function Hero({ data }: { data: PortalData }) {
  const parts = data.summary ? summarySentence(data.summary) : [];
  const n = data.keywords.length;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-5 border-b border-line pb-8 max-[720px]:grid-cols-1">
      <div>
        <h1 className="text-[46px] leading-[1.05] font-medium tracking-[-.035em] [overflow-wrap:anywhere] text-fg-strong max-nav:text-[34px]">{data.name}</h1>
        <div className="mt-3 flex flex-wrap gap-x-[26px] gap-y-1.5 text-small text-fg-muted">
          {data.updatedAt && (
            <span className="inline-flex items-center gap-2">
              <em aria-hidden className="text-[16px] leading-none not-italic">📅</em>Updated {fmtDateYear(data.updatedAt)}
            </span>
          )}
          {n > 0 && (
            <span className="inline-flex items-center gap-2">
              <em aria-hidden className="text-[16px] leading-none not-italic">🔍</em>
              {n} keyword{n === 1 ? "" : "s"}
            </span>
          )}
          {data.nextAt && (
            <span className="inline-flex items-center gap-2">
              <em aria-hidden className="text-[16px] leading-none not-italic">🔄</em>Next update {nextFmt.format(new Date(data.nextAt))}
            </span>
          )}
        </div>
        {parts.length > 0 && (
          <p className="mt-[22px] max-w-[720px] text-[20px] leading-[1.45] tracking-[-.01em] text-fg-muted max-nav:text-[18px]">
            {parts.map((p, i) => (
              <span key={i} className={p.tone === "good" ? "font-medium text-good" : p.tone === "bad" ? "font-medium text-bad" : p.tone === "strong" ? "font-medium text-fg-strong" : undefined}>
                {p.text}
              </span>
            ))}
          </p>
        )}
      </div>
      {data.pdf && (
        <button type="button" onClick={() => window.print()} className={`${btnOutline} !h-10 !px-4 print:hidden`}>
          <DownloadSimple weight="bold" className="size-4" /> Download PDF
        </button>
      )}
    </div>
  );
}

/* ───────────── Rank trend ───────────── */

function Trend({ data }: { data: PortalData }) {
  const vals = data.trend.filter((v): v is number => v !== null);
  const now = vals[vals.length - 1];
  const prev = data.trend.length > 1 ? data.trend[data.trend.length - 2] : null;
  const d = prev === null ? null : prev - now;
  return (
    <section id="trend" className="mt-8 scroll-mt-[84px] max-nav:scroll-mt-[124px]">
      <SectionHead title="How your rank moved" sub="Your average rank over all keywords, week by week." />
      <div className={`${card} px-6 pt-[22px] pb-4 max-nav:p-4`}>
        <div className="mb-1.5 flex flex-wrap items-end justify-between gap-x-9 gap-y-3 border-b border-line pb-[18px]">
          <div>
            <small className="mb-1.5 block text-small text-fg-muted">Average rank</small>
            <div className="flex items-center gap-3">
              <b className="font-mono text-[40px] leading-none font-semibold tracking-[-.03em] text-fg-strong">{now.toFixed(1)}</b>
              {d !== null && Math.abs(d) >= 0.05 && (
                <span className={`inline-flex h-7 items-center rounded-full px-[11px] text-[13px] font-semibold ${d > 0 ? "bg-good-soft text-good" : "bg-bad-soft text-bad"}`}>
                  {d > 0 ? "▲" : "▼"} {Math.abs(d).toFixed(1)} since last week
                </span>
              )}
              {d !== null && Math.abs(d) < 0.05 && <span className="inline-flex h-7 items-center rounded-full bg-chip px-[11px] text-[13px] font-semibold">Same as last week</span>}
            </div>
          </div>
          <p className="flex items-center gap-2 text-caption text-fg-subtle">
            <span className="h-0.5 w-[18px] rounded-sm bg-accent" />
            Higher on the chart is better. 1 is the top spot.
          </p>
        </div>
        <TrendChart weeks={data.weeks} values={data.trend} />
      </div>
    </section>
  );
}

/* ───────────── Heatmaps ───────────── */

function LegendDot({ color, none = false }: { color?: string; none?: boolean }) {
  return <i className={`size-3 shrink-0 rounded-full ${none ? "bg-rank-none shadow-[inset_0_0_0_1px_var(--border-strong)]" : ""}`} style={color ? { background: color } : undefined} />;
}

function Rivals({ rivals, keyword, name }: { rivals: PortalRivals; keyword: string; name: string }) {
  const pin = (avg: number, place: number): PinDatum => ({ ...rankPin(Math.max(1, Math.round(avg))), label: String(place), first: false });
  const row = "flex items-center gap-2.5 border-t border-line py-2 text-small";
  return (
    <div className={`${card} px-4 pt-3.5 pb-2`}>
      <h3 className="text-small leading-[1.4] font-semibold text-fg-strong">
        {rivals.you.place === 1 ? "You rank first here" : "Who ranks above you"}
        <small className="block text-caption font-medium text-fg-muted">For &ldquo;{keyword}&rdquo;, by average rank</small>
      </h3>
      <ol className="mt-2 grid grid-cols-[minmax(0,1fr)]">
        {rivals.top
          .filter((r) => r.place < rivals.you.place || rivals.you.place === 1)
          .map((r) => (
            <li key={r.place} className={row}>
              <RankPin datum={pin(r.avg, r.place)} size={22} />
              <span className="min-w-0 flex-1 truncate">{r.name}</span>
              <b className="font-mono font-semibold text-fg-strong">{r.avg.toFixed(1)}</b>
            </li>
          ))}
        <li className={`${row} -mx-2 rounded-lg border-transparent bg-accent-soft p-2 ${rivals.you.place === 1 ? "order-first" : ""}`}>
          <RankPin datum={pin(rivals.you.avg, rivals.you.place)} size={22} />
          <span className="min-w-0 flex-1 truncate font-semibold text-fg-strong">{name}</span>
          <b className="font-mono font-semibold text-fg-strong">{rivals.you.avg.toFixed(1)}</b>
        </li>
      </ol>
    </div>
  );
}

function KeywordButton({ k, on, onClick }: { k: PortalKeyword & { latest: Scan }; on: boolean; onClick: () => void }) {
  const m = metricsOf(k.latest);
  return (
    <li className="max-nav:snap-center">
      <button type="button" aria-pressed={on} onClick={onClick} className={`flex w-full items-center gap-3 rounded-[14px] border py-2.5 pr-3.5 pl-2.5 text-left transition-colors ${focusRing} ${on ? "border-accent bg-accent-soft shadow-[0_0_0_1px_var(--accent)]" : "border-border bg-surface hover:border-icon"}`}>
        <span className="grid size-12 shrink-0 place-items-center rounded-[10px] bg-map-land p-[5px]">
          <MiniHeatmap scan={k.latest} className="size-full" />
        </span>
        <span className="min-w-0 flex-1 leading-[1.35]">
          <b className="block truncate text-nav font-semibold text-fg-strong">{k.keyword}</b>
          <small className="text-caption text-fg-muted">
            {fmtDate(k.latest.createdAt)} · {gridLabel(k.latest.grid)}
          </small>
        </span>
        <span className="shrink-0 text-right">
          <b className="block font-mono text-[20px] leading-6 font-semibold tracking-[-.02em] text-fg-strong">{m.avgRank === null ? "–" : m.avgRank.toFixed(1)}</b>
          <Change value={k.change} />
        </span>
      </button>
    </li>
  );
}

function Heatmaps({ data }: { data: PortalData }) {
  const keywords = useMemo(() => data.keywords.filter((k) => k.scans.length).map((k) => ({ ...k, list: k.scans.map(fromSummary), latest: fromSummary(k.scans[k.scans.length - 1]) })), [data.keywords]);
  const [current, setCurrent] = useState(0);
  const [back, setBack] = useState(0);
  const [handle, setHandle] = useState<GridMapHandle | null>(null);
  const k = keywords[Math.min(current, keywords.length - 1)];
  const idx = k.list.length - 1 - back;
  const scan = k.list[idx];
  const m = metricsOf(scan);
  const prev = idx > 0 ? metricsOf(k.list[idx - 1]) : null;
  const change = prev ? (prev.avgRank !== null && m.avgRank !== null ? prev.avgRank - m.avgRank : null) : back === 0 ? k.change : null;
  const points = useMemo(() => activePoints(scan.grid), [scan.grid]);
  const pins = useMemo(() => {
    const ranks = ranksOf(scan, scan.targetIdx);
    const out = new Map<number, PinDatum>();
    for (const p of points) out.set(p.i, ranks.has(p.i) ? rankPin(ranks.get(p.i)) : { kind: "off", label: "", title: "No data at this point" });
    return out;
  }, [scan, points]);
  const rivals = data.sections.rivals ? (k.rivals[idx] ?? null) : null;

  useEffect(() => {
    // The page scrolls: the wheel scrolls it, and the buttons zoom the map.
    handle?.map.scrollZoom.disable();
  }, [handle]);

  const pick = (i: number) => {
    setCurrent(i);
    setBack(0);
  };
  const stepBtn = `grid size-7 place-items-center rounded-[7px] text-fg-muted hover:not-disabled:bg-hover hover:not-disabled:text-fg disabled:cursor-not-allowed disabled:opacity-30 ${focusRing}`;

  return (
    <section id="heatmaps" className="mt-14 scroll-mt-[84px] max-nav:mt-10 max-nav:scroll-mt-[124px]">
      <SectionHead title="Where you rank on Google Maps" sub="Each dot is a spot around your shop. The number is your rank when someone searches there." />
      <div className="grid grid-cols-[minmax(0,1fr)_340px] items-start gap-[18px] max-nav:grid-cols-1">
        <div className={`${card} overflow-hidden`}>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-4 max-nav:px-4 max-nav:py-3.5">
            <h3 className="min-w-0 flex-1 text-title leading-[1.3] font-semibold tracking-[-.01em] text-fg-strong">
              {k.keyword}
              <small className="block text-caption font-medium tracking-normal text-fg-muted">
                Scanned {fmtDateYear(scan.createdAt)}
                {back > 0 && " · an older scan"}
              </small>
            </h3>
            <div className="flex gap-[22px]">
              <div className="text-caption whitespace-nowrap text-fg-muted">
                <b className="flex items-center gap-1.5 font-mono text-[20px] leading-[26px] font-semibold tracking-[-.02em] text-fg-strong">
                  {m.avgRank === null ? "–" : m.avgRank.toFixed(1)} <Change value={change} />
                </b>
                Average rank
              </div>
              <div className="text-caption whitespace-nowrap text-fg-muted">
                <b className="block font-mono text-[20px] leading-[26px] font-semibold tracking-[-.02em] text-fg-strong">{pct(m.solv)}</b>
                In the top 3
              </div>
            </div>
            {data.past && k.list.length > 1 && (
              <div role="group" aria-label="Scan date" className="flex shrink-0 items-center gap-0.5 rounded-[10px] border border-border-strong p-0.5 text-caption print:hidden max-nav:w-full max-nav:justify-between">
                <button type="button" aria-label="Older scan" disabled={idx === 0} onClick={() => setBack((b) => b + 1)} className={stepBtn}>
                  <CaretLeft weight="bold" className="size-[13px]" />
                </button>
                <span className="min-w-[92px] text-center whitespace-nowrap">{fmtDate(scan.createdAt)}</span>
                <button type="button" aria-label="Newer scan" disabled={back === 0} onClick={() => setBack((b) => b - 1)} className={stepBtn}>
                  <CaretRight weight="bold" className="size-[13px]" />
                </button>
              </div>
            )}
          </div>
          <div className="relative aspect-[1.18] border-t border-line bg-map-land max-nav:aspect-square">
            <GridMap className="absolute inset-0" grid={scan.grid} points={points} pins={pins} business={scan.business} padding={{ top: 28, right: 28, bottom: 28, left: 28 }} fitKey={`${k.keyword}|${idx}`} popKey={scan.id} onReady={setHandle} />
            <div className="absolute top-3 right-3 z-10 print:hidden">
              <MapControls handle={handle} grid={scan.grid} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-5 py-3 text-caption text-fg-muted max-nav:px-4">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <LegendDot color="var(--rank-s1)" />1 to 3
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <LegendDot color="var(--rank-s4)" />4 to 10
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <LegendDot color="var(--rank-s6)" />
              11 to 20
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <LegendDot none />
              Not in the top {scan.depth}
            </span>
            <em className="ml-auto text-fg-subtle not-italic max-nav:m-0 max-nav:w-full">
              {gridLabel(scan.grid)} grid, {points.length} spots
            </em>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-[18px] max-nav:contents">
          {keywords.length > 1 && (
            <ul aria-label="Keywords" className="grid gap-2 max-nav:scroll-quiet max-nav:-order-1 max-nav:-mx-4 max-nav:w-[calc(100%+32px)] max-nav:auto-cols-[minmax(250px,74%)] max-nav:grid-flow-col max-nav:snap-x max-nav:snap-proximity max-nav:overflow-x-auto max-nav:px-4 max-nav:py-0.5">
              {keywords.map((kw, i) => (
                <KeywordButton key={kw.keyword} k={kw} on={kw === k} onClick={() => pick(i)} />
              ))}
            </ul>
          )}
          {rivals && <Rivals rivals={rivals} keyword={k.keyword} name={data.name} />}
        </div>
      </div>
    </section>
  );
}

/* ───────────── The smaller reports ───────────── */

function Mark({ kind }: { kind: "ok" | "todo" | "no" }) {
  const tone = kind === "ok" ? "bg-good-soft text-good" : kind === "todo" ? "bg-warn-soft text-warn" : "bg-chip text-fg-subtle";
  return <span className={`grid size-5 shrink-0 place-items-center rounded-full ${tone}`}>{kind === "ok" ? <Check weight="bold" className="size-[11px]" /> : kind === "no" ? <X weight="bold" className="size-[11px]" /> : <span className="text-[11px] leading-none font-bold">!</span>}</span>;
}

const li = "flex items-center gap-2.5 border-t border-line py-2.5 text-small last:pb-0";
const big = "font-mono text-[44px] leading-none font-semibold tracking-[-.04em] text-fg-strong";
const t = "min-w-0 flex-1 text-small text-fg-muted";
const tb = "block text-nav font-semibold text-fg-strong";
const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const count = (n: number) => words[n] ?? String(n);

function Profile({ a }: { a: NonNullable<PortalData["audit"]> }) {
  const things = a.fixes.length + a.more;
  return (
    <section id="profile" className="scroll-mt-[84px] max-nav:scroll-mt-[124px]">
      <SectionHead small title="Your Google profile" sub={`Checked ${fmtDate(a.at)}`} />
      <div className={`${card} p-5 max-nav:p-4`}>
        <div className="flex items-center gap-[18px]">
          <ScoreRing score={a.score} size={84} stroke={11} />
          <span className={t}>
            <b className={tb}>
              {a.score} out of 100 <Change value={a.change} whole className="ml-1" />
            </b>
            {a.rivalScore !== null && `Nearby competitors average ${a.rivalScore}. `}
            {things ? `${count(things).replace(/^./, (c) => c.toUpperCase())} thing${things === 1 ? "" : "s"} would lift it more.` : "Nothing left to fix."}
          </span>
        </div>
        <ul className="mt-4 grid">
          {a.fixes.map((f) => (
            <li key={f.title} className={li}>
              <Mark kind="todo" />
              <span className="min-w-0 flex-1">
                {f.title}
                <small className="block text-caption text-fg-muted">
                  Yours: {f.you}.{f.them && ` Competitors: ${f.them}.`}
                </small>
              </span>
            </li>
          ))}
          {a.ok > 0 && (
            <li className={li}>
              <Mark kind="ok" />
              <span className="min-w-0 flex-1">
                {a.ok} thing{a.ok === 1 ? " is" : "s are"} set up well
              </span>
            </li>
          )}
        </ul>
      </div>
    </section>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <span className="flex gap-0.5 text-star" aria-label={`${value.toFixed(1)} stars`} role="img">
      {[1, 2, 3, 4, 5].map((s) => (
        <svg key={s} viewBox="0 0 24 24" className="size-[15px]" aria-hidden>
          <path d="M12 3.8l2.5 5.2 5.7.7-4.2 3.9 1.1 5.6L12 16.4l-5.1 2.8 1.1-5.6-4.2-3.9 5.7-.7z" fill={value >= s - 0.25 ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.4} strokeLinejoin="round" />
        </svg>
      ))}
    </span>
  );
}

function Reviews({ r }: { r: NonNullable<PortalData["reviews"]> }) {
  const most = Math.max(1, ...r.stars);
  const lines = [r.in30 !== null && `${r.in30} new in the last 30 days.`, r.replyRate !== null && `You replied to ${Math.round(r.replyRate * 100)}%.`].filter(Boolean).join(" ");
  return (
    <section id="reviews" className="scroll-mt-[84px] max-nav:scroll-mt-[124px]">
      <SectionHead small title="Reviews" sub={`Checked ${fmtDate(r.at)}`} />
      <div className={`${card} p-5 max-nav:p-4`}>
        <div className="flex items-center gap-[18px]">
          <span className={big}>{r.rating === null ? "–" : r.rating.toFixed(1)}</span>
          <span className={t}>
            {r.rating !== null && <Stars value={r.rating} />}
            <b className={`${tb} mt-1`}>{r.total === null ? "Reviews on Google" : `${r.total.toLocaleString("en-US")} reviews on Google`}</b>
            {lines}
          </span>
        </div>
        {r.sample > 0 && (
          <>
            <ul className="mt-4 grid">
              {r.stars.map((n, i) => (
                <li key={i} className={li}>
                  <span className="w-[22px] shrink-0 font-mono text-caption leading-none font-medium text-fg-muted">{5 - i}★</span>
                  <span className="block h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-track">
                    <i className="block h-full rounded-full bg-accent" style={{ width: `${(n / most) * 100}%` }} />
                  </span>
                  <span className="w-7 shrink-0 text-right font-mono text-caption leading-none font-medium text-fg-muted">{n}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-caption text-fg-subtle">From your newest {r.sample} reviews.</p>
          </>
        )}
      </div>
    </section>
  );
}

const FIELD_WORD = { name: "name", address: "address", phone: "phone number", website: "website" } as const;

function Citations({ c }: { c: NonNullable<PortalData["citations"]> }) {
  return (
    <section id="citations" className="scroll-mt-[84px] max-nav:scroll-mt-[124px]">
      <SectionHead small title="Listings on other sites" sub={`Checked ${fmtDate(c.at)}`} />
      <div className={`${card} p-5 max-nav:p-4`}>
        <div className="flex items-center gap-[18px]">
          <span className={big}>
            {c.live}
            <span className="text-[22px] tracking-[-.02em] text-fg-subtle">/{c.checked}</span>
          </span>
          <span className={t}>
            <b className={tb}>
              You are listed on {c.live} of {c.checked} sites
            </b>
            {c.good} show the right name, address and phone.
          </span>
        </div>
        {c.items.length > 0 && (
          <ul className="mt-4 grid">
            {c.items.map((it) => (
              <li key={`${it.kind}-${it.name}`} className={li}>
                <Mark kind={it.kind === "fix" ? "todo" : "no"} />
                <span className="min-w-0 flex-1">
                  {it.name}
                  <small className="block text-caption text-fg-muted">{it.kind === "add" ? "Not listed yet." : it.fields.length ? `Check the ${it.fields.map((f) => FIELD_WORD[f]).join(" and ")}.` : "Some details are off."}</small>
                </span>
                <span className="shrink-0 font-mono text-caption leading-none font-medium text-fg-muted">{it.kind === "fix" ? "Fix" : "Add"}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function Ai({ a }: { a: NonNullable<PortalData["ai"]> }) {
  return (
    <section id="ai" className="scroll-mt-[84px] max-nav:scroll-mt-[124px]">
      <SectionHead small title="AI answers" sub={`Checked ${fmtDate(a.at)}`} />
      <div className={`${card} p-5 max-nav:p-4`}>
        <div className="flex items-center gap-[18px]">
          <span className={big}>{pct(a.score)}</span>
          <span className={t}>
            <b className={tb}>
              AI named you in {a.mentioned} of {a.answered} answers <Change value={a.change} whole className="ml-1" />
            </b>
            We asked {a.prompts} question{a.prompts === 1 ? "" : "s"} people ask{a.area ? ` in ${a.area}` : ""}.
          </span>
        </div>
        {a.engines.length > 0 && (
          <ul className="mt-4 grid">
            {a.engines.map((e) => (
              <li key={e.label} className={li}>
                <span className="min-w-0 flex-1">{e.label}</span>
                <span className="block h-1.5 w-[120px] shrink-0 overflow-hidden rounded-full bg-track max-nav:w-[84px]">
                  <i className="block h-full rounded-full bg-accent" style={{ width: `${e.answered ? (e.mentioned / e.answered) * 100 : 0}%` }} />
                </span>
                <span className="shrink-0 font-mono text-caption leading-none font-medium text-fg-muted">
                  {e.mentioned} of {e.answered}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/* ───────────── Footer and page ───────────── */

function Footer({ credit }: { credit: boolean }) {
  const b = useBranding();
  const line = b.footerText ?? (b.name ? `Prepared by ${b.name}` : null);
  const link = `rounded underline decoration-border-strong underline-offset-[3px] hover:decoration-fg ${focusRing}`;
  if (!line && !credit) return null;
  return (
    <footer className="mx-auto mt-14 flex max-w-[1120px] flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border pt-4 pb-10 text-small max-nav:mx-4 max-nav:mt-10">
      {line ? (
        b.footerUrl ? (
          <a href={b.footerUrl} target="_blank" rel="noreferrer" className={link}>
            {line}
          </a>
        ) : (
          <span>{line}</span>
        )
      ) : (
        <span />
      )}
      {credit && (
        <a href="https://heatmapseo.com/?ref=portal" target="_blank" rel="noreferrer" className={`inline-flex items-center gap-1.5 rounded text-fg-muted hover:text-fg ${focusRing}`}>
          <svg width="14" height="14" viewBox="0 0 32 32" aria-hidden>
            <rect width="32" height="32" rx="8" fill="#3D5AFE" />
            <rect x="6.5" y="6.5" width="5" height="5" rx="1.5" fill="#FFFFFF" />
            <rect x="13.5" y="6.5" width="5" height="5" rx="1.5" fill="#6F84FF" />
            <rect x="20.5" y="6.5" width="5" height="5" rx="1.5" fill="#FFFFFF" />
            <rect x="6.5" y="13.5" width="5" height="5" rx="1.5" fill="#6F84FF" />
            <rect x="13.5" y="13.5" width="5" height="5" rx="1.5" fill="#12B76A" />
            <rect x="20.5" y="13.5" width="5" height="5" rx="1.5" fill="#6F84FF" />
            <rect x="6.5" y="20.5" width="5" height="5" rx="1.5" fill="#FFFFFF" />
            <rect x="13.5" y="20.5" width="5" height="5" rx="1.5" fill="#6F84FF" />
            <rect x="20.5" y="20.5" width="5" height="5" rx="1.5" fill="#FFFFFF" />
          </svg>
          Powered by HeatmapSEO
        </a>
      )}
    </footer>
  );
}

/**
 * The client portal: the page a client opens from the link their agency sends.
 * Everything on it was picked and filtered on the server (lib/clients/portal.ts);
 * this only draws it and lets the client switch keywords and step through scans.
 * `credit`: the "Powered by HeatmapSEO" line in the footer.
 */
export function ClientPortal({ data, credit }: { data: PortalData; credit: boolean }) {
  const reports = [data.audit && <Profile key="a" a={data.audit} />, data.reviews && <Reviews key="r" r={data.reviews} />, data.citations && <Citations key="c" c={data.citations} />, data.ai && <Ai key="ai" a={data.ai} />].filter(Boolean);
  const nothing = !data.sections.heatmaps && !data.sections.trend && !reports.length;
  return (
    <div className="min-h-dvh bg-bg">
      <TopBar data={data} />
      <main className="mx-auto max-w-[1184px] px-8 pt-10 pb-8 max-nav:px-4 max-nav:pt-6 max-nav:pb-4">
        <Hero data={data} />
        {data.sections.trend && <Trend data={data} />}
        {data.sections.heatmaps && <Heatmaps data={data} />}
        {data.sections.trend && data.keywords.length > 1 && (
          <section id="kw-trend" className="mt-14 scroll-mt-[84px] break-inside-avoid max-nav:mt-10 max-nav:scroll-mt-[124px]">
            <SectionHead title="Rank by keyword" sub="One line for each keyword, week by week. Tap a keyword to hide or show it." />
            <div className={`${card} px-6 pt-[22px] pb-4 max-nav:p-4`}>
              <KeywordChart weeks={data.weeks} series={data.keywords.map((k) => ({ keyword: k.keyword, values: k.weekly }))} />
              <p className="mt-1 text-caption text-fg-subtle">Higher on the chart is better. Rank 1 is the top spot.</p>
            </div>
          </section>
        )}
        {reports.length > 0 && <div className="mt-14 grid grid-cols-2 gap-x-[18px] gap-y-11 max-nav:mt-10 max-nav:grid-cols-1 max-nav:gap-10 print:grid-cols-1">{reports}</div>}
        {nothing && <p className="mt-10 text-small text-fg-muted">The first results show up here soon.</p>}
      </main>
      <Footer credit={credit} />
    </div>
  );
}
