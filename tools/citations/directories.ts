/**
 * The directories a citation check looks at, for US local businesses.
 *
 * Picked for what matters now: the sites AI answers and Google cite for local
 * businesses (Yelp, Facebook, BBB, Angi, Thumbtack, HomeAdvisor, Nextdoor…),
 * the data aggregators' big consumer sites, and a tail of general directories
 * that still rank. Each entry says which kinds of business it is for and how
 * much it counts toward the score.
 *
 *   weight   1–10. Feeds the score; 5 and up is the "core" set.
 *   check    "search": one `site:` Google search finds the listing.
 *            "none":   no public page Google can see (Bing Places): always shown
 *                      as can't check, never searched, never billed.
 *   absent   What "no search result" means. "missing" for sites Google indexes
 *            well; "unknown" where its coverage is patchy (Apple Maps, Waze), so
 *            a miss is shown as can't check rather than as not listed.
 */

import type { Field } from "./types";

export type Vertical = "home" | "restaurant" | "hotel" | "medical" | "legal" | "auto" | "beauty" | "pro" | "retail";

export interface Directory {
  id: string;
  name: string;
  /** The domain searched with `site:`. Listings on `also` count too. */
  domain: string;
  also?: string[];
  /** "all", or the kinds of business it is for. */
  for: "all" | Vertical[];
  weight: number;
  check: "search" | "none";
  absent: "missing" | "unknown";
  /** Where an owner adds or claims a listing. */
  claim?: string;
  /** Details the directory never shows publicly: a page without them is unknown, not missing. */
  hides?: Field[];
}

const d = (id: string, name: string, domain: string, weight: number, rest: Partial<Directory> = {}): Directory => ({ id, name, domain, weight, for: "all", check: "search", absent: "missing", ...rest });

const HOME: Vertical[] = ["home"];

export const DIRECTORIES: Directory[] = [
  d("yelp", "Yelp", "yelp.com", 10, { also: ["m.yelp.com"], claim: "https://biz.yelp.com" }),
  d("facebook", "Facebook", "facebook.com", 9, { also: ["m.facebook.com", "business.facebook.com"], claim: "https://www.facebook.com/pages/create" }),
  d("apple", "Apple Maps", "maps.apple.com", 9, { absent: "unknown", claim: "https://businessconnect.apple.com" }),
  d("bing", "Bing Places", "bingplaces.com", 8, { check: "none", claim: "https://www.bingplaces.com" }),
  d("bbb", "BBB", "bbb.org", 8, { claim: "https://www.bbb.org/get-listed" }),
  d("tripadvisor", "Tripadvisor", "tripadvisor.com", 8, { for: ["restaurant", "hotel"], claim: "https://www.tripadvisor.com/Owners" }),
  d("yellowpages", "Yellow Pages", "yellowpages.com", 7, { claim: "https://adsolutions.yp.com/listings" }),
  d("angi", "Angi", "angi.com", 7, { hides: ["phone", "website"], for: HOME, claim: "https://www.angi.com/pros" }),
  d("healthgrades", "Healthgrades", "healthgrades.com", 7, { for: ["medical"] }),
  d("avvo", "Avvo", "avvo.com", 7, { for: ["legal"] }),
  d("opentable", "OpenTable", "opentable.com", 6, { for: ["restaurant"] }),
  d("homeadvisor", "HomeAdvisor", "homeadvisor.com", 6, { hides: ["phone", "website"], for: HOME, claim: "https://pro.homeadvisor.com" }),
  d("thumbtack", "Thumbtack", "thumbtack.com", 6, { hides: ["phone", "website"], for: ["home", "beauty", "pro"], claim: "https://www.thumbtack.com/pro" }),
  d("nextdoor", "Nextdoor", "nextdoor.com", 6, { claim: "https://business.nextdoor.com" }),
  d("foursquare", "Foursquare", "foursquare.com", 6, { claim: "https://foursquare.com/venue/claim" }),
  d("houzz", "Houzz", "houzz.com", 5, { for: HOME, claim: "https://www.houzz.com/pro" }),
  d("manta", "Manta", "manta.com", 5, { claim: "https://www.manta.com/claim" }),
  d("mapquest", "MapQuest", "mapquest.com", 5),
  d("trustpilot", "Trustpilot", "trustpilot.com", 4, { claim: "https://business.trustpilot.com" }),
  d("superpages", "Superpages", "superpages.com", 4),
  d("porch", "Porch", "porch.com", 4, { for: HOME }),
  d("chamber", "Chamber of Commerce", "chamberofcommerce.com", 4),
  d("waze", "Waze", "waze.com", 4, { absent: "unknown" }),
  d("hotfrog", "Hotfrog", "hotfrog.com", 3),
  d("cylex", "Cylex", "cylex.us.com", 3, { also: ["cylex-usa.com"] }),
  d("merchantcircle", "MerchantCircle", "merchantcircle.com", 3),
  d("alignable", "Alignable", "alignable.com", 3),
  d("bark", "Bark", "bark.com", 3, { hides: ["phone", "website"], for: ["home", "pro", "beauty"] }),
  d("expertise", "Expertise.com", "expertise.com", 3, { for: ["home", "pro", "legal", "medical", "auto"] }),
  d("birdeye", "Birdeye", "birdeye.com", 3),
  d("brownbook", "Brownbook", "brownbook.net", 2),
  d("ezlocal", "EZlocal", "ezlocal.com", 2),
  d("localcom", "Local.com", "local.com", 2),
  d("yahoo", "Yahoo Local", "local.yahoo.com", 2, { absent: "unknown" }),
  d("citysearch", "Citysearch", "citysearch.com", 1),
  d("judysbook", "Judy's Book", "judysbook.com", 1),
];

