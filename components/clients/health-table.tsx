"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CaretDown, CaretUp } from "@phosphor-icons/react";
import { focusRing } from "@/components/ui/controls";
import { InfoTip } from "@/components/ui/tooltip";
import { sortRows, type HealthRow, type HealthStatus, type SortKey } from "@/lib/clients/health";
import { fmtDate } from "@/lib/geogrid/format";
import { card, Change, clientHref } from "./parts";

const STATUS: Record<HealthStatus, { label: string; tone: string }> = {
  improving: { label: "Improving", tone: "bg-good-soft text-good" },
  dropping: { label: "Dropping", tone: "bg-bad-soft text-bad" },
  stale: { label: "Stale", tone: "bg-warn-soft text-warn" },
  steady: { label: "Steady", tone: "bg-chip text-fg" },
  new: { label: "New", tone: "bg-chip text-fg" },
};

export function StatusFlag({ status }: { status: HealthStatus }) {
  const s = STATUS[status];
  return (
    <span className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-caption font-medium whitespace-nowrap ${s.tone}`}>
      <i className="size-1.5 rounded-full bg-current" />
      {s.label}
    </span>
  );
}

const COLUMNS: { key: SortKey; name: string; tip?: string; right?: boolean; first?: "asc" | "desc" }[] = [
  { key: "name", name: "Client" },
  { key: "keywords", name: "Keywords", right: true, first: "desc" },
  { key: "avgRank", name: "Avg rank", tip: "Average map position over the newest scan of every keyword, and the change since the scans before.", right: true, first: "asc" },
  { key: "top3", name: "Top 3", tip: "Share of grid points in the map pack's top 3, over the newest scan of every keyword.", right: true, first: "desc" },
  { key: "ai", name: "AI visibility", tip: "The newest AI visibility check's score.", right: true, first: "desc" },
  { key: "gbp", name: "GBP score", tip: "The newest Business Profile audit's score out of 100.", right: true, first: "desc" },
  { key: "lastScanAt", name: "Last scan", right: true, first: "desc" },
  { key: "nextRunAt", name: "Next run", tip: "The next repeating scan due for this client.", right: true, first: "asc" },
  { key: "status", name: "Status", tip: "Dropping: average rank fell by half a place or more. Stale: no scan in 30 days and none scheduled. Improving: rank up, or AI or GBP score up 5+ when there's no rank history.", first: "asc" },
];

const pct = (v: number | null) => (v == null ? "–" : `${Math.round(v * 100)}%`);

/** Every client in one sortable table: the agency's health check. */
export function HealthTable({ rows }: { rows: HealthRow[] }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "status", dir: "asc" });
  const sorted = useMemo(() => sortRows(rows, sort.key, sort.dir), [rows, sort]);
  const th = "px-3 py-2.5 text-caption font-semibold whitespace-nowrap first:pl-5 last:pr-5";
  const td = "px-3 py-3 whitespace-nowrap first:pl-5 last:pr-5";

  return (
    <div className={`${card} mt-[26px] overflow-hidden`}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-small">
          <thead className="border-b border-border bg-surface-2">
            <tr>
              {COLUMNS.map((c, i) => {
                const on = sort.key === c.key;
                return (
                  <th key={c.key} scope="col" aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : undefined} className={`${th} ${c.right ? "text-right" : "text-left"} ${i === 0 ? "sticky left-0 z-[1] bg-surface-2" : ""}`}>
                    <span className={`inline-flex items-center gap-0.5 ${c.right ? "flex-row-reverse" : ""}`}>
                      <button
                        type="button"
                        onClick={() => setSort((s) => (s.key === c.key ? { key: c.key, dir: s.dir === "asc" ? "desc" : "asc" } : { key: c.key, dir: c.first ?? "asc" }))}
                        className={`inline-flex items-center gap-1 rounded hover:text-fg ${focusRing}`}
                      >
                        {c.name}
                        {on ? sort.dir === "asc" ? <CaretUp weight="bold" className="size-3" /> : <CaretDown weight="bold" className="size-3" /> : <span className="size-3" />}
                      </button>
                      {c.tip && <InfoTip label={c.name}>{c.tip}</InfoTip>}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sorted.map((r) => (
              <tr key={r.client.id} className="group transition-colors hover:bg-hover">
                <td className={`${td} sticky left-0 z-[1] max-w-[260px] bg-surface group-hover:bg-hover`}>
                  <Link href={clientHref(r.client.id)} className={`block truncate rounded font-semibold hover:underline ${focusRing}`}>
                    {r.client.business.name}
                  </Link>
                </td>
                <td className={`${td} text-right font-mono`}>{r.keywords || "–"}</td>
                <td className={`${td} text-right`}>
                  <span className="inline-flex items-baseline justify-end gap-1.5">
                    <Change value={r.rankChange} />
                    <span className="font-mono font-semibold">{r.avgRank == null ? "–" : r.avgRank.toFixed(1)}</span>
                  </span>
                </td>
                <td className={`${td} text-right font-mono`}>{pct(r.top3)}</td>
                <td className={`${td} text-right font-mono`}>{pct(r.ai)}</td>
                <td className={`${td} text-right font-mono`}>{r.gbp ?? "–"}</td>
                <td className={`${td} text-right`}>{r.lastScanAt ? fmtDate(r.lastScanAt) : "–"}</td>
                <td className={`${td} text-right`}>{r.nextRunAt ? fmtDate(r.nextRunAt) : "–"}</td>
                <td className={td}>
                  <StatusFlag status={r.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
