import { activePoints, computeMetrics, ranksOf } from "@/tools/geogrid/grid";
import { rankPin, type PinDatum } from "@/tools/geogrid/scale";
import type { Scan } from "@/tools/geogrid/types";

/** A rank pin outside the map: lists, legends, the overview card. Same CSS as the map pins. */
export function RankPin({ rank, datum, size = 28, className = "", style }: { rank?: number | null; datum?: PinDatum; size?: number; className?: string; style?: React.CSSProperties }) {
  const d = datum ?? rankPin(rank);
  return (
    <span
      className={`gg-pin shrink-0 ${className}`}
      data-kind={d.kind}
      data-first={d.first ? "" : undefined}
      data-len={d.label.length >= 3 ? "3" : undefined}
      style={{ "--pin": `${size}px`, "--pin-bg": d.bg, "--pin-fg": d.fg, ...style } as React.CSSProperties}
    >
      {d.label}
    </span>
  );
}

/** A tiny dot-matrix of a scan, for cards and menus. No map, no numbers: just the shape of the result. */
export function MiniHeatmap({ scan, placeIdx, className = "" }: { scan: Scan; placeIdx?: number; className?: string }) {
  const ranks = ranksOf(scan, placeIdx ?? scan.targetIdx);
  const { size } = scan.grid;
  const cell = 100 / size;
  return (
    <svg viewBox="0 0 100 100" className={className} role="img" aria-label={`Heatmap thumbnail, ${size} by ${size}`}>
      {activePoints(scan.grid).map((p) => {
        const d = rankPin(ranks.get(p.i));
        const solid = d.kind === "rank";
        return <circle key={p.i} cx={(p.col + 0.5) * cell} cy={(p.row + 0.5) * cell} r={cell * (solid ? 0.41 : 0.16)} style={{ fill: solid ? d.bg : "var(--border-strong)" }} />;
      })}
    </svg>
  );
}

export function scanHeadline(scan: Scan) {
  return computeMetrics([...ranksOf(scan, scan.targetIdx).values()], scan.depth);
}
