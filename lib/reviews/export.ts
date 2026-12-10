import { buildReport, fmtHours } from "@/tools/reviews/velocity";
import type { ReviewRun } from "@/tools/reviews/types";

export const runSlug = (run: ReviewRun) => `${run.business.name}-reviews-${run.createdAt.slice(0, 10)}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const num = (v: number | null, digits = 1) => (v === null ? "" : +v.toFixed(digits));

/** One row per business, fastest first, then the monthly counts; then the business's newest reviews. */
export function runCsv(run: ReviewRun) {
  const r = buildReport(run);
  const head = ["business", "you", "reviews_per_month", "estimated", "trend_pct", "last_30_days", "last_90_days", "total_reviews", "rating", "recent_rating", "reply_rate_pct", "median_reply", "days_since_last", ...r.months.map((m) => `month_${m.toLowerCase()}`)];
  const rows = r.ranked.map((s) => [s.name, s.you ? "yes" : "", num(s.perMonth), s.estimated ? "yes" : "", s.trend === null ? "" : Math.round(s.trend * 100), s.in30 ?? "", s.in90 ?? "", s.total ?? "", s.rating ?? "", num(s.recentRating, 2), s.replyRate === null ? "" : Math.round(s.replyRate * 100), fmtHours(s.medianReplyHours), s.daysSinceLast ?? "", ...s.monthly.map((m) => m ?? "")]);
  const meta = `# Reviews · ${run.business.name} · ${run.createdAt}${run.provider === "mock" ? " · DEMO DATA" : ""}`;
  const out = [meta, ...[head, ...rows].map((row) => row.map(cell).join(","))];
  const recent = run.contenders.find((c) => c.you)?.recent ?? [];
  if (recent.length) {
    out.push("", ["date", "stars", "reviewer", "replied", "text"].join(","));
    for (const v of recent) out.push([new Date(v.t * 1000).toISOString().slice(0, 10), v.s ?? "", v.name, v.r !== undefined ? "yes" : "no", v.text].map(cell).join(","));
  }
  return out.join("\n");
}
