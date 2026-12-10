"use client";

import { CostLines } from "@/components/gbp-audit/cost";
import { InfoTip } from "@/components/ui/tooltip";
import { fmtUsd } from "@/tools/geogrid/grid";
import type { CostLine } from "@/tools/gbp-audit/types";

/** "Up to $0.045" with the reviews billed per business behind an (i). Demo runs are free. */
export function CostEstimate({ lines, demo, className = "" }: { lines: CostLine[]; demo: boolean; className?: string }) {
  const total = lines.reduce((s, l) => s + l.usd, 0);
  return (
    <div className={`flex min-w-0 items-center gap-1.5 ${className}`}>
      <span className="text-small font-medium whitespace-nowrap">Up to</span>
      <span className="text-stat leading-9 font-semibold tracking-[-.02em] whitespace-nowrap tabular-nums">{demo ? "$0.00" : fmtUsd(total)}</span>
      <InfoTip label="cost" width={280}>
        {demo ? "Demo data is free. With a DataForSEO key this run would cost up to:" : "The most DataForSEO can charge: reviews read per business, billed per 10. The real charge is recorded when the tasks are sent."}
        <CostLines lines={lines} />
      </InfoTip>
    </div>
  );
}
