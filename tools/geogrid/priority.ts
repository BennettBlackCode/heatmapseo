/**
 * The "Top priority" action plan for one scan: what to do next, picked from the
 * scan's own numbers. No model, no network: the same scan always gives the same
 * plan, and every sentence quotes a number the user can find on the map.
 *
 * Each signal below proposes at most one action with a score. The highest score
 * is the top priority; the next two or three are the other actions. Two general
 * actions always qualify at a low score, so a plan never comes back empty.
 *
 * Signals:
 *   claim     the listing shows as unclaimed
 *   drop      worse than the previous scan of the same keyword, source and device
 *   category  the listings in the top 3 mostly share a primary category that isn't yours
 *   missing   not found at many points
 *   rival     one competitor is #1 at many of the points where you're outside the top 3
 *   reviews   the listings that outrank you have far more reviews (or a better rating)
 *   sector    one compass direction is much weaker than the others
 *   reach     rank falls off quickly with distance from the centre
 *   nearmiss  #4–#10 at many points: just outside the pack
 *   hold      already top 3 at most points: protect it
 */
import { ranksOf, scanMetrics } from "./grid";
import type { Place, Scan } from "./types";

export type Level = "high" | "medium" | "low";
export type ActionId = "claim" | "drop" | "category" | "missing" | "rival" | "reviews" | "sector" | "reach" | "nearmiss" | "hold" | "active" | "reviews-reply" | "citations";

export interface Action {
  id: ActionId;
  title: string;
  impact: Level;
  effort: Level;
  /** One line with the numbers behind it. */
  summary: string;
  why: string;
  outcome: string;
  start: string;
  /** How strongly the numbers point at this action, 0–100. Only used to order the plan. */
  score: number;
}

export interface ActionPlan {
  top: Action;
  /** Two or three more, best first. */
  others: Action[];
}

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"] as const;
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const f1 = (n: number) => n.toFixed(1);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const int = (n: number) => Math.round(n).toLocaleString("en-US");
const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const level = (v: number, high: number, medium: number): Level => (v >= high ? "high" : v >= medium ? "medium" : "low");

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const stars = (p: Place) => (p.rating != null ? `${p.rating.toFixed(1)}★${p.reviews != null ? ` from ${int(p.reviews)} reviews` : ""}` : p.reviews != null ? `${int(p.reviews)} reviews` : "");

/** Where each answered point sits: compass sector (null at the centre) and ring (lattice steps out). */
function geometry(scan: Scan, i: number) {
  const { size } = scan.grid;
  const half = (size - 1) / 2;
  const dx = (i % size) - half;
  const dy = half - Math.floor(i / size);
  const ring = Math.max(Math.abs(dx), Math.abs(dy));
  const sector = ring === 0 ? null : (((Math.round((Math.atan2(dx, dy) * 180) / Math.PI / 45) % 8) + 8) % 8);
  return { ring, sector };
}

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

/**
 * The plan for `scan`, measured against `prev` (the scan before it of the same
 * keyword, source and device, when there is one; a lite list entry is enough).
 * Null when no point has answered yet.
 */
