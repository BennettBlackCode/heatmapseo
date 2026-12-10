/**
 * Demo provider. No network, no key: a small deterministic "town" of competitors
 * is generated from the business + keyword, and every grid point ranks them by
 * prominence minus distance, with a little smooth local noise. The same inputs
 * always give the same scan, and scans drift slowly with the date so history
 * and comparisons have something real to show.
 *
 * Runs on the server (through the same route as the real provider) and in the
 * browser (to seed the sample scans).
 */
import { distanceKm, offset } from "../grid";
import type { Business, Device, LatLng, Place, PointRanking, ScanSource } from "../types";

function hash(str: string) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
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

const TRADES: { match: RegExp; category: string; nouns: string[]; keywords: string[] }[] = [
  { match: /plumb|drain|water heater|leak|sewer/, category: "Plumber", nouns: ["Plumbing", "Plumbing Co", "Plumbing & Drain", "Plumbers", "Rooter"], keywords: ["plumber near me", "emergency plumber", "water heater repair", "drain cleaning", "leak detection"] },
  { match: /roof|gutter/, category: "Roofing contractor", nouns: ["Roofing", "Roofing Co", "Roof Repair", "Roofing & Exteriors"], keywords: ["roofer near me", "roof repair", "roof replacement", "storm damage roof repair"] },
  { match: /hvac|\bac\b|a\/c|air cond|heating|furnace|cooling/, category: "HVAC contractor", nouns: ["Heating & Air", "HVAC", "Air Conditioning", "Cooling & Heating", "Comfort Systems"], keywords: ["ac repair", "hvac near me", "furnace repair", "ac installation"] },
  { match: /dent|orthodont|teeth/, category: "Dentist", nouns: ["Dental", "Family Dentistry", "Dental Care", "Dental Studio", "Smiles"], keywords: ["dentist near me", "emergency dentist", "teeth whitening", "dental implants"] },
  { match: /law|attorney|injury|divorce|legal/, category: "Law firm", nouns: ["Law Firm", "Law Group", "Injury Lawyers", "& Associates", "Legal"], keywords: ["family lawyer", "divorce attorney", "personal injury lawyer", "child custody lawyer"] },
  { match: /electric/, category: "Electrician", nouns: ["Electric", "Electrical Services", "Electricians", "Electric Co"], keywords: ["electrician near me", "emergency electrician", "panel upgrade", "ev charger installation"] },
  { match: /lawn|landscap|tree|mow/, category: "Landscaper", nouns: ["Lawn Care", "Landscaping", "Lawn & Landscape", "Outdoor Services"], keywords: ["lawn care", "landscaping near me", "lawn mowing service", "sprinkler repair"] },
  { match: /pizza|restaurant|taco|coffee|cafe|burger|food/, category: "Restaurant", nouns: ["Pizzeria", "Kitchen", "Slice House", "Trattoria", "Pizza Co"], keywords: ["pizza near me", "best pizza", "pizza delivery", "italian restaurant"] },
  { match: /clean|maid|janitor/, category: "House cleaning service", nouns: ["Cleaning", "Maids", "Cleaning Co", "Home Cleaning"], keywords: ["house cleaning", "maid service", "deep cleaning service", "move out cleaning"] },
  { match: /pest|termite|exterminat|rodent/, category: "Pest control service", nouns: ["Pest Control", "Pest Defense", "Exterminators", "Termite & Pest"], keywords: ["pest control", "exterminator near me", "termite treatment", "rodent control"] },
  { match: /auto|mechanic|car repair|brake|oil change/, category: "Auto repair shop", nouns: ["Auto Repair", "Automotive", "Auto Care", "Garage"], keywords: ["auto repair", "mechanic near me", "brake repair", "oil change"] },
];

const PREFIXES = [
  "Radley", "Mercer", "Okafor", "Delgado", "Whitaker", "Nakamura", "Castillo", "Brennan", "Hollis", "Vance", "Abernathy",
  "Quintero", "Sato", "Lindqvist", "Marlowe", "Easton", "Navarro", "Pruitt", "Calloway", "Dunmore", "Blue Ridge", "Capital",
  "Lone Oak", "Summit", "Ironwood", "Riverbend", "Hilltop", "Northside", "Southtown", "Eastside", "Westlake", "Mission",
  "Heritage", "Patriot", "Precision", "Reliable", "Five Star", "All Hours", "Honest", "Neighborhood", "Metro", "Premier",
  "Rapid", "Keystone", "Cornerstone", "Evergreen", "Liberty", "Anchor", "Beacon", "Canyon",
];
const STREETS = ["Main St", "Oak St", "Maple Ave", "Cedar St", "Elm St", "Park Ave", "Lake Dr", "Mill Rd", "Church St", "Washington Ave", "2nd St", "5th St", "Highland Ave", "Sunset Blvd", "River Rd", "Industrial Pkwy", "Commerce St", "Market St"];

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

