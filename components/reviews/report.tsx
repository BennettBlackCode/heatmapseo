"use client";

import { useMemo, useState } from "react";
import { ArrowSquareOut, Star } from "@phosphor-icons/react";
import { Sparkline } from "@/components/clients/parts";
import { card } from "@/components/gbp-audit/report";
import { focusRing, SegmentedControl } from "@/components/ui/controls";
import { InfoTip, Tooltip } from "@/components/ui/tooltip";
import type { RecentReview, ReviewRun } from "@/tools/reviews/types";
import { buildReport, CATCH_MONTHS, fmtHours, type Insight, type Report, type Stats } from "@/tools/reviews/velocity";

const REVIEWS_SHOWN = 8;
const cardTitle = "flex items-center gap-0.5 text-title font-semibold";

/** The business in the accent; competitors in the text colour, fading by rank. */
const RIVAL_SHADES = [88, 64, 44, 30, 19];
export const seriesColor = (you: boolean, n: number) => (you ? "var(--accent)" : `color-mix(in oklab, var(--fg) ${RIVAL_SHADES[n % RIVAL_SHADES.length]}%, transparent)`);

export const fmtPace = (n: number | null) => (n === null ? "–" : n >= 10 ? String(Math.round(n)) : n.toFixed(1).replace(/\.0$/, ""));
const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);

export function YouTag() {
  return <span className="shrink-0 rounded-full bg-accent px-1.5 text-micro font-semibold text-accent-fg">You</span>;
}

/** Pace against the 90 days before: up is good. */
export function Trend({ value, className = "" }: { value: number | null; className?: string }) {
  if (value === null || Math.abs(value) < 0.05) return null;
  const up = value > 0;
  return (
    <span className={`inline-flex items-center gap-0.5 font-mono text-caption font-semibold whitespace-nowrap ${up ? "text-good" : "text-bad"} ${className}`}>
      <span aria-hidden>{up ? "▲" : "▼"}</span>
      <span className="sr-only">{up ? "Up" : "Down"}</span>
      {Math.min(999, Math.round(Math.abs(value) * 100))}%
    </span>
  );
}

function Tile({ name, value, tip, tone }: { name: string; value: React.ReactNode; tip: React.ReactNode; tone?: "good" | "bad" }) {
  return (
    <div className="min-w-0 rounded-inset bg-surface-2 px-3 pt-2.5 pb-3">
      <div className="flex items-center gap-0.5 text-caption font-medium whitespace-nowrap">
        {name}
        <InfoTip label={name}>{tip}</InfoTip>
      </div>
      <div className={`mt-1 truncate font-mono text-[22px] leading-7 font-semibold tracking-[-.02em] ${tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : ""}`}>{value}</div>
    </div>
  );
}

const TONE_DOT = { good: "bg-good", bad: "bg-bad", neutral: "bg-fg" } as const;

