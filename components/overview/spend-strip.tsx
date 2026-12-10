"use client";

import { useEffect, useState } from "react";
import { fmtUsd } from "@/tools/geogrid/grid";
import { tools } from "@/tools/registry";

interface Answer {
  ledger?: boolean;
  monthUsd?: number;
  capUsd?: number | null;
  days?: { tool: string; day: number; usd: number }[];
}

const toolName = (id: string) => (id === "lookup" ? "Business lookups" : (tools.find((t) => t.id === id)?.name ?? id));
const monthFmt = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
const shortFmt = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

/** This month's DataForSEO spend: the total against the cap, per day, and per tool. Days are UTC, as the ledger counts them. */
export function SpendStrip() {
  const [a, setA] = useState<Answer | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/settings/budget?days=1")
      .then((r) => r.json() as Promise<Answer>)
      .then((j) => alive && setA(j))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const now = new Date();
  const today = now.getUTCDate();
  const dim = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const mon = shortFmt.format(now);

  const { perDay, byTool, peak } = (() => {
    const perDay = Array.from({ length: dim }, () => new Map<string, number>());
    const byTool = new Map<string, number>();
    for (const r of a?.days ?? []) {
      if (r.day < 1 || r.day > dim || !r.usd) continue;
      perDay[r.day - 1].set(r.tool, (perDay[r.day - 1].get(r.tool) ?? 0) + r.usd);
      byTool.set(r.tool, (byTool.get(r.tool) ?? 0) + r.usd);
    }
    const sums = perDay.map((m) => [...m.values()].reduce((x, y) => x + y, 0));
    return { perDay: sums.map((usd, i) => ({ usd, parts: [...perDay[i].entries()].sort((x, y) => y[1] - x[1]) })), byTool: [...byTool.entries()].sort((x, y) => y[1] - x[1]), peak: Math.max(0, ...sums) };
  })();

  if (!a?.ledger) return null;
  const total = a.monthUsd ?? 0;
  const cap = a.capUsd ?? null;
  const big = Math.max(0, ...byTool.map(([, v]) => v));
  const tip = hover === null ? null : perDay[hover];

  return (
    <section aria-labelledby="ov-spend" className="mt-4 grid gap-5 rounded-card border border-border bg-surface p-[18px] sm:max-[1179px]:grid-cols-[200px_minmax(0,1fr)] sm:gap-6 sm:px-6 sm:py-[22px] min-[1180px]:grid-cols-[220px_minmax(0,1fr)_240px] min-[1180px]:gap-8">
      <div>
        <h2 id="ov-spend" className="text-[18px] leading-[1.3] font-medium">
          DataForSEO spend
        </h2>
        <div className="mt-2.5 font-head text-[36px] leading-none font-medium tracking-[-.04em]">
          {fmtUsd(total)} {cap != null && <small className="font-sans text-[13.5px] tracking-normal text-fg-muted">of <span className="font-mono">{fmtUsd(cap)}</span></small>}
        </div>
        {cap != null && (
          <span className="mt-3 mb-2 block h-[5px] overflow-hidden rounded-full bg-line">
            <i className="block h-full rounded-full bg-accent" style={{ width: `${Math.min(100, Math.max(total ? 2 : 0, (total / (cap || 1)) * 100))}%` }} />
          </span>
        )}
        <p className={`text-[13px] text-fg-muted ${cap == null ? "mt-3" : ""}`}>
          {monthFmt.format(now)} so far.{total > 0 && <> On pace for <span className="font-mono">{fmtUsd((total / today) * dim)}</span>.</>}
        </p>
      </div>

      <div className="relative flex min-w-0 flex-col" onMouseLeave={() => setHover(null)}>
        <div className="flex justify-between border-b border-dashed border-dash pb-1 text-[12.5px] text-fg-subtle">
          <span>Per day</span>
          <span className="font-mono">{peak > 0 ? fmtUsd(peak) : ""}</span>
        </div>
        <div role="img" aria-label={`DataForSEO spend by day: ${perDay.slice(0, today).map((d, i) => `${mon} ${i + 1} ${fmtUsd(d.usd)}`).join(", ")}`} className="flex min-h-[92px] flex-1 items-end gap-[3px] border-b border-line">
          {perDay.map((d, i) => {
            const past = i < today;
            const on = hover === i || i === today - 1;
            return (
              <span key={i} className="flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)}>
                {d.usd > 0 ? (
                  <i className={`block w-full rounded-t-[3px] ${on ? "bg-accent" : "bg-fg/20"}`} style={{ height: `${Math.max(4, Math.round((d.usd / (peak || 1)) * 100))}%` }} />
                ) : (
                  <i className={`block h-0.5 w-full ${past || hover === i ? "bg-line" : "bg-line/60"}`} />
                )}
              </span>
            );
          })}
        </div>
        <div className="relative mt-1.5 flex justify-between text-[12px] text-fg-subtle">
          <span>{mon} 1</span>
          {today > 3 && today < dim - 3 && (
            <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${((today - 0.5) / dim) * 100}%` }}>
              Today, {mon} {today}
            </span>
          )}
          <span>
            {mon} {dim}
          </span>
        </div>
        {tip && hover !== null && (
          <div
            className="pointer-events-none absolute bottom-[calc(100%-14px)] z-10 -translate-x-1/2 rounded-[10px] bg-inverse px-2.5 py-2 text-[12.5px] leading-normal whitespace-nowrap text-inverse-fg shadow-float"
            style={{ left: `clamp(70px, ${((hover + 0.5) / dim) * 100}%, calc(100% - 70px))` }}
          >
            <b className="font-semibold">
              {mon} {hover + 1}
              {hover < today && ` · ${fmtUsd(tip.usd)}`}
            </b>
            {hover >= today ? <><br />Not yet</> : tip.parts.length ? tip.parts.map(([t, v]) => <span key={t} className="block">{toolName(t)} {fmtUsd(v)}</span>) : <><br />Nothing charged</>}
          </div>
        )}
      </div>

      <div className="grid content-center gap-[9px] max-[1179px]:col-span-full max-[1179px]:grid-cols-2 max-[1179px]:gap-4 sm:max-[1179px]:grid-cols-4">
        {byTool.length ? (
          byTool.map(([t, v]) => (
            <div key={t} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 gap-y-[3px] text-[13.5px]">
              <span className="truncate">{toolName(t)}</span>
              <em className="font-mono text-[12.5px] leading-[1.6] not-italic">{fmtUsd(v)}</em>
              <i className="col-span-full block h-1 overflow-hidden rounded-full bg-line">
                <span className="block h-full rounded-full bg-fg/20" style={{ width: `${Math.round((v / (big || 1)) * 100)}%` }} />
              </i>
            </div>
          ))
        ) : (
          <p className="text-[13px] text-fg-subtle">Nothing charged this month yet.</p>
        )}
      </div>
    </section>
  );
}
