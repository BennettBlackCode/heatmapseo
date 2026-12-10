/**
 * Demo reviews: believable, repeatable, free. The same listing always gets the
 * same pace, rating and reply habits, so demo runs compare like real ones.
 */
import { RECENT_KEPT, type RecentReview, type ReviewPoint } from "../types";
import type { ReviewData, ReviewsProvider } from "./provider";

function hash(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
function rng(seed: number) {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = ["Maria G.", "James T.", "Priya S.", "Daniel R.", "Ashley K.", "Chris M.", "Sam W.", "Elena V.", "Marcus B.", "Jordan L.", "Kim N.", "Taylor P."];
const GOOD = ["Showed up on time and fixed it the same day. Fair price and very clear about what needed doing.", "Friendly, fast and tidy. Would call again.", "Great communication from booking to the end of the job.", "Explained everything and didn't upsell. Highly recommend.", "Second time using them and just as good as the first."];
const MEH = ["Job got done but it took two visits.", "Good work, a little pricey.", "Hard to reach on the phone, but the tech was great once he arrived."];
const BAD = ["Waited all afternoon and nobody called.", "The fix didn't last a week."];

/** The reviews one demo listing has, newest first, as of `now` (epoch seconds). */
export function mockReviews(name: string, depth: number, now: number, you: boolean, known?: number): ReviewData {
  const r = rng(hash(name.toLowerCase()));
  const perMonth = you ? 4 + r() * 8 : 2 + r() * 26;
  // A pace that is slowly speeding up or slowing down.
  const drift = 0.6 + r() * 0.8;
  const replyRate = r() < 0.25 ? 0.05 : 0.3 + r() * 0.7;
  const total = Math.max(depth > 0 ? 12 : 0, Math.round(known ?? 40 + r() * 900));
  const quiet = r() < 0.2 ? 10 + Math.floor(r() * 30) : 0;
  const points: ReviewPoint[] = [];
  const texts: RecentReview[] = [];
  let t = now - quiet * 86_400 - r() * 86_400 * 2;
  while (points.length < Math.min(depth, total)) {
    const ageMonths = (now - t) / (86_400 * 30);
    const pace = perMonth * (1 + (drift - 1) * Math.min(1, ageMonths / 6));
    t -= (-Math.log(1 - r()) / Math.max(0.2, pace)) * 30 * 86_400;
    const roll = r();
    const s = roll < 0.78 ? 5 : roll < 0.9 ? 4 : roll < 0.95 ? 3 : roll < 0.98 ? 2 : 1;
    const p: ReviewPoint = { t: Math.floor(t), s };
    if (r() < replyRate) p.r = Math.floor(t + (1 + r() * 70) * 3600);
    points.push(p);
    if (you && texts.length < RECENT_KEPT) {
      const pool = s >= 5 ? GOOD : s >= 3 ? MEH : BAD;
      texts.push({ ...p, name: NAMES[Math.floor(r() * NAMES.length)], text: pool[Math.floor(r() * pool.length)] });
    }
  }
  const rating = Math.round((4.2 + r() * 0.75) * 10) / 10;
  return { name, rating, total, reviews: points, recent: you ? texts : undefined };
}

export const mockReviewsProvider: ReviewsProvider = {
  id: "mock",
  async post(refs) {
    return refs.map((ref, i) => ({ i, taskId: `mock-${i}-${hash(ref.name).toString(36)}`, cost: 0 }));
  },
  async collect(c, depth) {
    return { data: mockReviews(c.ref.name, depth, Math.floor(Date.now() / 1000), c.you, c.ref.reviews) };
  },
};
