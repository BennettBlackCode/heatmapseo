"use client";

import Link from "next/link";
import { CaretRight, CircleNotch } from "@phosphor-icons/react";
import { Change } from "@/components/clients/parts";
import { card, ScoreRing } from "@/components/gbp-audit/report";
import { focusRing } from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/empty-state";
import { PanelSkeleton } from "@/components/ui/skeleton";
import { useCitationRuns } from "@/lib/citations/client";
import { fmtDateYear } from "@/lib/geogrid/format";

const row = `flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-hover sm:gap-[18px] sm:px-5 ${focusRing}`;

/** A client's citation checks, newest first: the Citations tab on the client page. */
export function ClientCitations({ id }: { id: string }) {
  const { runs, loaded } = useCitationRuns();
  if (!loaded) return <PanelSkeleton lines={4} />;
  const mine = runs.filter((r) => r.business.id === id);
  if (!mine.length)
    return <EmptyState small title="No citation checks for this client yet" text="Find the sites where its name, address or phone is missing or wrong." action={{ label: "New check", href: `/tools/citations/new?business=${encodeURIComponent(id)}` }} />;
  return (
    <ul className={`${card} divide-y divide-border overflow-hidden`}>
      {mine.map((r, i) => {
        const prev = mine.slice(i + 1).find((p) => p.status !== "running");
        const running = r.status === "running";
        const change = !running && prev ? r.score - prev.score : null;
        return (
          <li key={r.id}>
            <Link href={`/tools/citations/${r.id}`} className={row}>
              {running ? (
                <span className="grid size-14 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
                  <CircleNotch weight="bold" className="size-5 animate-spin motion-reduce:animate-none" aria-label="Running" />
                </span>
              ) : (
                <ScoreRing score={r.score} size={56} stroke={10} />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-nav font-semibold">{fmtDateYear(r.createdAt)}</span>
                <span className="mt-0.5 block truncate text-caption font-medium">{running ? "Checking…" : `${r.live}/${r.checked} live · ${r.toFix} to fix`}</span>
              </span>
              <span className="w-[76px] shrink-0 text-right">
                <Change value={change} whole />
              </span>
              <CaretRight weight="bold" className="size-4 shrink-0 text-icon" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
