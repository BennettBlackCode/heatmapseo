"use client";

import Link from "next/link";
import { Plus } from "@phosphor-icons/react";
import { clientHref } from "@/components/clients/parts";
import { focusRing } from "@/components/ui/controls";
import { areaOf, pct, rank1 } from "@/lib/geogrid/format";
import { wayOf, type ClientRow } from "@/lib/geogrid/portfolio";
import type { Client } from "@/lib/clients/types";
import { ArrowLink, Thumb } from "./parts";
import { moveTone, RankPill, when } from "./pill";

/** Wide: every column. Medium: no mix, trend or next scan. Phone: thumb, name, avg rank. */
const cols = "grid items-center gap-3 px-3.5 grid-cols-[48px_minmax(0,1fr)_auto] sm:gap-[18px] sm:px-5 sm:max-[1179px]:grid-cols-[56px_minmax(0,1fr)_104px_200px] min-[1180px]:grid-cols-[56px_minmax(0,1fr)_150px_104px_220px_96px_104px]";
const wideOnly = "hidden min-[1180px]:block";

const MIX = [
  ["1–3", "var(--rank-s1)"],
  ["4–10", "var(--rank-s4)"],
  ["11–20", "var(--rank-s6)"],
  ["not found", "var(--track)"],
] as const;

const nextFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" });

/** Avg rank by week, lower is better: the line rises when ranks improve. */
function Trend({ values, d }: { values: number[]; d: number | null }) {
  if (values.length < 2) return <span className="text-[13px] text-fg-subtle">–</span>;
  const w = 96;
  const h = 32;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const y = (v: number) => 3 + ((v - lo) / (hi - lo || 1)) * (h - 6);
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * (w - 4) + 2).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const way = wayOf(d);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={`Average rank by week: ${values.map((v) => v.toFixed(1)).join(", ")}`} className={way === "down" ? "text-bad" : way === "up" ? "text-good" : "text-fg-subtle"}>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function Row({ client, row, nextAt }: { client: Client; row: ClientRow; nextAt?: string }) {
  const b = client.business;
  const total = row.mix.reduce((a, c) => a + c, 0);
  const tone = row.move ? moveTone(row.move.d) : null;
  return (
    <Link href={clientHref(client.id)} className={`${cols} border-t border-line py-2.5 transition-colors first:border-t-0 hover:bg-hover sm:py-3 ${focusRing}`}>
      {row.latest[0] ? <Thumb scan={row.latest[0]} className="size-12 p-[5px] sm:size-14 sm:p-1.5" /> : <span className="size-12 rounded-[10px] bg-map-land sm:size-14" />}
      <span className="min-w-0 leading-[1.35]">
        <b className="block truncate text-[15px] font-semibold">{b.name}</b>
        <small className="block truncate text-[13.5px] text-fg-muted">
          {[areaOf(b.address), `${row.keywords} keyword${row.keywords === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}
        </small>
      </span>
      <span className={wideOnly}>
        {total ? (
          <>
            <span className="flex h-2 gap-0.5 overflow-hidden rounded-full" title={row.mix.map((v, i) => `${MIX[i][0]}: ${v}`).join(", ")}>
              {row.mix.map((v, i) => (v ? <i key={i} className="block h-full min-w-0.5" style={{ flex: v, background: MIX[i][1] }} /> : null))}
            </span>
            <div className="mt-[5px] text-[12.5px] text-fg-subtle">
              <b className="font-mono text-[12.5px] font-medium text-fg">{pct(row.top3)}</b> in the top 3
            </div>
          </>
        ) : (
          <span className="text-[13px] text-fg-subtle">No scans yet</span>
        )}
      </span>
      <span className="flex items-center justify-end gap-2 max-sm:flex-col max-sm:items-end max-sm:gap-[5px]">
        <b className="font-head text-[20px] leading-none font-medium tracking-[-.03em] max-sm:text-[18px]">{rank1(row.avgRank)}</b>
        {row.d !== null && <RankPill d={row.d} />}
      </span>
      <span className="min-w-0 leading-[1.35] max-sm:hidden">
        {row.move && tone ? (
          <>
            <span className="block truncate text-[14px]">{row.move.keyword}</span>
            <span className={`mt-1 block font-mono text-[13px] font-medium ${tone.cls}`}>
              {tone.arrow} {Math.abs(row.move.d).toFixed(1)} to {rank1(row.move.now)}
            </span>
          </>
        ) : (
          <span className="text-[13.5px] text-fg-subtle">No big moves</span>
        )}
      </span>
      <span className={wideOnly}>
        <Trend values={row.weeks} d={row.d} />
      </span>
      <span className={`${wideOnly} text-[13.5px] leading-[1.35] whitespace-nowrap`}>
        {nextAt ? nextFmt.format(new Date(nextAt)) : <span className="text-fg-subtle">Not repeating</span>}
        {row.lastAt && <small className="block text-[12.5px] text-fg-subtle">Last {when(row.lastAt).replace("Today", "today")}</small>}
      </span>
    </Link>
  );
}

/** Clients at a glance, the ones that dropped most first. */
export function ClientTable({ clients, rows, nextRun }: { clients: Client[]; rows: ClientRow[]; nextRun: (businessId: string) => string | undefined }) {
  const byId = new Map(clients.map((c) => [c.id, c]));
  const head = "text-[12.5px] text-fg-subtle";
  return (
    <section aria-labelledby="ov-clients" className="mt-10 nav:mt-12">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 id="ov-clients" className="text-h2 font-medium">
          Clients
        </h2>
        <ArrowLink href="/clients">All clients</ArrowLink>
      </div>
      <div className="overflow-hidden rounded-card border border-border bg-surface">
        {rows.length > 0 && (
          <div className={`${cols} h-10 border-b border-line max-sm:hidden`}>
            <span />
            <span className={head}>Client</span>
            <span className={`${head} ${wideOnly}`}>Grid points by rank</span>
            <span className={`${head} text-right`}>Avg rank</span>
            <span className={head}>Biggest move</span>
            <span className={`${head} ${wideOnly}`}>8 weeks</span>
            <span className={`${head} ${wideOnly}`}>Next scan</span>
          </div>
        )}
        <div>
          {rows.map((r) => {
            const c = byId.get(r.businessId);
            return c ? <Row key={r.businessId} client={c} row={r} nextAt={nextRun(r.businessId)} /> : null;
          })}
        </div>
        <Link
          href="/clients"
          className={`flex h-[52px] items-center justify-center gap-2 text-[14.5px] text-fg-muted transition-colors hover:text-accent-strong ${rows.length ? "border-t border-dashed border-dash" : ""} ${focusRing}`}
        >
          <Plus className="size-4" /> {rows.length ? "Add a client" : "Add your first client"}
        </Link>
      </div>
    </section>
  );
}