/** The plain-words read of the run, most important first. */
export function Insights({ insights }: { insights: Insight[] }) {
  if (!insights.length) return null;
  const [lead, ...rest] = insights;
  return (
    <section aria-label="Takeaways" className={`${card} p-5 sm:p-[22px]`}>
      <p className="flex items-start gap-3 text-[19px] leading-[1.35] font-semibold tracking-[-.015em] sm:text-h2">
        <span className={`mt-[9px] size-2.5 shrink-0 rounded-full ${TONE_DOT[lead.tone]}`} aria-hidden />
        {lead.text}
      </p>
      {rest.length > 0 && (
        <ul className="mt-3.5 grid gap-x-6 gap-y-2 pl-[22px] md:grid-cols-2">
          {rest.map((i) => (
            <li key={i.key} className="flex items-start gap-2.5 text-small leading-[1.45] font-medium">
              <span className={`mt-[6px] size-1.5 shrink-0 rounded-full ${TONE_DOT[i.tone]}`} aria-hidden />
              {i.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PaceCard({ report, run }: { report: Report; run: ReviewRun }) {
  const you = report.you;
  const place = report.ranked.findIndex((s) => s.you) + 1;
  const reached = Number.isFinite(you.coverageDays) ? Math.floor(you.coverageDays) : null;
  return (
    <section aria-label="Your pace" className={`${card} p-5 sm:p-[22px]`}>
      <h2 className={cardTitle}>
        Reviews per month
        <InfoTip label="reviews per month" width={272}>
          New Google reviews a month over the last 90 days.{you.estimated && reached !== null ? ` The ${run.depth} newest reviews only reach back ${reached} days, so this is scaled from those.` : ""} The arrow compares it with the 90 days before.
        </InfoTip>
      </h2>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-mono text-metric font-semibold">
          {fmtPace(you.perMonth)}
          {you.estimated && <span className="text-[32px]">~</span>}
        </span>
        <Trend value={you.trend} className="text-small" />
        {you.perMonth !== null && place > 0 && (
          <span className="rounded-full bg-chip px-2.5 py-0.5 text-caption font-semibold">
            #{place} of {report.ranked.length}
          </span>
        )}
      </div>
      <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Tile name="Last 30 days" value={you.in30 ?? (you.ok ? `${you.sample}+` : "–")} tip="New reviews in the last 30 days." />
        <Tile name="Response rate" value={pct(you.replyRate)} tip="Share of the reviews from the last 180 days that have an owner reply." tone={you.replyRate !== null && you.replyRate < 0.5 ? "bad" : undefined} />
        <Tile name="Reply time" value={fmtHours(you.medianReplyHours)} tip="Median time from a review to the owner's reply, for the ones that got a reply." />
        <Tile name="Since last" value={you.daysSinceLast === null ? "–" : you.daysSinceLast === 0 ? "Today" : `${you.daysSinceLast} d`} tip="Days since the newest review." tone={you.daysSinceLast !== null && you.daysSinceLast > 21 ? "bad" : undefined} />
        <Tile name="Recent rating" value={you.recentRating === null ? "–" : you.recentRating.toFixed(1)} tip={`Average stars of the reviews from the last 90 days.${you.rating !== null ? ` ${you.rating.toFixed(1)} overall.` : ""}`} tone={you.recentRating !== null && you.rating !== null && you.recentRating <= you.rating - 0.25 ? "bad" : undefined} />
        <Tile
          name="To catch #1"
          value={report.needed === null ? "–" : report.needed === 0 ? "Leading" : `${report.needed}/mo`}
          tone={report.needed === 0 ? "good" : report.needed !== null && report.needed > (you.perMonth ?? 0) ? "bad" : undefined}
          tip={report.leader ? `Reviews a month needed to draw level with ${report.leader.name} (${report.leader.total?.toLocaleString("en-US")} reviews) in ${CATCH_MONTHS} months, if it keeps getting ${fmtPace(report.leader.perMonth)} a month.` : "No competitor here has more reviews."}
        />
      </div>
    </section>
  );
}

/** Reviews per 30-day window, one bar per business, grouped by month. */
function VelocityChart({ report }: { report: Report }) {
  const series = useMemo(() => {
    let n = 0;
    // Legend and bars in the run's order of speed, the business first.
    return [report.you, ...report.ranked.filter((s) => !s.you)].map((s) => ({ s, color: seriesColor(s.you, s.you ? 0 : n++) }));
  }, [report]);
  const max = Math.max(1, ...series.flatMap(({ s }) => s.monthly.map((m) => m ?? 0)));
  const step = max <= 5 ? 1 : max <= 12 ? 2 : max <= 30 ? 5 : max <= 60 ? 10 : max <= 150 ? 25 : 50;
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step).reverse();
  const anyMissing = series.some(({ s }) => s.ok && s.monthly.some((m) => m === null));
  const anyEstimated = series.some(({ s }) => s.monthlyEstimated.some(Boolean));

  return (
    <section aria-label="Head to head" className={`${card} flex min-w-0 flex-col p-5 sm:p-[22px]`}>
      <h2 className={cardTitle}>
        Head to head
        <InfoTip label="the chart" width={272}>
          New reviews in each of the last six 30-day windows, newest on the right.{anyEstimated ? " A faded bar is scaled up from the part of the month the reviews read reach." : ""}
          {anyMissing ? " A gap means they don't reach that far back for that business." : ""}
        </InfoTip>
      </h2>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
        {series.map(({ s, color }) => (
          <li key={s.key} className="flex min-w-0 items-center gap-1.5 text-caption font-medium">
            <i className="size-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />
            <span className={`max-w-[170px] truncate ${s.you ? "font-semibold" : ""}`}>{s.name}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex min-h-[200px] flex-1 gap-2" role="img" aria-label="Reviews per month for each business">
        <div className="relative w-6 shrink-0 font-mono text-micro font-medium">
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2 leading-none" style={{ top: `${(1 - t / top) * 100}%` }}>
              {t}
            </span>
          ))}
        </div>
        <div className="relative flex min-w-0 flex-1 flex-col">
          <div className="relative flex-1">
            {ticks.map((t) => (
              <span key={t} className={`absolute inset-x-0 h-px ${t ? "bg-border" : "bg-border-strong"}`} style={{ top: `${(1 - t / top) * 100}%` }} />
            ))}
            <div className="absolute inset-0 flex">
              {report.months.map((label, m) => (
                <Tooltip
                  key={m}
                  className="flex h-full min-w-0 flex-1"
                  width={230}
                  content={
                    <span className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
                      <span className="col-span-2 mb-0.5 font-semibold">{label}</span>
                      {series.map(({ s }) => (
                        <span key={s.key} className="contents">
                          <span className="truncate">{s.name}</span>
                          <span className="text-right font-mono">
                            {s.monthly[m] ?? "–"}
                            {s.monthlyEstimated[m] && "~"}
                          </span>
                        </span>
                      ))}
                    </span>
                  }
                >
                  <span tabIndex={0} className={`flex h-full w-full items-end justify-center gap-[2px] rounded-md px-[6%] transition-colors hover:bg-hover/60 sm:gap-[3px] ${focusRing}`}>
                    {series.map(({ s, color }) => {
                      const v = s.monthly[m];
                      return <i key={s.key} className="block min-w-[3px] flex-1 rounded-t-[3px] transition-[height] duration-500" style={{ height: v === null ? 0 : `${Math.max(v ? 1.5 : 0, (v / top) * 100)}%`, maxWidth: 18, background: color, opacity: s.monthlyEstimated[m] ? 0.45 : 1 }} />;
                    })}
                  </span>
                </Tooltip>
              ))}
            </div>
          </div>
          <div className="mt-2 flex">
            {report.months.map((label, m) => (
              <span key={m} className="flex-1 text-center text-caption font-medium">
                {label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Gap({ s, you }: { s: Stats; you: Stats }) {
  if (s.you) return <span className="font-mono">–</span>;
  if (s.total === null || you.total === null) return <span className="font-mono">–</span>;
  const d = s.total - you.total;
  if (!d) return <span className="font-medium">Level</span>;
  return (
    <span className={`font-mono font-semibold whitespace-nowrap ${d > 0 ? "text-bad" : "text-good"}`}>
      {d > 0 ? "+" : "−"}
      {Math.abs(d).toLocaleString("en-US")}
    </span>
  );
}

const th = "px-3 pt-4 pb-2.5 text-left align-bottom text-caption font-semibold whitespace-nowrap";
const td = "border-t border-border px-3 py-3 whitespace-nowrap";

function HeadTip({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {name}
      <InfoTip label={name}>{children}</InfoTip>
    </span>
  );
}

function Ranking({ report }: { report: Report }) {
  const you = report.you;
  return (
    <section aria-label="Ranking" className={`${card} overflow-hidden`}>
      <h2 className={`${cardTitle} px-5 pt-5 sm:px-[22px]`}>
        Ranking
        <InfoTip label="the ranking">Every business, fastest first by reviews per month.</InfoTip>
      </h2>
      <div className="scroll-quiet overflow-x-auto">
        <table className="w-full min-w-max border-separate border-spacing-0 text-small">
          <thead>
            <tr>
              <th scope="col" className={`${th} w-10 pl-5 sm:pl-[22px]`}>
                #
              </th>
              <th scope="col" className={`${th} sticky left-0 z-10 bg-surface`}>
                Business
              </th>
              <th scope="col" className={th}>
                <HeadTip name="Per month">New reviews a month over the last 90 days. ~ means scaled from fewer days; the arrow compares with the 90 days before.</HeadTip>
              </th>
              <th scope="col" className={th}>
                <HeadTip name="6 months">Reviews in each of the last six 30-day windows.</HeadTip>
              </th>
              <th scope="col" className={th}>
                30 days
              </th>
              <th scope="col" className={th}>
                <HeadTip name="Response">Share of reviews from the last 180 days with an owner reply, and the median time to reply.</HeadTip>
              </th>
              <th scope="col" className={th}>
                <HeadTip name="Rating">Stars overall, and the average of the last 90 days.</HeadTip>
              </th>
              <th scope="col" className={th}>
                Reviews
              </th>
              <th scope="col" className={`${th} pr-5 sm:pr-[22px]`}>
                <HeadTip name="Gap vs you">How many more (red) or fewer (green) reviews than you it has in total.</HeadTip>
              </th>
            </tr>
          </thead>
          <tbody>
            {report.ranked.map((s, i) => {
              // The sticky cell needs an opaque fill: the soft accent is translucent in the dark theme.
              const fill = s.you ? { background: "linear-gradient(var(--accent-soft), var(--accent-soft)), var(--surface)" } : undefined;
              return (
                <tr key={s.key} className={s.you ? "bg-accent-soft" : ""}>
                  <td className={`${td} pl-5 font-mono text-caption font-semibold sm:pl-[22px]`}>{s.ok ? i + 1 : "–"}</td>
                  <th scope="row" style={fill} className={`${td} sticky left-0 z-10 max-w-[220px] bg-surface text-left font-medium max-sm:max-w-[150px]`}>
                    <span className="flex min-w-0 items-center gap-1.5">
                      {s.mapsUrl ? (
                        <a href={s.mapsUrl} target="_blank" rel="noreferrer noopener nofollow" className={`truncate rounded hover:underline ${s.you ? "font-semibold" : ""} ${focusRing}`} title={s.name}>
                          {s.name}
                        </a>
                      ) : (
                        <span className={`truncate ${s.you ? "font-semibold" : ""}`} title={s.name}>
                          {s.name}
                        </span>
                      )}
                      {s.you && <YouTag />}
                    </span>
                  </th>
                  {!s.ok ? (
                    <td colSpan={7} className={`${td} pr-5 text-caption font-medium text-bad`}>
                      No reviews came back
                    </td>
                  ) : (
                    <>
                      <td className={td}>
                        <span className="inline-flex items-baseline gap-1.5">
                          <span className="font-mono text-nav font-semibold">
                            {fmtPace(s.perMonth)}
                            {s.estimated && "~"}
                          </span>
                          <Trend value={s.trend} />
                        </span>
                      </td>
                      <td className={`${td} ${s.you ? "text-accent" : ""}`}>
                        <Sparkline values={s.monthly} width={72} height={22} label={`Reviews per month for ${s.name}: ${s.monthly.map((m) => m ?? "unknown").join(", ")}`} />
                      </td>
                      <td className={`${td} font-mono font-medium`}>{s.in30 ?? `${s.sample}+`}</td>
                      <td className={td}>
                        <span className="font-mono font-medium">{pct(s.replyRate)}</span>
                        {s.medianReplyHours !== null && <span className="ml-1.5 font-mono text-caption">{fmtHours(s.medianReplyHours)}</span>}
                      </td>
                      <td className={td}>
                        <span className="inline-flex items-center gap-1 font-mono font-medium">
                          <Star weight="fill" className="size-3.5 text-star" />
                          {s.rating?.toFixed(1) ?? "–"}
                          {s.recentRating !== null && <span className="text-caption font-normal">· {s.recentRating.toFixed(1)}</span>}
                        </span>
                      </td>
                      <td className={`${td} font-mono font-medium`}>{s.total?.toLocaleString("en-US") ?? "–"}</td>
                      <td className={`${td} pr-5 sm:pr-[22px]`}>
                        <Gap s={s} you={you} />
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const ageFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
function ago(t: number, now: number) {
  const d = Math.floor((now - t) / 86_400);
  if (d < 1) return "Today";
  if (d < 30) return `${d} d ago`;
  return ageFmt.format(new Date(t * 1000));
}

function Stars({ value }: { value: number | null }) {
  if (value === null) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-px" role="img" aria-label={`${value} stars`}>
      {Array.from({ length: 5 }, (_, i) => (
        <Star key={i} weight="fill" className={`size-3 ${i < value ? "text-star" : "text-track"}`} />
      ))}
    </span>
  );
}

function RecentReviews({ reviews, now }: { reviews: RecentReview[]; now: number }) {
  const [filter, setFilter] = useState<"all" | "open">("all");
  const [all, setAll] = useState(false);
  const open = reviews.filter((r) => r.r === undefined);
  const list = filter === "open" ? open : reviews;
  const shown = all ? list : list.slice(0, REVIEWS_SHOWN);
  return (
    <section aria-label="Newest reviews" className={`${card} p-5 sm:p-[22px]`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={cardTitle}>
          Newest reviews
          <InfoTip label="newest reviews">The business&apos;s newest reviews on Google. The ones without an owner reply are marked; replying to every review, good or bad, is one of the few signals the owner controls.</InfoTip>
        </h2>
        <SegmentedControl
          size="sm"
          label="Which reviews"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: `All ${reviews.length}` },
            { value: "open", label: `No reply ${open.length}` },
          ]}
        />
      </div>
      {!shown.length ? (
        <p className="py-8 text-center text-small font-medium">{filter === "open" ? "Every review here has a reply" : "No reviews yet"}</p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {shown.map((r, i) => (
            <li key={`${r.t}-${i}`} className="flex items-start gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <Stars value={r.s} />
                  <span className="truncate text-small font-semibold">{r.name}</span>
                  <span className="text-caption font-medium">{ago(r.t, now)}</span>
                  {r.url && (
                    <a href={r.url} target="_blank" rel="noreferrer noopener nofollow" aria-label="Open on Google" className={`grid size-6 place-items-center rounded-full hover:bg-hover ${focusRing}`}>
                      <ArrowSquareOut weight="bold" className="size-3.5 text-icon" />
                    </a>
                  )}
                </div>
                {r.text && <p className="mt-1 line-clamp-2 text-small leading-[1.5]">{r.text}</p>}
              </div>
              <div className="shrink-0">
                {r.r === undefined ? (
                  <span className="rounded-full bg-bad-soft px-2 py-0.5 text-micro font-semibold whitespace-nowrap text-bad">No reply</span>
                ) : (
                  <span className="rounded-full bg-good-soft px-2 py-0.5 text-micro font-semibold whitespace-nowrap text-good">Replied</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {list.length > REVIEWS_SHOWN && (
        <button type="button" onClick={() => setAll((v) => !v)} className={`mt-1 rounded-full px-2.5 py-1 text-caption font-medium underline decoration-border-strong underline-offset-2 hover:decoration-fg ${focusRing}`}>
          {all ? "Show fewer" : `Show all ${list.length}`}
        </button>
      )}
    </section>
  );
}

/**
 * The run itself: the takeaways, the business's pace, the head-to-head chart,
 * the ranking and the newest reviews. Used by the app's run page and by the
 * public share page, so it holds no actions.
 */
export function ReviewsReport({ run }: { run: ReviewRun }) {
  const report = useMemo(() => buildReport(run), [run]);
  const recent = run.contenders.find((c) => c.you)?.recent;
  const now = Math.floor(Date.parse(run.postedAt ?? run.createdAt) / 1000);
  const anyDone = run.contenders.some((c) => c.status === "done");
  if (!anyDone) return null;
  return (
    <div className="space-y-[18px]">
      <Insights insights={report.insights} />
      <div className="grid gap-[18px] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <PaceCard report={report} run={run} />
        <VelocityChart report={report} />
      </div>
      <Ranking report={report} />
      {recent && recent.length > 0 && <RecentReviews reviews={recent} now={now} />}
    </div>
  );
}
