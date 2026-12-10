import type { Business } from "@/tools/geogrid/types";

/** "Austin, TX" from "2110 S Lamar Blvd, Austin, TX 78704, USA". Empty when the address doesn't look like one. */
export function areaOf(address: string) {
  const parts = address.split(",").map((p) => p.trim()).filter(Boolean);
  if (/^(usa|us|united states|canada|uk|united kingdom|australia)$/i.test(parts[parts.length - 1] ?? "")) parts.pop();
  if (parts.length < 3) return "";
  const region = parts[parts.length - 1].replace(/\s*\d[\d\s-]*$/, "").replace(/\s+[A-Z]\d[A-Z].*$/, "").trim();
  const city = parts[parts.length - 2];
  if (!city || /\d/.test(city)) return "";
  return region && region.length <= 24 ? `${city}, ${region}` : city;
}

/** ISO country for the engines that localise their web search. Defaults to the US. */
export function countryOf(address: string): "US" | "CA" | "GB" | "AU" {
  const last = address.split(",").pop()?.trim().toLowerCase() ?? "";
  if (last === "canada") return "CA";
  if (last === "uk" || last === "united kingdom") return "GB";
  if (last === "australia") return "AU";
  return "US";
}

interface Trade {
  match: RegExp;
  /** What a customer calls them: "plumber". */
  noun: string;
  /** Problems people ask an AI about. */
  jobs: string[];
}

const TRADES: Trade[] = [
  { match: /plumb|drain|sewer|rooter/, noun: "plumber", jobs: ["a burst pipe", "water heater replacement"] },
  { match: /hvac|air condition|heating|cooling|furnace/, noun: "HVAC company", jobs: ["an AC that stopped cooling", "a new AC installation"] },
  { match: /roof/, noun: "roofer", jobs: ["a roof leak", "a roof replacement"] },
  { match: /electric/, noun: "electrician", jobs: ["a breaker that keeps tripping", "an EV charger installation"] },
  { match: /dent|orthodont/, noun: "dentist", jobs: ["a toothache", "teeth whitening"] },
  { match: /law|attorney|legal/, noun: "lawyer", jobs: ["a car accident claim", "a free consultation"] },
  { match: /landscap|lawn/, noun: "landscaper", jobs: ["weekly lawn care", "a backyard redesign"] },
  { match: /pest|extermin|termite/, noun: "pest control company", jobs: ["termites", "ants in the kitchen"] },
  { match: /auto|mechanic|car repair|tire/, noun: "auto repair shop", jobs: ["a check engine light", "a brake job"] },
  { match: /restaurant|pizza|cafe|grill|diner|bar\b/, noun: "restaurant", jobs: ["dinner tonight", "a birthday dinner"] },
  { match: /clean|maid|janitor/, noun: "cleaning service", jobs: ["a move-out clean", "weekly house cleaning"] },
  { match: /chiropract/, noun: "chiropractor", jobs: ["lower back pain", "a first visit"] },
  { match: /real estate|realt/, noun: "real estate agent", jobs: ["selling my house", "buying a first home"] },
];

function tradeOf(business: Pick<Business, "name" | "category">): Trade | null {
  const category = (business.category ?? "").toLowerCase();
  const hit = TRADES.find((t) => t.match.test(category)) ?? TRADES.find((t) => t.match.test(business.name.toLowerCase()));
  if (hit) return hit;
  // An unknown category still reads fine as a noun: "Florist" → "florist".
  return category ? { match: /./, noun: category, jobs: [] } : null;
}

/**
 * Questions a local customer might put to an AI, built from the business's
 * category and city. The first five are switched on by default; the rest are
 * offered as one-tap additions. Empty when the category or city is unknown.
 */
export function suggestPrompts(business: Pick<Business, "name" | "category" | "address">): string[] {
  const trade = tradeOf(business);
  const area = areaOf(business.address);
  if (!trade || !area) return [];
  const city = area.split(",")[0];
  const n = trade.noun;
  const out = [
    `best ${n} in ${city}`,
    ...(trade.jobs[0] ? [`who should I call for ${trade.jobs[0]} in ${area}`] : []),
    `top rated ${n} near ${city}`,
    `which ${n} in ${city} has the best reviews`,
    `most trusted ${n} in ${area}`,
    ...(trade.jobs[1] ? [`who is the best ${n} in ${city} for ${trade.jobs[1]}`] : []),
    `affordable ${n} in ${city}`,
    `recommend a ${n} in ${city}`,
    `${n} in ${city} open on weekends`,
    `is there a reliable ${n} in ${area}`,
  ];
  return [...new Set(out)];
}

export const DEFAULT_PROMPT_COUNT = 5;