function tradeFor(keyword: string, business?: Business) {
  const text = `${keyword} ${business?.category ?? ""}`.toLowerCase();
  const hit = TRADES.find((t) => t.match.test(keyword.toLowerCase())) ?? TRADES.find((t) => t.match.test(text));
  if (hit) return hit;
  const core = titleCase(keyword.toLowerCase().replace(/\b(near me|best|top|cheap|in [a-z ]+$|\d+)\b/g, "").trim() || "Services");
  return { match: /./, category: core, nouns: [core, `${core} Co`, `${core} Pros`, `${core} Group`], keywords: [] as string[] };
}

/** Keyword ideas for a business category, used by the setup screen. */
export function suggestKeywords(business: Business): string[] {
  const text = `${business.category ?? ""} ${business.name}`.toLowerCase();
  return TRADES.find((t) => t.match.test(text))?.keywords ?? [];
}

type MockPlace = Place & LatLng & {
  prom: number;
  phase: number;
  kx: number;
  ky: number;
  amp: number;
  trend: number;
};

/** How far out competitors are scattered, and how fast proximity stops mattering. */
const WORLD_RADIUS_KM = 15;
const FALLOFF_KM = 8.5;
const COMPETITORS = 64;

export function mockWorld(business: Business, keyword: string): MockPlace[] {
  const seed = hash(`${business.id}|${keyword.trim().toLowerCase()}`);
  const r = rng(seed);
  const trade = tradeFor(keyword, business);
  const wave = () => ({ phase: r() * Math.PI * 2, kx: (r() - 0.5) * 1.1, ky: (r() - 0.5) * 1.1, amp: 0.03 + r() * 0.07 });

  const target: MockPlace = {
    key: business.id,
    name: business.name,
    address: business.address,
    rating: business.rating,
    reviews: business.reviews,
    category: business.category ?? trade.category,
    lat: business.lat,
    lng: business.lng,
    placeId: business.placeId,
    claimed: true,
    prom: 0.93 + r() * 0.1,
    trend: r() < 0.75 ? 0.0013 : -0.0011,
    ...wave(),
  };

  const used = new Set<string>([business.name]);
  const places: MockPlace[] = [target];
  while (places.length <= COMPETITORS) {
    const name = `${PREFIXES[Math.floor(r() * PREFIXES.length)]} ${trade.nouns[Math.floor(r() * trade.nouns.length)]}`;
    const dist = WORLD_RADIUS_KM * Math.pow(r(), 0.62);
    const angle = r() * Math.PI * 2;
    const prom = 0.22 + Math.pow(r(), 0.85) * 0.74;
    const fields = { rating: Math.min(5, +(3.5 + r() * 0.9 + prom * 0.7).toFixed(1)), reviews: Math.round(4 + Math.pow(prom, 2.4) * 900 * (0.35 + r())), streetNo: 100 + Math.floor(r() * 9800), street: STREETS[Math.floor(r() * STREETS.length)], claimed: r() < 0.86, w: wave() };
    if (used.has(name)) continue;
    used.add(name);
    places.push({
      key: `mock:${seed.toString(36)}:${places.length}`,
      name,
      address: `${fields.streetNo} ${fields.street}`,
      rating: fields.rating,
      reviews: fields.reviews,
      category: trade.category,
      claimed: fields.claimed,
      ...offset(business, Math.cos(angle) * dist, Math.sin(angle) * dist),
      prom,
      trend: 0,
      ...fields.w,
    });
  }
  return places;
}

const DAY = 86_400_000;
/** Reference day for the slow drift between scans. */
const EPOCH_DAY = Math.floor(Date.UTC(2026, 10, 30) / DAY);

/**
 * How the demo tells sources and devices apart, roughly as Google does: the Local
 * Pack leans on prominence (distance counts for less), mobile on proximity (more).
 */
const FALLOFF: Record<ScanSource, number> = { maps: 1, pack: 1.75 };
const DEVICE_FALLOFF: Record<Device, number> = { desktop: 1, mobile: 0.78 };

