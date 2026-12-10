import { wayOf } from "@/lib/geogrid/portfolio";

const TONE = { up: "bg-good-soft text-good", down: "bg-bad-soft text-bad", flat: "bg-chip text-fg-muted" };

/**
 * How far an average rank moved: "▼ 3.9" is worse (the rank number rose), "▲ 1.4" better.
 * With children instead of `d`, a plain grey pill ("First scan").
 */
export function RankPill({ d, children }: { d?: number | null; children?: React.ReactNode }) {
  if (d == null)
    return <span className={`inline-flex h-[22px] shrink-0 items-center rounded-full px-2 text-[12px] font-medium whitespace-nowrap ${TONE.flat}`}>{children}</span>;
  const way = wayOf(d);
  return (
    <span className={`inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 font-mono text-[12px] font-medium whitespace-nowrap ${TONE[way]}`}>
      <span aria-hidden className="text-[0.8em]">{way === "down" ? "▼" : way === "up" ? "▲" : "="}</span>
      <span className="sr-only">{way === "down" ? "Worse by" : way === "up" ? "Better by" : "About the same,"}</span>
      {Math.abs(d).toFixed(1)}
    </span>
  );
}

/** The arrow and colour of a rank move, for inline text. */
export function moveTone(d: number) {
  const way = wayOf(d);
  return { arrow: way === "down" ? "▼" : way === "up" ? "▲" : "=", cls: way === "down" ? "text-bad" : way === "up" ? "text-good" : "text-fg-subtle" };
}

const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
/** "Today", or "Dec 17". */
export const when = (iso: string, now = new Date()) => (sameDay(new Date(iso), now) ? "Today" : dayFmt.format(new Date(iso)));
