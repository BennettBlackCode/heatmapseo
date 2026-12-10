"use client";

import Link from "next/link";
import { Sparkle } from "@phosphor-icons/react";
import { btnOutline, btnPrimary as uiBtnPrimary } from "@/components/ui/controls";
import type { AiRun } from "@/tools/ai-visibility/types";

export const btnGhost = btnOutline;
export const btnPrimary = uiBtnPrimary;
export const input = "h-10 w-full rounded-[12px] border border-border-strong bg-surface px-3 text-small outline-none transition-colors placeholder:text-fg-subtle focus:border-fg";

export const pct = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v * 100)}%`);
export const fmtUsd = (n: number) => `$${n > 0 && n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`;

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const dateYearFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
export const fmtDate = (iso: string) => dateFmt.format(new Date(iso));
export const fmtDateYear = (iso: string) => dateYearFmt.format(new Date(iso));
export const fmtTime = (iso: string) => timeFmt.format(new Date(iso));

/** Runs of the same business, oldest first. */
export const historyOf = (runs: AiRun[], run: AiRun) => runs.filter((r) => r.business.id === run.business.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

export { DemoBadge } from "@/components/ui/controls";

/** A thin share bar. `you` paints it in the accent. */
export function Bar({ value, you = false, className = "" }: { value: number; you?: boolean; className?: string }) {
  return (
    <span className={`block h-1.5 overflow-hidden rounded-full bg-track ${className}`} aria-hidden>
      <span className={`block h-full rounded-full ${you ? "bg-accent" : "bg-fg"}`} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </span>
  );
}

export function Notice({ title, children, href = "/tools/ai-visibility", action = "All checks" }: { title: string; children?: React.ReactNode; href?: string; action?: string }) {
  return (
    <div className="grid min-h-[60dvh] place-items-center p-8 text-center">
      <div className="max-w-[380px]">
        <div className="mx-auto grid size-12 place-items-center rounded-full bg-chip">
          <Sparkle weight="fill" className="size-5" />
        </div>
        <h1 className="mt-4 text-h2 font-semibold">{title}</h1>
        {children && <p className="mt-1.5 text-small leading-[1.5] text-fg-muted">{children}</p>}
        <Link href={href} className={`${btnPrimary} mt-5`}>
          {action}
        </Link>
      </div>
    </div>
  );
}
