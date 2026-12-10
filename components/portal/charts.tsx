"use client";

import { useEffect, useRef, useState } from "react";
import { fmtDate } from "@/lib/geogrid/format";

/** The element's width, kept up to date. 0 until it has been measured. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)));
    ro.observe(el);
    setWidth(Math.round(el.clientWidth));
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

const L = 30;
const R = 40;
const T = 12;
const B = 26;
const tip = "pointer-events-none absolute top-0 z-[2] -translate-x-1/2 rounded-[10px] bg-inverse px-2.5 py-1.5 text-caption whitespace-nowrap text-inverse-fg shadow-float";
const axis = "fill-fg-subtle font-mono text-[11px] font-medium";

/** Which point the pointer is over, by x. */
function pick(e: React.PointerEvent<SVGSVGElement>, width: number, last: number) {
  const r = e.currentTarget.getBoundingClientRect();
  return Math.max(0, Math.min(last, Math.round(((e.clientX - r.left - L) / (width - L - R)) * last)));
}

/** Week labels under the chart: every second one (every third on phones), always the newest. */
function xLabels(weeks: string[], width: number, H: number, x: (i: number) => number) {
  const every = width < 520 ? 3 : 2;
  const last = weeks.length - 1;
  return weeks.map((w, i) =>
    (last - i) % every === 0 ? (
      <text key={w} x={x(i)} y={H - 6} textAnchor={i === last ? "end" : "middle"} className={axis}>
        {fmtDate(w)}
      </text>
    ) : null,
  );
}

/** One line: the average rank each week, rank 1 at the top. */
export function TrendChart({ weeks, values }: { weeks: string[]; values: (number | null)[] }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const nums = values.filter((v): v is number => v !== null);
  const H = W < 520 ? 200 : 240;
  const last = values.length - 1;
  let lo = Math.floor(Math.min(...nums) - 0.3);
  let hi = Math.ceil(Math.max(...nums) + 0.2);
  lo = Math.max(1, lo);
  if (hi <= lo) hi = lo + 1;
  const step = Math.max(1, Math.ceil((hi - lo) / 6));
  const x = (i: number) => L + (last ? i / last : 0.5) * (W - L - R);
  const y = (v: number) => T + ((v - lo) / (hi - lo)) * (H - T - B);
  const pts = values.flatMap((v, i) => (v === null ? [] : [[x(i), y(v)] as const]));
  const line = pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" ");
  const end = pts[pts.length - 1];
  const ticks: number[] = [];
  for (let v = lo; v <= hi; v += step) ticks.push(v);
  const hv = hover === null ? null : values[hover];

  return (
    <div ref={ref} className="relative mt-3">
      {W > 0 && nums.length > 0 && (
        <svg viewBox={`0 0 ${W} ${H}`} height={H} className="w-full overflow-visible" role="img" aria-label={`Average rank went from ${nums[0].toFixed(1)} to ${nums[nums.length - 1].toFixed(1)} over ${values.length} weeks`} onPointerMove={(e) => setHover(pick(e, W, last))} onPointerDown={(e) => setHover(pick(e, W, last))} onPointerLeave={() => setHover(null)}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="stroke-line" />
              <text x={L - 10} y={y(v) + 4} textAnchor="end" className={axis}>
                {v}
              </text>
            </g>
          ))}
          {xLabels(weeks, W, H, x)}
          <polygon points={`${pts[0][0]},${H - B} ${line} ${end[0]},${H - B}`} className="fill-accent" opacity={0.09} />
          <polyline points={line} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="stroke-accent" />
          {hover !== null && hv !== null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="stroke-dash" />
              <circle cx={x(hover)} cy={y(hv)} r={5} strokeWidth={2} className="fill-accent stroke-surface" />
            </>
          )}
          <circle cx={end[0]} cy={end[1]} r={5} strokeWidth={2} className="fill-accent stroke-surface" />
          <text x={end[0] + 10} y={end[1] + 4} className="fill-fg-strong font-mono text-[12px] font-semibold">
            {nums[nums.length - 1].toFixed(1)}
          </text>
        </svg>
      )}
      {W === 0 && <div style={{ height: 240 }} />}
      {hover !== null && hv !== null && (
        <div className={tip} style={{ left: Math.max(90, Math.min(W - 90, x(hover))), top: Math.max(0, y(hv) - 44) }}>
          {fmtDate(weeks[hover])} · average rank <b className="font-mono font-semibold">{hv.toFixed(1)}</b>
        </div>
      )}
    </div>
  );
}

