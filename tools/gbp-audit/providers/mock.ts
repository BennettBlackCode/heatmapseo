/**
 * Demo provider. No network, no key: every profile is generated from the
 * listing's name, so the same business always gets the same profile, and it
 * drifts slowly with the date so re-running shows changes. Runs on the server
 * (through the same route as the real provider) and in the browser (to seed
 * the sample audits).
 */
import { mockWorld } from "@/tools/geogrid/providers/mock";
import type { Business } from "@/tools/geogrid/types";
import type { BusinessRef, Profile } from "../types";
import type { AuditProvider } from "./provider";

function hash(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86_400_000;
const EPOCH = Date.UTC(2026, 10, 30);

const SECONDARY: { match: RegExp; primary: string; list: string[] }[] = [
  { match: /plumb|drain|rooter/i, primary: "Plumber", list: ["Drainage service", "Water heater installation service", "Septic system service", "Gas installation service", "Bathroom remodeler", "Water softening equipment supplier"] },
  { match: /roof/i, primary: "Roofing contractor", list: ["Gutter service", "Siding contractor", "Skylight contractor", "Construction company", "Insulation contractor"] },
  { match: /hvac|heating|air|cooling|comfort/i, primary: "HVAC contractor", list: ["Air conditioning contractor", "Heating contractor", "Furnace repair service", "Air duct cleaning service", "Heat pump supplier"] },
  { match: /dent|smile/i, primary: "Dentist", list: ["Cosmetic dentist", "Emergency dental service", "Dental implants provider", "Teeth whitening service", "Pediatric dentist"] },
  { match: /law|legal|attorney/i, primary: "Law firm", list: ["Family law attorney", "Divorce lawyer", "Legal services", "Mediation service"] },
  { match: /electric/i, primary: "Electrician", list: ["Lighting contractor", "Electrical installation service", "Generator shop", "Solar energy contractor"] },
];
const GENERIC = ["Contractor", "Repair service", "Maintenance service", "Installation service", "Emergency service", "Consultant"];
const ATTRIBUTES = ["Online estimates", "Onsite services", "Emergency services", "Identifies as women-owned", "Identifies as veteran-owned", "Language assistance", "Wheelchair accessible entrance", "Free estimates", "Appointment required", "Credit cards", "Small business", "LGBTQ+ friendly"];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 28);
/** `n` items in a shuffled order (Fisher–Yates, so every engine agrees). */
function pick<T>(list: T[], n: number, r: () => number) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, Math.max(0, Math.min(a.length, n)));
}

/**
 * `strength` 0–1 sets how complete the profile is. Competitors come out
 * stronger than the audited business on purpose: a demo with nothing to fix
 * shows nothing.
 */
