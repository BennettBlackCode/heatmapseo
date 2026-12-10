"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Plus } from "@phosphor-icons/react";
import { useWorkspace } from "@/components/account/workspace";
import { ClientTable } from "@/components/overview/client-table";
import { FirstRun } from "@/components/overview/first-run";
import { RecentGrid } from "@/components/overview/recent-grid";
import { SpendStrip } from "@/components/overview/spend-strip";
import { PageHead, pageCta } from "@/components/ui/page-head";
import { Bone, Loading, PanelSkeleton } from "@/components/ui/skeleton";
import { useClients } from "@/lib/clients/store";
import { useProvider, useScans } from "@/lib/geogrid/hooks";
import { clientRows, recentScans } from "@/lib/geogrid/portfolio";
import { useSchedules } from "@/lib/geogrid/schedules";

/**
 * The home page: recent scans and how they moved, clients at a glance (worst news first),
 * then this month's DataForSEO spend. With no scans, it starts the first one.
 */
export function Overview() {
  const { scans, loaded } = useScans();
  const provider = useProvider();
  const ws = useWorkspace();
  const schedules = useSchedules();
  const { clients, loaded: clientsLoaded } = useClients();
  const empty = loaded && !scans.length;

  const recent = useMemo(() => recentScans(scans), [scans]);
  const rows = useMemo(() => clientRows(clients.map((c) => c.id), scans), [clients, scans]);
  /** The next repeat of any of a business's keywords. */
  const nextRun = (businessId: string) =>
    schedules
      .filter((s) => s.businessId === businessId && s.active)
      .map((s) => s.nextRunAt)
      .sort()[0];

  return (
    <>
      <PageHead title="Overview">
        {loaded && !empty && (
          <>
            {provider === "mock" && <p className="mr-auto text-[14px] text-fg-muted">These are sample scans.</p>}
            <Link href="/tools/geogrid/new" className={pageCta}>
              <Plus weight="bold" className="size-4" /> New scan
            </Link>
          </>
        )}
      </PageHead>

      {!loaded && (
        <Loading>
          <Bone className="mb-4 h-8 w-[360px] max-w-full !rounded-xl" />
          <div className="grid gap-4 sm:grid-cols-[repeat(auto-fill,minmax(240px,1fr))]">
            {Array.from({ length: 4 }, (_, i) => (
              <Bone key={i} className="h-[300px] !rounded-card" />
            ))}
          </div>
          <PanelSkeleton lines={5} height={360} className="mt-12" />
        </Loading>
      )}

      {empty && <FirstRun />}

      {loaded && !empty && (
        <>
          <RecentGrid recent={recent} />
          {clientsLoaded && <ClientTable clients={clients} rows={rows} nextRun={nextRun} />}
          {provider === "dataforseo" && ws?.plan !== "free" && <SpendStrip />}
        </>
      )}
    </>
  );
}
