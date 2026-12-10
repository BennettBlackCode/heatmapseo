"use client";

import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react";
import { MiniHeatmap } from "@/components/geogrid/rank-pin";
import { focusRing } from "@/components/ui/controls";
import type { Scan } from "@/tools/geogrid/types";

export const card = "min-w-0 rounded-card border border-border bg-surface";
export const cardTitle = "text-[18px] leading-[1.3] font-medium";

const TONE = { improving: "bg-good-soft text-good", dropping: "bg-bad-soft text-bad", steady: "bg-chip text-fg-muted", live: "bg-accent-soft text-accent-strong" };

/** A status pill with a dot. */
export function Badge({ tone, children, dot = true, className = "", title }: { tone: keyof typeof TONE; children: React.ReactNode; dot?: boolean; className?: string; title?: string }) {
  return (
    <span title={title} className={`inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-caption font-semibold whitespace-nowrap ${TONE[tone]} ${className}`}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/** A scan's dot-matrix on a map-coloured tile. */
export function Thumb({ scan, className = "size-12 p-[5px] sm:size-14 sm:p-1.5" }: { scan: Scan; className?: string }) {
  return (
    <span className={`block shrink-0 rounded-[10px] bg-map-land ${className}`}>
      <MiniHeatmap scan={scan} className="size-full" />
    </span>
  );
}

/** "View all →" */
export function ArrowLink({ href, children, className = "" }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={`${className} group inline-flex shrink-0 items-center gap-1.5 rounded-sm text-nav font-semibold whitespace-nowrap transition-colors hover:text-accent-strong ${focusRing}`}>
      {children} <ArrowRight weight="bold" className="size-3.5 transition-transform group-hover:translate-x-[3px]" />
    </Link>
  );
}

const LEGEND = [
  ["1–3", "var(--rank-s1)"],
  ["4–10", "var(--rank-s4)"],
  ["11–20", "linear-gradient(90deg, var(--rank-s5) 50%, var(--rank-s6) 50%)"],
  ["Not found", "var(--track)"],
] as const;

/** What the pin colours mean. */
export function RankLegend({ className = "" }: { className?: string }) {
  return (
    <div className={`flex flex-wrap gap-x-3 gap-y-1.5 text-caption text-fg-muted ${className}`}>
      {LEGEND.map(([label, background]) => (
        <span key={label} className="inline-flex items-center gap-1.5">
          <i className="size-2 shrink-0 rounded-full" style={{ background }} />
          {label}
        </span>
      ))}
    </div>
  );
}