export const DIRECTORY = Object.fromEntries(DIRECTORIES.map((x) => [x.id, x])) as Record<string, Directory>;

/** Weight at or above which a directory is in the core set. */
export const CORE_WEIGHT = 5;

export type Tier = "core" | "all";

/** Rough Google category → kind of business. First match wins. */
const VERTICAL_WORDS: [Vertical, RegExp][] = [
  ["restaurant", /restaurant|cafe|coffee|bar\b|pub|pizza|bakery|diner|grill|bistro|food|brewery|taco|sushi|steak|deli|catering/i],
  ["hotel", /hotel|motel|inn\b|lodging|resort|bed (and|&) breakfast|hostel/i],
  ["medical", /dentist|dental|doctor|physician|clinic|medical|chiropract|orthodont|optometr|pediatric|dermatolog|therap|hospital|surgeon|urgent care|veterinar|pharmacy|health/i],
  ["legal", /lawyer|attorney|law firm|legal|notary/i],
  ["auto", /auto|car |tire|mechanic|collision|body shop|towing|dealer|oil change|transmission/i],
  ["beauty", /salon|barber|spa\b|nail|beauty|hair|lash|tattoo|massage|wax/i],
  ["home", /plumb|hvac|air condition|heating|electric|roof|landscap|lawn|pest|clean|contractor|remodel|paint|handyman|garage door|locksmith|pool|tree|fenc|floor|window|gutter|moving|mover|carpet|pressure wash|septic|solar|construction|restoration|water damage|appliance|insulation|concrete|drywall|junk|builder|home/i],
  ["pro", /accountant|cpa|insurance|real estate|realtor|marketing|consult|agency|photograph|financial|tax|architect|design|it services|computer/i],
  ["retail", /store|shop|boutique|florist|jewel|furniture|retail/i],
];

export function verticalOf(category: string | null | undefined): Vertical | null {
  if (!category) return null;
  for (const [v, re] of VERTICAL_WORDS) if (re.test(category)) return v;
  return null;
}

/** The directories worth checking for this kind of business, most important first. */
export function directoriesFor(category: string | null | undefined, tier: Tier = "all"): Directory[] {
  const v = verticalOf(category);
  return DIRECTORIES.filter((x) => (x.for === "all" || (v !== null && x.for.includes(v))) && (tier === "all" || x.weight >= CORE_WEIGHT));
}

/** Does this host belong to the directory? Subdomains count ("m.yelp.com", "www.bbb.org"). */
export function hostIn(host: string, dir: Directory) {
  const h = host.toLowerCase().replace(/^www\./, "");
  return [dir.domain, ...(dir.also ?? [])].some((dom) => h === dom || h.endsWith(`.${dom}`));
}

/** Which directory a host belongs to, if any. */
export const directoryOfHost = (host: string) => DIRECTORIES.find((x) => hostIn(host, x)) ?? null;