/** Line colours for the keyword chart. Rank colours mean something, so these stay clear of them. */
export const KEYWORD_COLORS = ["#4f46e5", "#0ea5e9", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#64748b", "#14b8a6"];

/** One line per keyword, rank 1 at the top. Tap a key to hide or show its line; the last one stays. */
export function KeywordChart({ weeks, series }: { weeks: string[]; series: { keyword: string; values: (number | null)[] }[] }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [off, setOff] = useState<string[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const all = series.map((s, j) => ({ ...s, color: KEYWORD_COLORS[j % KEYWORD_COLORS.length] }));
  const on = all.filter((s) => !off.includes(s.keyword));
  const nums = on.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const H = W < 520 ? 220 : 280;
  const last = weeks.length - 1;
  const lo = 1;
  const hi = Math.max(5, Math.ceil((Math.max(...nums, 1) + 0.5) / 5) * 5);
  const x = (i: number) => L + (last ? i / last : 0.5) * (W - L - R);
  const y = (v: number) => T + ((v - lo) / (hi - lo)) * (H - T - B);
  const ticks = [1, ...Array.from({ length: hi / 5 }, (_, i) => (i + 1) * 5)];
  const rows = hover === null ? [] : on.filter((s) => s.values[hover] != null).sort((a, b) => a.values[hover]! - b.values[hover]!);

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {all.map((s) => {
          const pressed = !off.includes(s.keyword);
          const now = s.values.filter((v): v is number => v !== null).at(-1);
          return (
            <button
              key={s.keyword}
              type="button"
              aria-pressed={pressed}
              onClick={() => setOff((cur) => (pressed ? (on.length > 1 ? [...cur, s.keyword] : cur) : cur.filter((k) => k !== s.keyword)))}
              className={`inline-flex h-[30px] items-center gap-[7px] rounded-full border border-line bg-surface pr-3 pl-2.5 text-caption font-medium transition-opacity ${pressed ? "" : "opacity-45"}`}
            >
              <i className="size-2.5 rounded-full" style={pressed ? { background: s.color } : { boxShadow: `inset 0 0 0 1.5px ${s.color}` }} />
              {s.keyword}
              {now !== undefined && <b className="font-mono text-[12px] font-semibold text-fg-strong">{now.toFixed(1)}</b>}
            </button>
          );
        })}
      </div>
      <div ref={ref} className="relative mt-3">
        {W > 0 && (
          <svg viewBox={`0 0 ${W} ${H}`} height={H} className="w-full overflow-visible" role="img" aria-label={`Rank by keyword over ${weeks.length} weeks`} onPointerMove={(e) => setHover(pick(e, W, last))} onPointerDown={(e) => setHover(pick(e, W, last))} onPointerLeave={() => setHover(null)}>
            {ticks.map((v) => (
              <g key={v}>
                <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="stroke-line" />
                <text x={L - 10} y={y(v) + 4} textAnchor="end" className={axis}>
                  {v}
                </text>
              </g>
            ))}
            {xLabels(weeks, W, H, x)}
            {on.map((s) => {
              const pts = s.values.flatMap((v, i) => (v === null ? [] : [`${x(i).toFixed(1)},${y(v).toFixed(1)}`]));
              const li = s.values.findLastIndex((v) => v !== null);
              return (
                <g key={s.keyword}>
                  <polyline points={pts.join(" ")} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  {li >= 0 && <circle cx={x(li)} cy={y(s.values[li]!)} r={4.5} fill={s.color} strokeWidth={2} className="stroke-surface" />}
                </g>
              );
            })}
            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="stroke-dash" />}
          </svg>
        )}
        {W === 0 && <div style={{ height: 280 }} />}
        {hover !== null && rows.length > 0 && (
          <div className={tip} style={{ left: Math.max(110, Math.min(W - 110, x(hover))), top: T }}>
            {fmtDate(weeks[hover])}
            {rows.map((s) => (
              <div key={s.keyword} className="mt-[3px] flex items-center gap-1.5">
                <i className="size-2 rounded-full" style={{ background: s.color }} />
                {s.keyword}
                <b className="ml-auto pl-3.5 font-mono font-semibold">{s.values[hover]!.toFixed(1)}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
