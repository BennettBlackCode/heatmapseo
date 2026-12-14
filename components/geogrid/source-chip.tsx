"use client";

import { MapTrifold, MagnifyingGlass } from "@phosphor-icons/react";
import { focusRing } from "@/components/ui/controls";
import { Tooltip } from "@/components/ui/tooltip";
import { sourceOf, SOURCE_LABEL } from "@/tools/geogrid/scan";
import type { Scan } from "@/tools/geogrid/types";

const TIP = {
  maps: "Ranks in the Google Maps list.",
  pack: "Ranks in the 3-pack on Google Search and its “More places” list, top 10. Google weighs how well known a business is a little more here than in the Maps app.",
};

/**
 * Which Google results a scan read. Only a 3-pack scan needs saying: a plain
 * Google Maps scan shows nothing. When the same run also scanned the other source,
 * it is a two-way switch between them.
 */
export function SourceChip({ scan, sibling, onPick }: { scan: Scan; sibling?: Scan; onPick?: (id: string) => void }) {
  const source = sourceOf(scan);

  if (sibling && onPick) {
    const options = [scan, sibling].sort((a, b) => (sourceOf(a) === "maps" ? -1 : 1) - (sourceOf(b) === "maps" ? -1 : 1));
    return (
      <div role="radiogroup" aria-label="Source" className="inline-flex h-8 items-center rounded-full bg-chip p-[3px]">
        {options.map((s) => {
          const on = s.id === scan.id;
          const Icon = sourceOf(s) === "pack" ? MagnifyingGlass : MapTrifold;
          return (
            <button key={s.id} type="button" role="radio" aria-checked={on} onClick={() => !on && onPick(s.id)} className={`inline-flex h-full items-center gap-1.5 rounded-full px-2.5 text-caption font-medium whitespace-nowrap transition-colors ${focusRing} ${on ? "bg-surface text-fg shadow-pop" : "text-fg hover:bg-selected"}`}>
              <Icon weight={on ? "fill" : "bold"} className="size-3.5" />
              {SOURCE_LABEL[sourceOf(s)]}
            </button>
          );
        })}
      </div>
    );
  }

  if (source === "maps") return null;
  const Icon = MagnifyingGlass;
  return (
    <Tooltip focusable width={236} content={TIP[source]}>
      <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-chip px-3 text-small font-medium whitespace-nowrap">
        <Icon weight="bold" className="size-3.5" />
        {SOURCE_LABEL[source]}
      </span>
    </Tooltip>
  );
}
