"use client";

import { MapPin, Star } from "@phosphor-icons/react";
import { ThemeToggle } from "@/components/theme-toggle";
import { DemoBadge } from "@/components/ui/controls";
import { fmtDateYear } from "@/lib/geogrid/format";
import type { ReviewRun } from "@/tools/reviews/types";
import { ReviewsReport } from "./report";

/**
 * The public, read-only view of one reviews run, opened from a share link. It
 * gets the run from /api/share/<token> only, so it works without the site
 * password and never touches the run list or anything that costs money.
 */
export function SharedReviews({ run }: { run: ReviewRun }) {
  const you = run.contenders.find((c) => c.you);
  return (
    <div className="mx-auto min-h-dvh max-w-[1180px] px-4 py-5 md:px-8 md:py-7">
      <div className="flex items-center gap-3">
        <span className="inline-flex flex-1 items-center gap-1.5 text-small font-medium">
          <span className="grid size-5 place-items-center rounded-full bg-inverse text-inverse-fg">
            <MapPin weight="fill" className="size-3" />
          </span>
          HeatmapSEO
        </span>
        {run.provider === "mock" && <DemoBadge />}
        <div className="w-[96px]">
          <ThemeToggle />
        </div>
      </div>
      <header className="mt-7 mb-[22px]">
        <h1 className="text-[30px] leading-[1.15] font-medium tracking-[-.03em] md:text-display">{run.business.name}</h1>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 text-small font-medium">
          {you?.rating != null && (
            <span className="inline-flex items-center gap-1 font-mono">
              <Star weight="fill" className="size-3.5 text-star" />
              {you.rating.toFixed(1)}
              {you.total != null && <span className="font-normal">({you.total.toLocaleString("en-US")})</span>}
            </span>
          )}
          <span>Review velocity</span>
          <span className="inline-flex h-6 items-center rounded-full bg-chip px-2 text-caption font-medium">{fmtDateYear(run.createdAt)}</span>
        </div>
      </header>
      <ReviewsReport run={run} />
    </div>
  );
}
