"use client";

import { BrandFooter, BrandMark } from "@/components/branding/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { DemoBadge } from "@/components/ui/controls";
import { fmtDateYear } from "@/lib/geogrid/format";
import type { Audit } from "@/tools/gbp-audit/types";
import { AuditReport, ProfileLine } from "./report";

/**
 * The public, read-only view of one audit, opened from a share link. It gets
 * its audit from /api/share/<token> only, so it works without the site password
 * and never touches the audit list or anything that costs money.
 */
export function SharedAudit({ audit }: { audit: Audit }) {
  return (
    <div className="mx-auto min-h-dvh max-w-[1180px] px-4 py-5 md:px-8 md:py-7">
      <div className="flex items-center gap-3">
        <span className="flex min-w-0 flex-1 items-center">
          <BrandMark />
        </span>
        {audit.provider === "mock" && <DemoBadge />}
        <div className="w-[96px]">
          <ThemeToggle />
        </div>
      </div>
      <header className="mt-7 mb-[22px]">
        <h1 className="text-[30px] leading-[1.15] font-medium tracking-[-.03em] md:text-display">{audit.subject.name}</h1>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
          <ProfileLine profile={audit.subject} />
          <span className="inline-flex h-6 items-center rounded-full bg-chip px-2 text-caption font-medium">{fmtDateYear(audit.createdAt)}</span>
        </div>
      </header>
      <AuditReport audit={audit} />
      <BrandFooter className="mt-10" />
    </div>
  );
}