export function mockProfile(ref: BusinessRef, opts: { at: string; category?: string | null; subject?: boolean }): Profile {
  const r = rng(hash(ref.name));
  const at = Date.parse(opts.at);
  const months = (at - EPOCH) / (30 * DAY);
  const strength = opts.subject ? 0.34 + r() * 0.14 : 0.5 + r() * 0.5;
  const trade = SECONDARY.find((t) => t.match.test(`${opts.category ?? ""} ${ref.name}`));
  const category = opts.category ?? trade?.primary ?? "Local business";
  const perMonth = Math.max(1, Math.round((opts.subject ? 3 : 4) + strength * strength * 34 * (0.6 + r())));
  const baseReviews = ref.reviews ?? Math.round(20 + strength * strength * 900 * (0.5 + r()));
  const descLen = strength < 0.3 ? 0 : Math.round(90 + strength * 560 * (0.7 + r() * 0.5));
  const sentence = `${ref.name} is a locally owned ${category.toLowerCase()} serving homes and businesses across the area. Licensed and insured, with upfront pricing and same-day appointments. `;
  const postGap = opts.subject ? 96 : Math.round(2 + (1 - strength) * 70 * r());
  const hasPosts = opts.subject || r() < 0.82;
  const qaTotal = Math.round(r() * 12 * strength + (opts.subject ? 5 : 1));
  // The audited business tidies up between audits, so history has something to show.
  const improved = opts.subject && months > -0.4;

  return {
    key: ref.placeId ?? (ref.cid ? `cid:${ref.cid}` : `mock:${slug(ref.name)}`),
    name: ref.name,
    placeId: ref.placeId,
    cid: ref.cid,
    address: ref.address ?? null,
    lat: ref.lat,
    lng: ref.lng,
    category,
    categories: pick(trade?.list ?? GENERIC, Math.round(strength * 6) - (opts.subject ? 1 : 0) + (improved ? 1 : 0), r),
    rating: ref.rating ?? +Math.min(5, 3.9 + strength * 1.05).toFixed(1),
    reviews: Math.max(0, Math.round(baseReviews + perMonth * months)),
    photos: Math.round(6 + strength * strength * 260 * (0.5 + r()) + months * 3),
    description: descLen ? sentence.repeat(6).slice(0, Math.min(750, descLen)).trim() : null,
    hours: r() < 0.94 ? { days: r() < 0.3 ? 7 : r() < 0.6 ? 6 : 5, allDay: r() < 0.18 } : null,
    website: opts.subject || r() < 0.92 ? `${slug(ref.name)}.com` : null,
    phone: opts.subject || r() < 0.96 ? "+1 512-555-01" + String(10 + Math.floor(r() * 89)) : null,
    booking: opts.subject ? !!improved : r() < 0.55,
    claimed: opts.subject ? true : r() < 0.92,
    attributes: pick(ATTRIBUTES, Math.round(strength * 9), r),
    services: Math.round(strength * 26),
    recent: { perMonth, replyRate: opts.subject ? 0.35 : +Math.min(1, 0.35 + strength * 0.7 * (0.6 + r() * 0.6)).toFixed(2), sample: 20 },
    posts: hasPosts ? { last: new Date(at - postGap * DAY).toISOString(), in30: postGap > 30 ? 0 : Math.max(1, Math.round((30 - postGap) / 8)) } : { last: null, in30: 0 },
    qa: { total: qaTotal, answered: Math.round(qaTotal * (opts.subject ? 0.4 : 0.5 + r() * 0.5)) },
  };
}

/** The strongest listings in the business's demo "town". */
export function mockNearby(business: Pick<Business, "id" | "name" | "address" | "lat" | "lng" | "category">, limit: number): BusinessRef[] {
  const world = mockWorld({ ...business } as Business, business.category ?? business.name);
  return world
    .slice(1)
    .sort((a, b) => b.prom - a.prom)
    .slice(0, limit)
    .map((p) => ({ name: p.name, lat: p.lat, lng: p.lng, address: p.address, rating: p.rating, reviews: p.reviews }));
}

export function createMockAuditProvider(business: Business): AuditProvider {
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const category = business.category ?? null;
  const isSubject = (ref: BusinessRef) => ref.name === business.name;
  const of = (ref: BusinessRef, at: string) => mockProfile(ref, { at, category, subject: isSubject(ref) });
  return {
    id: "mock",
    async profile(ref, at) {
      // A short pause so the demo feels like a real lookup.
      await pause(500);
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { recent, posts, qa, ...core } = of(ref, at);
      return core;
    },
    async nearby(subject, limit) {
      await pause(300);
      return mockNearby({ id: business.id, name: subject.name, address: business.address, lat: business.lat, lng: business.lng, category: subject.category ?? undefined }, limit);
    },
    recent: async (refs, at) => refs.map((ref) => of(ref, at).recent),
    posts: async (refs, at) => refs.map((ref) => of(ref, at).posts),
    qa: async (refs, at) => refs.map((ref) => of(ref, at).qa),
    costLines: () => [],
  };
}
