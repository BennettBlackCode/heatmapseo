"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { MiniHeatmap } from "@/components/geogrid/rank-pin";
import { focusRing, SegmentedControl } from "@/components/ui/controls";
import { gridLabel } from "@/tools/geogrid/grid";
import { rank1 } from "@/lib/geogrid/format";
import { wayOf, type RecentScan } from "@/lib/geogrid/portfolio";
import { ArrowLink } from "./parts";
import { RankPill, when } from "./pill";

type View = "all" | "down" | "up";

function ScanTile({ r }: { r: RecentScan }) {
  const { scan, m, d } = r;
  const running = scan.status === "running";
  return (
    <Link
      href={`/tools/geogrid/${scan.id}`}
      className={`flex min-w-0 overflow-hidden rounded-card border border-border bg-surface transition-[border-color,box-shadow] hover:border-icon hover:shadow-card max-sm:flex-row sm:flex-col ${focusRing}`}
    >
      <div className="lined grid shrink-0 place-items-center border-line p-3 max-sm:border-r sm:border-b sm:p-4">
        <span className="grid size-24 place-items-center sm:size-[172px]">
          <MiniHeatmap scan={scan} className="size-full" />
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col px-3.5 py-3 leading-[1.35] sm:px-4 sm:py-3.5">
        <b className="truncate text-[15px] font-semibold">{scan.keyword}</b>
        <span className="mb-2 truncate text-[13.5px] text-fg-muted sm:mb-3">
          {scan.business.name} · <span className="font-mono">{gridLabel(scan.grid)}</span>
        </span>
        <div className="mt-auto flex items-center gap-2 border-t border-dashed border-dash pt-[9px] sm:pt-3">
          {running ? (
            <>
              <span className="inline-flex h-[22px] items-center gap-1.5 rounded-full bg-accent-soft px-2 font-mono text-[12px] font-medium text-accent-strong">
                <i className="size-1.5 rounded-full bg-current" />
                {scan.points.length}/{scan.total}
              </span>
              <small className="text-[12.5px] text-fg-subtle">Scanning</small>
            </>
          ) : (
            <>
              <small className="text-[12.5px] text-fg-subtle max-sm:hidden">Avg rank</small>
              <b className="font-head text-[20px] leading-none font-medium tracking-[-.03em]">{rank1(m.avgRank)}</b>
              {r.d === null ? <RankPill>First scan</RankPill> : <RankPill d={d} />}
            </>
          )}
          <span className="ml-auto text-[13px] whitespace-nowrap text-fg-subtle">{when(scan.createdAt)}</span>
        </div>
      </div>
    </Link>
  );
}

/** The newest scan of each keyword, with how it moved since the scan before. */
export function RecentGrid({ recent }: { recent: RecentScan[] }) {
  const [view, setView] = useState<View>("all");
  const lists = useMemo(() => {
    const done = recent.filter((r) => r.d !== null);
    return {
      all: recent.slice(0, 8),
      down: done.filter((r) => wayOf(r.d) === "down").sort((a, b) => b.d! - a.d!),
      up: done.filter((r) => wayOf(r.d) === "up").sort((a, b) => a.d! - b.d!),
    };
  }, [recent]);
  const count = (n: number) => <span className="ml-1.5 font-mono text-[12px] text-fg-subtle">{n}</span>;
  const shown = lists[view];
  return (
    <section aria-labelledby="ov-recent">
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <h2 id="ov-recent" className="text-h2 font-medium">
          Recent scans
        </h2>
        <SegmentedControl
          label="Show"
          value={view}
          onChange={setView}
          className="max-sm:order-3 max-sm:w-full"
          options={[
            { value: "all", label: "Newest" },
            { value: "down", label: <>Dropped{count(lists.down.length)}</> },
            { value: "up", label: <>Improved{count(lists.up.length)}</> },
          ]}
        />
        <ArrowLink href="/tools/geogrid" className="ml-auto">
          View all
        </ArrowLink>
      </div>
      {shown.length ? (
        <div className="grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(240px,1fr))] sm:gap-4">
          {shown.map((r) => (
            <ScanTile key={r.scan.id} r={r} />
          ))}
        </div>
      ) : (
        <p className="rounded-card border border-dashed border-dash px-5 py-8 text-center text-small text-fg-muted">
          {view === "down" ? "Nothing dropped since the scan before." : "Nothing improved since the scan before yet."}
        </p>
      )}
    </section>
  );
}
