import { RankPin } from "@/components/geogrid/rank-pin";
import { activePoints, ranksOf } from "@/tools/geogrid/grid";
import type { Scan } from "@/tools/geogrid/types";

/**
 * A scan drawn with the same pins as the full heatmap, over sketched streets
 * (the real map lives on the scan page). Square, and the pins scale with it.
 */
export function ScanMap({ scan, className = "" }: { scan: Scan; className?: string }) {
  const { size } = scan.grid;
  const ranks = ranksOf(scan, scan.targetIdx);
  return (
    <div className={`relative aspect-square overflow-hidden rounded-inset bg-map-land [container-type:inline-size] ${className}`} role="img" aria-label={`Heatmap of “${scan.keyword}” for ${scan.business.name}, ${size} by ${size}`}>
      <svg viewBox="0 0 400 400" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
        <path d="M300 250 C 330 238, 380 262, 410 286 L 410 410 L 320 410 Z" className="fill-map-park" />
        <path d="M-10 0 L 70 0 C 60 48, 30 72, -10 84 Z" className="fill-map-water" />
        <g className="stroke-map-street" strokeWidth="2.5" fill="none">
          <path d="M-10 196 L 410 214" /><path d="M200 -10 L 215 410" />
          <path d="M40 -10 L 60 410" /><path d="M350 -10 L 360 410" />
          <path d="M-10 36 L 410 48" /><path d="M-10 366 L 410 378" />
        </g>
        <g className="stroke-map-road" strokeWidth="6" fill="none" strokeLinecap="round">
          <path d="M-10 110 C 120 86, 220 146, 410 116" />
          <path d="M-10 292 C 140 280, 260 330, 410 304" />
          <path d="M120 -10 C 110 146, 150 268, 130 410" />
          <path d="M290 -10 C 300 110, 270 244, 300 410" />
        </g>
      </svg>
      <div className="absolute inset-[5%]">
        {activePoints(scan.grid).map((p) => (
          <RankPin
            key={p.i}
            rank={ranks.get(p.i)}
            className="absolute -translate-x-1/2 -translate-y-1/2"
            // 90cqw is the pin area; each pin fills most of its cell.
            style={{ "--pin": `${(90 / size) * 0.84}cqw`, left: `${((p.col + 0.5) / size) * 100}%`, top: `${((p.row + 0.5) / size) * 100}%` } as React.CSSProperties}
          />
        ))}
      </div>
    </div>
  );
}
