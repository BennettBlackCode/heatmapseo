"use client";

import { ArrowDown, ArrowUp } from "@phosphor-icons/react";
import { InfoTip, TipMath, Tooltip } from "@/components/ui/tooltip";
import { pct, rank1 } from "@/lib/geogrid/format";
import { VIS_MAX, type Metrics } from "@/tools/geogrid/grid";

const BUCKET_COLOR: Record<Metrics["buckets"][number]["key"], string> = {
  top3: "var(--rank-s1)",
  top10: "var(--rank-s4)",
  top20: "var(--rank-s6)",
  deep: "var(--rank-s8)",
  none: "var(--border-strong)",
};

const share = (count: number, n: number) => `${Math.round((count / (n || 1)) * 100)}%`;
const int = (n: number) => n.toLocaleString("en-US");

/** Change since the previous scan. Green always means "better", whichever way the number moved. */
export function Delta({ value, whole = false, since, className = "" }: { value: number | null; whole?: boolean; since?: string; className?: string }) {
  if (value === null || Math.abs(value) < (whole ? 0.5 : 0.05)) return null;
  const up = value > 0;
  const Arrow = up ? ArrowUp : ArrowDown;
  const amount = Math.abs(value).toFixed(whole ? 0 : 1);
  const body = (
    <span className={`inline-flex items-center gap-px font-mono text-caption font-semibold whitespace-nowrap ${up ? "text-good" : "text-bad"} ${className}`}>
      <Arrow weight="bold" className="size-3" aria-hidden />
      <span className="sr-only">{up ? "Better by" : "Worse by"}</span>
      {amount}
    </span>
  );
  if (!since) return body;
  return (
    <Tooltip focusable width={200} content={`${up ? "Better" : "Worse"} by ${amount}${whole ? " points" : ""} since ${since}.`}>
      {body}
    </Tooltip>
  );
}

export type MetricKey = "avg" | "top3" | "visibility" | "found";
export interface MetricSpec {
  /** Tooltip width, when the default is too narrow for its contents. */
  tipWidth?: number;
  name: string;
  value: string;
  delta: number | null;
  whole: boolean;
  tip: React.ReactNode;
}

/** Name, value, change and the explanation for each headline number. The explanation only ever lives in a tooltip. */
export function metricSpecs(m: Metrics, prev: Metrics | null | undefined, depth: number): Record<MetricKey, MetricSpec> {
  const has = m.n > 0;
  return {
    avg: {
      name: "Avg rank",
      value: has ? rank1(m.avgRank) : "–",
      delta: prev?.avgRank != null && m.avgRank != null ? prev.avgRank - m.avgRank : null,
      whole: false,
      tip: (
        <>
          The mean rank across all {m.n} points. Lower is better. A point outside the top {depth} counts as {m.notFoundAs}.
          {has && <TipMath sum={`${int(m.rankSum)} ÷ ${m.n}`} result={rank1(m.avgRank)} />}
        </>
      ),
    },
    top3: {
      name: "Top 3",
      value: has ? pct(m.solv) : "–",
      delta: prev ? (m.solv - prev.solv) * 100 : null,
      whole: true,
      tip: (
        <>
          The share of points ranked 1 to 3, the map pack. Also called share of local voice (SoLV).
          {has && <TipMath sum={`${m.top3} ÷ ${m.n}`} result={pct(m.solv)} />}
        </>
      ),
    },
    visibility: {
      tipWidth: 272,
      name: "Visibility",
      value: has ? pct(m.visibility) : "–",
      delta: prev ? (m.visibility - prev.visibility) * 100 : null,
      whole: true,
      tip: (
        <>
          A score weighted by rank, so #1 is worth far more than #9. 100% means #1 at every point.
          <span className="mt-2 grid grid-cols-6 gap-1 text-center font-mono text-micro whitespace-nowrap">
            {m.visRows.map((r) => (
              <span key={r.label}>
                <span className="block">{r.label}</span>
                <span className="block rounded-md bg-inverse-fg/15 font-medium">{r.w}</span>
              </span>
            ))}
          </span>
          {has && <TipMath sum={`${int(m.visPoints)} ÷ ${int(VIS_MAX * m.n)}`} result={pct(m.visibility)} />}
        </>
      ),
    },
    found: {
      name: "Found",
      value: has ? pct(m.foundPct) : "–",
      delta: prev ? (m.foundPct - prev.foundPct) * 100 : null,
      whole: true,
      tip: (
        <>
          The share of points where it shows up anywhere in the top {depth}.
          {has && <TipMath sum={`${m.found} ÷ ${m.n}`} result={pct(m.foundPct)} />}
        </>
      ),
    },
  };
}

