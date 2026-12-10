"use client";

import { InfoTip } from "@/components/ui/tooltip";
import { fmtUsd } from "@/tools/geogrid/grid";
import type { CostLine } from "@/tools/gbp-audit/types";

/** The worked sum behind a cost, inside a tooltip: one line per kind of DataForSEO call. */
export function CostLines({ lines }: { lines: CostLine[] }) {
  const total = lines.reduce((s, l) => s + l.usd, 0);
  return (
    <span className="mt-2 grid grid-cols-[1fr_auto_auto] gap-x-3 gap-y-1 border-t border-inverse-fg/20 pt-2 font-mono">
      {lines.map((l) => (
        <span key={l.label} className="contents">
          <span className="font-sans">{l.label}</span>
          <span className="text-right">×{l.calls}</span>
          <span className="text-right">${l.usd.toFixed(4)}</span>
        </span>
      ))}
      <span className="contents font-medium">
        <span className="font-sans">Total</span>
        <span />
        <span className="text-right">${total.toFixed(4)}</span>
      </span>
    </span>
  );
}

/** "Up to $0.087" with the breakdown behind an (i). Demo runs are free. */
export function CostEstimate({ lines, demo, className = "" }: { lines: CostLine[]; demo: boolean; className?: string }) {
  const total = lines.reduce((s, l) => s + l.usd, 0);
  return (
    <div className={`flex min-w-0 items-center gap-1.5 ${className}`}>
      <span className="text-small font-medium whitespace-nowrap">Up to</span>
      <span className="text-stat leading-9 font-semibold tracking-[-.02em] whitespace-nowrap tabular-nums">{demo ? "$0.00" : fmtUsd(total)}</span>
      <InfoTip label="cost" width={264}>
        {demo ? "Demo data is free. With a DataForSEO key this audit would cost up to:" : "The most DataForSEO can charge for this audit. The real charge is recorded when it finishes."}
        <CostLines lines={lines} />
      </InfoTip>
    </div>
  );
}
