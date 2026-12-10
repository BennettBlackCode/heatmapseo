"use client";

import Link from "next/link";
import { ProspectPreview, EmptyState } from "@/components/ui/empty-state";
import { PageHead, pageCta } from "@/components/ui/page-head";
import { useEffect, useState } from "react";
import { Crosshair, LinkSimple, Plus } from "@phosphor-icons/react";
import { card } from "@/components/clients/parts";
import { focusRing } from "@/components/ui/controls";
import { ListSkeleton } from "@/components/ui/skeleton";
import { InfoTip } from "@/components/ui/tooltip";
import { areaOf, fmtDate } from "@/lib/geogrid/format";
import { listProspects } from "@/lib/prospects/client";
import type { Prospect } from "@/tools/prospects/types";
import { prospectHref } from "./parts";

function Row({ p }: { p: Prospect }) {
  const b = p.business;
  return (
    <Link href={prospectHref(p.id)} className={`group flex flex-col ${card} p-[18px] transition-[border-color,box-shadow] hover:border-icon hover:shadow-card ${focusRing}`}>
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-chip">
          <Crosshair weight="bold" className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-title font-semibold">{b.name}</h3>
          <p className="truncate text-small text-fg-muted">{[areaOf(b.address), b.category].filter(Boolean).join(" · ") || b.address}</p>
        </div>
        {p.shareToken && (
          <span title="Share link is on" className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
            <LinkSimple weight="bold" className="size-3.5" />
          </span>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        {p.keywords.map((k) => (
          <span key={k} className="inline-flex h-6 max-w-full items-center truncate rounded-full bg-chip px-2 text-caption font-medium">
            {k}
          </span>
        ))}
        <span className="ml-auto text-caption font-medium">{fmtDate(p.createdAt)}</span>
      </div>
    </Link>
  );
}

export function ProspectList() {
  const [list, setList] = useState<Prospect[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    listProspects()
      .then((l) => alive && setList(l))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Reports couldn't be loaded."));
    return () => {
      alive = false;
    };
  }, []);

  if (!list && !error) return <ListSkeleton count={3} actions={160} />;

  return (
    <>
      <PageHead title="Prospects">
        <InfoTip label="prospect reports" width={280}>
          One-off sales reports for businesses that aren&apos;t clients yet: a Local Visibility score, heatmaps for up to three keywords, the competitors beating them and the next moves. Share one as a link in your branding.
        </InfoTip>
        {!!list?.length && (
          <Link href="/tools/prospects/new" className={pageCta}>
            <Plus weight="bold" className="size-4" /> New report
          </Link>
        )}
      </PageHead>

      {error && <p className={`${card} p-5 text-small font-medium`}>{error}</p>}

      {list && list.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {list.map((p) => (
            <Row key={p.id} p={p} />
          ))}
        </div>
      )}

      {list && !list.length && <EmptyState title="Make a report that wins the client" text="Scan a business you want to sign. Send them a link that shows where they rank." action={{ label: "New report", href: "/tools/prospects/new" }} preview={<ProspectPreview />} />}
    </>
  );
}