/** One metric: name, (i), number, change. Nothing else. */
export function MetricTile({ spec, since }: { spec: MetricSpec; since?: string }) {
  return (
    <div className="min-w-0 rounded-inset bg-surface-2 px-3 pt-2.5 pb-3">
      <div className="flex items-center gap-0.5 text-caption font-medium whitespace-nowrap text-fg-muted">
        {spec.name}
        <InfoTip label={spec.name} width={spec.tipWidth}>{spec.tip}</InfoTip>
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
        <span className="font-mono text-[22px] leading-7 font-semibold tracking-[-.02em]">{spec.value}</span>
        <Delta value={spec.delta} whole={spec.whole} since={since} />
      </div>
    </div>
  );
}

/** How the points split across rank ranges, as a ring. */
export function Donut({ m, size = 96, className = "" }: { m: Metrics; size?: number; className?: string }) {
  const stroke = 13;
  const r = 50 - stroke / 2;
  const c = 2 * Math.PI * r;
  const parts = m.buckets.filter((b) => b.count > 0);
  const gap = parts.length > 1 ? 1.6 : 0;
  // Walk round the ring; each arc starts where the last one ended.
  const starts = parts.map((_, n) => parts.slice(0, n).reduce((s, b) => s + b.count / m.n, 0));
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={`shrink-0 -rotate-90 ${className}`} role="img" aria-label={m.buckets.map((b) => `${b.label}: ${b.count} points`).join(", ")}>
      <circle cx="50" cy="50" r={r} fill="none" strokeWidth={stroke} style={{ stroke: "var(--track)" }} />
      {parts.map((b, n) => {
        const len = Math.max(0.6, (b.count / m.n) * c - gap);
        return <circle key={b.key} cx="50" cy="50" r={r} fill="none" strokeWidth={stroke} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-(starts[n] * c + gap / 2)} style={{ stroke: BUCKET_COLOR[b.key], transition: "stroke-dasharray .5s ease, stroke-dashoffset .5s ease" }} />;
      })}
    </svg>
  );
}

/** The ring's key: range, points, share. */
export function BucketLegend({ m, className = "" }: { m: Metrics; className?: string }) {
  return (
    <dl className={`grid grid-cols-2 gap-x-5 gap-y-1.5 ${className}`}>
      {m.buckets.map((b) => (
        <div key={b.key} className="flex items-center gap-2 text-small whitespace-nowrap">
          <i className="size-2.5 shrink-0 rounded-full" style={{ background: BUCKET_COLOR[b.key] }} />
          <dt className="flex-1 font-medium">{b.label}</dt>
          <dd className="font-mono">
            <span className="font-semibold">{b.count}</span> <span className="inline-block w-[34px] text-right text-fg-muted">{share(b.count, m.n)}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The same split as one thin bar, for tight spots. */
export function BucketBar({ m, className = "" }: { m: Metrics; className?: string }) {
  return (
    <div className={`flex h-2 min-w-0 gap-[2px] overflow-hidden rounded-full ${className}`} role="img" aria-label={m.buckets.map((b) => `${b.label}: ${b.count} points`).join(", ")}>
      {m.n === 0 && <div className="flex-1 rounded-full bg-track" />}
      {m.buckets.map((b) => b.count > 0 && <div key={b.key} className="rounded-[2px] transition-[flex-grow] duration-500" style={{ flexGrow: b.count, flexBasis: 0, background: BUCKET_COLOR[b.key] }} />)}
    </div>
  );
}
