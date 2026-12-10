"use client";

import { useEffect, useState } from "react";
import { LinkBreak } from "@phosphor-icons/react";
import { BrandFooter, BrandMark } from "@/components/branding/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { DemoBadge } from "@/components/ui/controls";
import { ReportSkeleton } from "@/components/ui/skeleton";
import { isProspectLike, type ProspectBundle } from "@/tools/prospects/types";
import { ProspectReport } from "./report";

/**
 * The public, read-only prospect report behind a share link. It loads through
 * /api/share/<token> only, so it works without the site password and never
 * touches the lists, settings or anything that costs money.
 */
export function SharedProspect({ token }: { token: string }) {
  const [state, setState] = useState<{ bundle?: ProspectBundle; gone?: boolean }>({});

  useEffect(() => {
    let alive = true;
    fetch(`/api/share/${encodeURIComponent(token)}`)
      .then(async (r) => (r.ok ? ((await r.json()) as Partial<ProspectBundle>) : null))
      .then((body) => alive && setState(body && isProspectLike(body.prospect) && Array.isArray(body.scans) ? { bundle: { prospect: body.prospect, scans: body.scans, audit: body.audit ?? null } } : { gone: true }))
      .catch(() => alive && setState({ gone: true }));
    return () => {
      alive = false;
    };
  }, [token]);

  if (state.gone) {
    return (
      <div className="grid min-h-dvh place-items-center p-8 text-center">
        <div className="max-w-[320px]">
          <div className="mx-auto grid size-12 place-items-center rounded-full bg-chip">
            <LinkBreak weight="bold" className="size-5" />
          </div>
          <h1 className="mt-4 text-h2 font-semibold">This link is off</h1>
          <p className="mt-1.5 text-small leading-[1.5] text-fg-muted">Ask whoever sent it for a new one.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-dvh max-w-[1180px] px-4 py-5 md:px-8 md:py-7">
      {state.bundle ? (
        <ProspectReport
          bundle={state.bundle}
          header={
            <div className="flex items-center gap-3">
              <div className="flex min-w-0 flex-1 items-center">
                <BrandMark />
              </div>
              {state.bundle.prospect.provider === "mock" && <DemoBadge />}
              <div className="w-[96px]">
                <ThemeToggle />
              </div>
            </div>
          }
          footer={<BrandFooter />}
        />
      ) : (
        <ReportSkeleton split="lg:grid-cols-1" />
      )}
    </div>
  );
}