export function actionPlan(scan: Scan, prev?: Scan | null): ActionPlan | null {
  const t = scan.targetIdx;
  const m = scanMetrics(scan);
  if (!m.n || m.avgRank === null) return null;
  const you = scan.places[t];
  const nf = scan.depth + 1;
  const val = (r: number | null | undefined) => r ?? nf;
  const mine = ranksOf(scan, t);
  const answered = scan.points.filter((p) => !p.error);
  const unit = scan.grid.unit;
  const kw = scan.keyword;
  const out: Action[] = [];

  /* ── claim ── */
  if (you.claimed === false) {
    out.push({
      id: "claim",
      title: "Claim your Business Profile",
      impact: "high",
      effort: "low",
      summary: "Google shows this listing as unclaimed.",
      why: "An unclaimed profile can't be edited or answer reviews, and anyone can suggest changes to it. Every other action here depends on controlling it.",
      outcome: "Full control of categories, services, hours, photos and posts.",
      start: "Find the business on Google, choose “Own this business?” and verify it by phone, email or video.",
      score: 96,
    });
  }

  /* ── drop since the previous scan ── */
  const pm = prev ? scanMetrics(prev) : null;
  if (prev && pm && pm.n && pm.avgRank !== null) {
    const worse = m.avgRank - pm.avgRank;
    const lostTop3 = pm.solv - m.solv;
    if (worse >= 1.5 || lostTop3 >= 0.1) {
      const when = dateFmt.format(new Date(prev.createdAt));
      // With the full previous scan: who took over the top 3 since.
      let entrant: string | null = null;
      if (!prev.lite) {
        const before = new Set<string>();
        for (const p of prev.points) if (!p.error) p.ranked.slice(0, 3).forEach((idx) => before.add(prev.places[idx].key));
        const now = new Map<number, number>();
        for (const p of answered) p.ranked.slice(0, 3).forEach((idx) => idx !== t && !before.has(scan.places[idx].key) && now.set(idx, (now.get(idx) ?? 0) + 1));
        const best = [...now].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
        if (best && best[1] >= 2) entrant = `${scan.places[best[0]].name}, new in the top 3 at ${best[1]} points`;
      }
      out.push({
        id: "drop",
        title: `Find what changed since ${when}`,
        impact: "high",
        effort: "low",
        summary: `Average rank went from ${f1(pm.avgRank)} to ${f1(m.avgRank)}; top 3 from ${pct(pm.solv)} to ${pct(m.solv)} of points.`,
        why: "A drop this size between two scans usually has one cause: a profile edit, a new or merged competitor, a suspension, or a change to the website.",
        outcome: "Knowing the cause tells you whether to undo something or answer a competitor, before the drop settles in.",
        start: entrant ? `Start with ${entrant}. Then check the profile's edit history and that the website still names the service.` : "Check the profile's edit history, compare the competitor list with the last scan, and confirm the website still loads and names the service.",
        score: clamp(68 + Math.max(worse, lostTop3 * 20) * 5, 0, 94),
      });
    }
  }

  /* ── who wins: per-competitor ranks, top-3 categories, #1 where you're weak ── */
  const rankOf = new Map<number, Map<number, number | null>>();
  const ranks = (idx: number) => {
    let r = rankOf.get(idx);
    if (!r) rankOf.set(idx, (r = ranksOf(scan, idx)));
    return r;
  };
  const cats = new Map<string, { label: string; n: number }>();
  let catSpots = 0;
  const firsts = new Map<number, number>();
  let weakPoints = 0;
  for (const p of answered) {
    p.ranked.slice(0, 3).forEach((idx) => {
      if (idx === t) return;
      const c = scan.places[idx].category;
      if (!c) return;
      catSpots++;
      const k = norm(c);
      cats.set(k, { label: c, n: (cats.get(k)?.n ?? 0) + 1 });
    });
    const r = mine.get(p.i);
    if (r === null || (r !== undefined && r > 3)) {
      weakPoints++;
      const lead = p.ranked[0];
      if (lead !== undefined && lead !== t) firsts.set(lead, (firsts.get(lead) ?? 0) + 1);
    }
  }

  /* ── category ── */
  const topCat = [...cats.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))[0];
  if (topCat && you.category && catSpots >= 3 && norm(topCat.label) !== norm(you.category) && topCat.n / catSpots >= 0.5) {
    const share = topCat.n / catSpots;
    out.push({
      id: "category",
      title: "Match the category that wins",
      impact: "high",
      effort: "low",
      summary: `${pct(share)} of the top-3 spots held by others go to “${topCat.label}” listings. Yours is “${you.category}”.`,
      why: `Primary category is one of the strongest local ranking signals, and the listings winning “${kw}” agree on one.`,
      outcome: `Lining up with it puts you among the listings Google considers for “${kw}” at more points.`,
      start: `If “${topCat.label}” describes what you do, make it your primary category, or add it as a secondary one, then scan again in two weeks.`,
      score: clamp(62 + share * 25),
    });
  }

  /* ── not found ── */
  const missing = m.n - m.found;
  if (missing / m.n >= 0.35) {
    const share = missing / m.n;
    const half = Math.ceil(missing / 2);
    const better = (m.rankSum - half * nf + half * Math.min(10, scan.depth)) / m.n;
    out.push({
      id: "missing",
      title: "Get found across the grid",
      impact: level(share, 0.5, 0),
      effort: "medium",
      summary: `Not in the top ${scan.depth} at ${missing} of ${m.n} points.`,
      why: `A point where you don't appear can't send a single call. Gaps this wide usually mean Google doesn't connect the profile with “${kw}”, more than distance.`,
      outcome: `Reaching even #10 at half of those points would take your average rank from ${f1(m.avgRank)} to ${f1(better)}.`,
      start: `Make sure “${kw}” is covered by your categories and named in your services and description, and that the service area covers this grid.`,
      score: clamp(48 + share * 45, 0, 92),
    });
  }

  /* ── one rival owns your weak points ── */
  const lead = [...firsts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  if (lead && weakPoints >= 2 && lead[1] >= Math.max(2, weakPoints * 0.25)) {
    const [idx, k] = lead;
    const rival = scan.places[idx];
    const share = k / weakPoints;
    const top3After = (m.top3 + Math.floor(k / 2)) / m.n;
    const theirs = stars(rival);
    const ours = stars(you);
    out.push({
      id: "rival",
      title: `Take ground from ${rival.name}`,
      impact: level(share, 0.5, 0),
      effort: "medium",
      summary: `${rival.name} is #1 at ${k} of the ${weakPoints} points where you're outside the top 3.`,
      why: `Those points are where the calls go to them instead of you.${theirs ? ` They have ${theirs}${ours ? `; you have ${ours}` : ""}.` : ""}`,
      outcome: `Winning a top-3 spot at half of those points would lift your top-3 share from ${pct(m.solv)} to ${pct(top3After)}.`,
      start: "Open their profile beside yours and close the gaps: categories, listed services, photos, how often they post, and review count.",
      score: clamp(42 + share * 38),
    });
  }

  /* ── reviews against the listings that outrank you ── */
  const outrank: Place[] = [];
  const seen = new Set<number>();
  for (const p of answered) for (const idx of p.ranked.slice(0, 10)) seen.add(idx);
  for (const idx of seen) {
    if (idx === t) continue;
    const theirs = ranks(idx);
    let ahead = 0;
    for (const [i, r] of mine) if (val(theirs.get(i)) < val(r)) ahead++;
    if (ahead / m.n > 0.5) outrank.push(scan.places[idx]);
  }
  const withReviews = outrank.filter((p) => p.reviews != null);
  if (you.reviews != null && withReviews.length >= 2) {
    const med = median(withReviews.map((p) => p.reviews!));
    const rated = outrank.filter((p) => p.rating != null);
    const medRating = rated.length >= 2 ? median(rated.map((p) => p.rating!)) : null;
    const ratio = med > 0 ? you.reviews / med : 1;
    const ratingGap = medRating !== null && you.rating != null ? medRating - you.rating : 0;
    if (ratio < 0.7 || ratingGap >= 0.3) {
      const perMonth = Math.max(1, Math.ceil((med - you.reviews) / 6));
      out.push({
        id: "reviews",
        title: ratio < 0.7 ? "Close the review gap" : "Lift your rating",
        impact: ratio < 0.4 || ratingGap >= 0.5 ? "high" : "medium",
        effort: "medium",
        summary: `The ${withReviews.length} listings that outrank you at most points have a median of ${int(med)} reviews${medRating !== null ? ` and a ${medRating.toFixed(1)}★ rating` : ""}. You have ${int(you.reviews)}${you.rating != null ? ` at ${you.rating.toFixed(1)}★` : ""}.`,
        why: "Review count and rating are the prominence signals you control most directly, and they decide between listings at a similar distance.",
        outcome: ratio < 0.7 ? `Reaching about ${int(med)} reviews removes the clearest difference between you and the listings above you.` : "A rating level with theirs stops it counting against you where you're close.",
        start: ratio < 0.7 ? `Ask every recent customer for a review. About ${perMonth} new reviews a month closes the gap in six months.` : "Reply to every review, fix what the low ones mention, and ask happy customers right after the job.",
        score: clamp(40 + (1 - Math.min(1, ratio)) * 40 + Math.max(0, ratingGap) * 20, 0, 88),
      });
    }
  }

  /* ── weakest direction, and fall-off with distance ── */
  const sectors = Array.from({ length: 8 }, () => ({ sum: 0, n: 0, top3: 0 }));
  const rings = new Map<number, { sum: number; n: number; top3: number }>();
  let outerSum = 0;
  let outerN = 0;
  for (const [i, r] of mine) {
    const { ring, sector } = geometry(scan, i);
    const v = val(r);
    const top = r !== null && r <= 3 ? 1 : 0;
    if (sector !== null) {
      sectors[sector].sum += v;
      sectors[sector].n++;
      sectors[sector].top3 += top;
      outerSum += v;
      outerN++;
    }
    const g = rings.get(ring) ?? { sum: 0, n: 0, top3: 0 };
    g.sum += v;
    g.n++;
    g.top3 += top;
    rings.set(ring, g);
  }
  const minN = scan.grid.size <= 3 ? 1 : 2;
  const ranked = sectors.map((s, k) => ({ k, avg: s.n ? s.sum / s.n : 0, ...s })).filter((s) => s.n >= minN);
  if (ranked.length >= 3 && outerN) {
    const overall = outerSum / outerN;
    const weak = [...ranked].sort((a, b) => b.avg - a.avg || a.k - b.k)[0];
    const best = [...ranked].sort((a, b) => a.avg - b.avg || a.k - b.k)[0];
    if (weak.avg - best.avg >= 2.5 && weak.avg - overall >= 1.5 && weak.top3 / weak.n < m.solv) {
      const better = (m.rankSum - weak.sum + weak.n * overall) / m.n;
      const gain = m.avgRank - better;
      // Who is #1 on that side.
      const there = new Map<number, number>();
      for (const p of answered) {
        if (geometry(scan, p.i).sector !== weak.k) continue;
        const l = p.ranked[0];
        if (l !== undefined && l !== t) there.set(l, (there.get(l) ?? 0) + 1);
      }
      const owner = [...there].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
      const side = COMPASS[weak.k];
      const strong = COMPASS[best.k];
      out.push({
        id: "sector",
        title: `Win the ${side} side`,
        impact: level(gain, 1.5, 0.5),
        effort: "medium",
        summary: `You average ${f1(weak.avg)} to the ${side}, against ${f1(best.avg)} to the ${strong}.`,
        why: `Google is placing your listing toward the ${strong}. Searchers to the ${side} see ${owner ? `${scan.places[owner[0]].name} first at ${owner[1]} of ${weak.n} points` : "other businesses first"}.`,
        outcome: `Bringing the ${side} up to your average elsewhere would take your overall average rank from ${f1(m.avgRank)} to ${f1(better)}.`,
        start: `Name the neighborhoods and towns to the ${side} in your service area, services and posts, and look for local links and citations from that side of town.`,
        score: clamp(36 + (weak.avg - overall) * 4, 0, 82),
      });
    }
  }

  const ringList = [...rings].sort((a, b) => a[0] - b[0]);
  const maxRing = ringList[ringList.length - 1]?.[0] ?? 0;
  if (maxRing >= 2) {
    const inner = ringList.filter(([r]) => r <= maxRing / 3);
    const outer = ringList.filter(([r]) => r >= (maxRing * 2) / 3);
    const avg = (xs: typeof ringList) => xs.reduce((s, [, g]) => s + g.sum, 0) / Math.max(1, xs.reduce((s, [, g]) => s + g.n, 0));
    const inAvg = avg(inner);
    const outAvg = avg(outer);
    if (outAvg - inAvg >= 6 && inAvg <= 6) {
      // The farthest ring you still hold in the top 3 at half its points, counting out from the centre.
      let held = -1;
      for (const [r, g] of ringList) {
        if (g.top3 / g.n >= 0.5 && r === held + 1) held = r;
        else break;
      }
      const dist = (r: number) => +(r * scan.grid.spacing).toFixed(2);
      const next = rings.get(held + 1);
      out.push({
        id: "reach",
        title: held >= 1 ? `Push past ${dist(held)} ${unit}` : "Reach beyond the centre",
        impact: level(outAvg, 15, 0),
        effort: "high",
        summary: `Average ${f1(inAvg)} near the business, ${f1(outAvg)} at the edge of the grid, ${dist(maxRing)} ${unit} out.`,
        why: "Distance is the one factor you can't change, so reach past it comes from prominence: links, citations, reviews and a website Google trusts for the outer towns.",
        outcome: next ? `Holding the next ring, ${dist(held + 1)} ${unit} out, in the top 3 would add ${next.n - next.top3} points of top-3 coverage.` : "Top-3 coverage that reaches the edge of your service area.",
        start: "Build citations and local links that mention the outer towns, and give the biggest of them a page on your site.",
        score: clamp(32 + (outAvg - inAvg) * 2.5, 0, 78),
      });
    }
  }

  /* ── just outside the pack ── */
  const near = [...mine.values()].filter((r) => r !== null && r >= 4 && r <= 10).length;
  if (near / m.n >= 0.2 && near >= 2) {
    const share = near / m.n;
    out.push({
      id: "nearmiss",
      title: "Turn near misses into top-3 spots",
      impact: level(share, 0.4, 0.2),
      effort: "medium",
      summary: `You're #4 to #10 at ${near} of ${m.n} points, just outside the three listings most searchers see.`,
      why: "Moving a few places at points where you already show up is cheaper than appearing where you don't, and the top 3 is where most of the calls are.",
      outcome: `Top 3 at half of them would take your top-3 share from ${pct(m.solv)} to ${pct((m.top3 + Math.floor(near / 2)) / m.n)}.`,
      start: "Ask for reviews that mention the service and the town, post weekly about the work, and add the service to your profile if it isn't listed.",
      score: clamp(26 + share * 50, 0, 70),
    });
  }

  /* ── already winning ── */
  if (m.solv >= 0.7) {
    out.push({
      id: "hold",
      title: "Hold your place at the top",
      impact: "high",
      effort: "low",
      summary: `Top 3 at ${pct(m.solv)} of points, average rank ${f1(m.avgRank)}.`,
      why: "Rankings move on their own as competitors add reviews, photos and posts, so a top spot is held rather than won once.",
      outcome: "The coverage you have now, still yours next quarter.",
      start: "Keep posting weekly, answer every review, and scan this keyword on a schedule to catch slippage early.",
      score: 30,
    });
  }

  /* ── always available ── */
  out.push(
    {
      id: "active",
      title: "Keep the profile active",
      impact: "medium",
      effort: "low",
      summary: `Average rank ${f1(m.avgRank)}, top 3 at ${pct(m.solv)} of points.`,
      why: "Fresh photos, posts and updated services tell Google the business is active and what it does.",
      outcome: "Steadier rankings between scans, and more to click on when you do show.",
      start: `Post once a week about “${kw}” work, add recent job photos, and check every service you offer is listed.`,
      score: 14,
    },
    {
      id: "reviews-reply",
      title: "Answer every review",
      impact: "low",
      effort: "low",
      summary: you.reviews != null ? `${int(you.reviews)} reviews${you.rating != null ? ` at ${you.rating.toFixed(1)}★` : ""}.` : "Replies show on the profile next to every review.",
      why: "Replies show searchers and Google that someone is behind the listing, and replying makes asking for the next review easier.",
      outcome: "A profile that converts more of the searches it already shows up in.",
      start: "Reply to new reviews within a day, and work back through any unanswered ones.",
      score: 8,
    },
    {
      id: "citations",
      title: "Make your listings agree",
      impact: "low",
      effort: "medium",
      summary: "Name, address and phone should read the same on every directory.",
      why: "Matching listings across directories back up what the profile says about where the business is and what it does.",
      outcome: "Fewer conflicting signals about the business, which helps most toward the edge of the grid.",
      start: "Check the main directories (Apple Maps, Bing, Yelp, Facebook) against your profile and fix any that differ.",
      score: 6,
    },
  );

  // Highest score first; ties keep the order above, so the plan is stable.
  const order = out.map((a, n) => ({ a, n })).sort((x, y) => y.a.score - x.a.score || x.n - y.n).map((x) => x.a);
  const [top, ...rest] = order;
  // The general actions only fill in when the numbers point at fewer than two things.
  const specific = rest.filter((a) => a.id !== "active" && a.id !== "reviews-reply" && a.id !== "citations");
  const others = (specific.length >= 2 ? specific : rest).slice(0, 3);
  return { top, others };
}

/** The plan as plain text, for agents (MCP get_scan) and exports. */
export function planText(plan: ActionPlan): string {
  const tag = (a: Action) => `${a.impact} impact, ${a.effort} effort`;
  return [
    `Top priority: ${plan.top.title} (${tag(plan.top)})`,
    `  ${plan.top.summary}`,
    `  Why now: ${plan.top.why}`,
    `  Expected outcome: ${plan.top.outcome}`,
    `  Start with: ${plan.top.start}`,
    ...(plan.others.length ? ["Other actions:", ...plan.others.map((a, n) => `${n + 2}. ${a.title} (${tag(a)}): ${a.summary} ${a.start}`)] : []),
  ].join("\n");
}