export function mockRank(args: { business: Business; keyword: string; points: (LatLng & { i: number })[]; depth: number; at?: string; source?: ScanSource; device?: Device }): PointRanking[] {
  const world = mockWorld(args.business, args.keyword);
  const source = args.source === "pack" ? "pack" : "maps";
  const falloff = FALLOFF_KM * FALLOFF[source] * DEVICE_FALLOFF[args.device === "mobile" ? "mobile" : "desktop"];
  // A different local wobble per source, so the two maps don't look like one map rescaled.
  const shift = source === "pack" ? 2.1 : 0;
  const day = Math.floor((args.at ? Date.parse(args.at) : Date.now()) / DAY);
  const open = mockOpenAt(args.business, args.at ? new Date(args.at) : new Date());
  // A closed business is shown less: Google demotes it at most points.
  const closedPenalty = open ? 0 : 0.09;
  const base = world.map((p, idx) => p.prom + 0.05 * Math.sin(day / 11 + p.phase) + p.trend * (day - EPOCH_DAY) - (idx === 0 ? closedPenalty : 0));
  const strip = ({ key, name, address, rating, reviews, category, lat, lng, placeId, claimed }: MockPlace, idx: number): Place => ({
    key, name, address, rating, reviews, category, lat, lng, placeId, claimed, ...(idx === 0 ? { open } : {}),
  });

  return args.points.map((pt) => {
    const scored = world.map((p, idx) => {
      const d = distanceKm(pt, p);
      const dx = (pt.lng - args.business.lng) * 90;
      const dy = (pt.lat - args.business.lat) * 110;
      return { idx, s: base[idx] - d / falloff + p.amp * Math.sin(p.kx * dx + p.ky * dy + p.phase + shift) };
    });
    scored.sort((a, b) => b.s - a.s);
    return { i: pt.i, places: scored.slice(0, args.depth).map(({ idx }) => strip(world[idx], idx)) };
  });
}

/** Rough "is it open": Mon–Sat 7:00–19:00 in a timezone guessed from longitude. */
export function mockOpenAt(business: LatLng, at: Date) {
  const local = new Date(at.getTime() + Math.round(business.lng / 15) * 3_600_000);
  const day = local.getUTCDay();
  const hour = local.getUTCHours();
  return day !== 0 && hour >= 7 && hour < 19;
}

export const SAMPLE_BUSINESSES: Business[] = [
  { id: "mock:austin-plumbing", name: "Austin Plumbing Co", address: "2110 S Lamar Blvd, Austin, TX 78704", lat: 30.2489, lng: -97.7705, rating: 4.8, reviews: 312, category: "Plumber" },
  { id: "mock:lone-star-roofing", name: "Lone Star Roofing", address: "8650 Spicewood Springs Rd, Austin, TX 78759", lat: 30.429, lng: -97.77, rating: 4.6, reviews: 187, category: "Roofing contractor" },
  { id: "mock:hill-country-hvac", name: "Hill Country HVAC", address: "3801 N Capital of Texas Hwy, Austin, TX 78746", lat: 30.337, lng: -97.804, rating: 4.9, reviews: 428, category: "HVAC contractor" },
  { id: "mock:mile-high-dental", name: "Mile High Dental Studio", address: "1600 Glenarm Pl, Denver, CO 80202", lat: 39.744, lng: -104.99, rating: 4.7, reviews: 203, category: "Dentist" },
  { id: "mock:bayside-family-law", name: "Bayside Family Law", address: "4350 La Jolla Village Dr, San Diego, CA 92122", lat: 32.872, lng: -117.213, rating: 4.5, reviews: 96, category: "Law firm" },
  { id: "mock:windy-city-electric", name: "Windy City Electric", address: "2400 N Lincoln Ave, Chicago, IL 60614", lat: 41.926, lng: -87.649, rating: 4.8, reviews: 254, category: "Electrician" },
  { id: "mock:peachtree-lawn", name: "Peachtree Lawn & Landscape", address: "3379 Peachtree Rd NE, Atlanta, GA 30326", lat: 33.848, lng: -84.364, rating: 4.6, reviews: 141, category: "Landscaper" },
  { id: "mock:emerald-pest", name: "Emerald Pest Defense", address: "400 Broad St, Seattle, WA 98109", lat: 47.6205, lng: -122.3493, rating: 4.7, reviews: 168, category: "Pest control service" },
  { id: "mock:brooklyn-slice", name: "Brooklyn Slice House", address: "214 Flatbush Ave, Brooklyn, NY 11217", lat: 40.688, lng: -73.98, rating: 4.4, reviews: 1280, category: "Restaurant" },
  { id: "mock:gulf-coast-auto", name: "Gulf Coast Auto Repair", address: "1702 N Dale Mabry Hwy, Tampa, FL 33607", lat: 27.9506, lng: -82.4572, rating: 4.6, reviews: 389, category: "Auto repair shop" },
];
