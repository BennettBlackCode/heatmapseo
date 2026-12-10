/**
 * Reading and comparing NAP+W: phone numbers, street addresses, business names
 * and websites, as they appear on listing pages and in Google snippets.
 *
 * Pure functions, no network: the run, the tests and the demo provider all use
 * them. The rules lean towards "unknown" over a false "wrong": a directory page
 * often shows other businesses too (ads, "people also viewed"), so a number or
 * an address only counts against a listing when it clearly belongs to it.
 */
import type { Field, FieldCheck, Nap } from "./types";

/* ───────────── Phones ───────────── */

/** The ten digits of a US number, or "" when it isn't one. */
export function phoneDigits(s: string | null | undefined): string {
  const d = (s ?? "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) return d.slice(1);
  return d.length === 10 ? d : "";
}

export const fmtPhone = (digits: string) => (digits.length === 10 ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` : digits);

const PHONE_RE = /(?<!\d)(?:\+?1[\s.-]?)?\(?([2-9]\d{2})\)?[\s.-]?([2-9]\d{2})[\s.-]?(\d{4})(?!\d)/g;

/** Every US phone number in a text, in order, without repeats. */
export function findPhones(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const m of (text ?? "").matchAll(PHONE_RE)) {
    const d = `${m[1]}${m[2]}${m[3]}`;
    if (!out.includes(d)) out.push(d);
  }
  return out;
}

/* ───────────── Names ───────────── */

const LEGAL = new Set(["llc", "inc", "co", "corp", "corporation", "ltd", "pllc", "pc", "pa", "company", "incorporated", "the"]);
/** Words that describe a trade rather than name a business: sharing only these isn't a match. */
const GENERIC = new Set([
  "and", "of", "a", "services", "service", "solutions", "group", "pros", "pro", "experts", "team", "home", "local", "best", "llc",
  "plumbing", "plumber", "plumbers", "air", "conditioning", "ac", "hvac", "heating", "cooling", "electrical", "electric", "electrician", "roofing", "roofers",
  "landscaping", "lawn", "care", "cleaning", "cleaners", "pest", "control", "repair", "repairs", "construction", "contractors", "contractor", "remodeling",
  "dental", "dentistry", "dentist", "family", "law", "firm", "office", "auto", "salon", "spa", "restaurant", "grill", "cafe", "bar", "clinic", "center", "medical",
]);
const US_STATES = new Set("al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy dc".split(" "));

export const normText = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

function nameTokens(name: string, drop: Set<string> = new Set()) {
  return normText(name)
    .split(" ")
    .filter((t) => t && !LEGAL.has(t) && t !== "and" && !drop.has(t));
}

/** Words of the city and state, so "Radiant Plumbing - Austin" reads as the same name. */
export function placeWords(address: string): Set<string> {
  const parts = address.split(",").map((p) => p.trim());
  // "901 Reinli St, Austin, TX 78751, USA": the city is the part before the state.
  const stateAt = parts.findIndex((p) => /^[A-Z]{2}(\s+\d{5}(-\d{4})?)?$/.test(p));
  const city = stateAt > 0 ? parts[stateAt - 1] : parts.length >= 2 ? parts[parts.length - 2] : "";
  const words = new Set(normText(city).split(" ").filter(Boolean));
  if (stateAt >= 0) words.add(parts[stateAt].slice(0, 2).toLowerCase());
  return words;
}

/** The business's city, e.g. "Austin". Empty when the address doesn't say. */
export function cityOf(address: string): string {
  const parts = address.split(",").map((p) => p.trim());
  const stateAt = parts.findIndex((p) => /^[A-Z]{2}(\s+\d{5}(-\d{4})?)?$/.test(p));
  return stateAt > 0 ? parts[stateAt - 1] : parts.length >= 3 ? parts[parts.length - 2] : "";
}

/** A result title without the site's own decoration: "Radiant Plumbing - Austin - Yelp" → "Radiant Plumbing - Austin". */
export function cleanTitle(title: string): string {
  return title
    .replace(/\s*[|–—]\s*(yelp|facebook|bbb|yellow ?pages|yp\.com|angi|nextdoor|manta|houzz|mapquest|foursquare|thumbtack|homeadvisor|porch|trustpilot|tripadvisor|superpages|alignable|birdeye|hotfrog|cylex|merchantcircle|brownbook|chamber of commerce)\b.*$/i, "")
    .replace(/\s*-\s*(updated|last updated)\s+[a-z]+\s+\d{4}.*$/i, "")
    .replace(/\s*-\s*(reviews?|photos|phone number).*$/i, "")
    .trim();
}

/**
 * How alike two business names are, 0–1. Shared trade words ("Plumbing", "Air
 * Conditioning") count for little; the distinctive word ("Radiant") carries it.
 * City and state words are ignored.
 */
export function nameScore(business: string, candidate: string, place: Set<string> = new Set()): number {
  const a = nameTokens(business);
  const b = nameTokens(candidate, place);
  if (!a.length || !b.length) return 0;
  const bs = new Set(b);
  const shared = a.filter((t) => bs.has(t));
  const distinct = a.filter((t) => !GENERIC.has(t) && !place.has(t));
  const distinctShare = distinct.length ? distinct.filter((t) => bs.has(t)).length / distinct.length : shared.length / a.length;
  if (distinct.length && distinctShare === 0) return Math.min(0.3, shared.length / a.length / 2);
  // How much of each name the other covers: extra words on either side ("Radiant Heat Repair near East Riverside") pull it down.
  const aInB = shared.length / a.length;
  const bInA = b.filter((t) => a.includes(t)).length / b.length;
  return +(0.4 * distinctShare + 0.3 * aInB + 0.3 * bInA).toFixed(3);
}

/** Same name for NAP purposes: every word matches, ignoring legal suffixes, "&"/"and" and the city. */
export function sameName(business: string, seen: string, place: Set<string> = new Set()) {
  const a = nameTokens(business, place);
  // "… in Austin, TX" and "… - Austin" are the directory's decoration, not the name.
  const b = nameTokens(seen.replace(/\s+in\s+[A-Za-z .'-]+\s*,\s*[A-Z]{2}\b.*$/, ""), place);
  if (!a.length || !b.length) return false;
  const join = (t: string[]) => t.join("");
  return join(a) === join(b) || (a.every((t) => b.includes(t)) && b.every((t) => a.includes(t)));
}

/* ───────────── Addresses ───────────── */

const ABBR: Record<string, string> = {
  street: "st", avenue: "ave", av: "ave", road: "rd", drive: "dr", boulevard: "blvd", lane: "ln", court: "ct", highway: "hwy", parkway: "pkwy", place: "pl",
  circle: "cir", trail: "trl", terrace: "ter", square: "sq", suite: "ste", unit: "ste", apartment: "ste", apt: "ste", building: "bldg", floor: "fl", freeway: "fwy",
  expressway: "expy", north: "n", south: "s", east: "e", west: "w", northeast: "ne", northwest: "nw", southeast: "se", southwest: "sw", mount: "mt", saint: "st",
  ranch: "rr", farm: "fm", interstate: "i", center: "ctr", plaza: "plz", crossing: "xing", point: "pt", heights: "hts", fort: "ft", loop: "loop", way: "way",
};
const STREET_TYPES = new Set(["st", "ave", "rd", "dr", "blvd", "ln", "ct", "hwy", "pkwy", "pl", "cir", "trl", "ter", "way", "loop", "sq", "fwy", "expy", "pike", "run", "row", "xing", "plz", "path", "walk", "pass", "bend", "cv", "cove"]);
const DIRECTIONS = new Set(["n", "s", "e", "w", "ne", "nw", "se", "sw"]);

export interface AddressParts {
  number: string | null;
  /** Street name words without the number, direction, street type or suite. */
  street: string[];
  zip: string | null;
  city: string[];
}

export function addressTokens(s: string) {
  return normText(s.replace(/#\s*/g, " ste "))
    .split(" ")
    .filter(Boolean)
    .map((t) => ABBR[t] ?? t);
}

/** Pull a US street address apart. Lenient: a snippet's "901 Reinli St. Austin, TX" works too. */
export function parseAddress(s: string): AddressParts {
  const zip = s.match(/\b(\d{5})(?:-\d{4})?\b(?!.*\b\d{5}\b)/)?.[1] ?? null;
  const tokens = addressTokens(s);
  const at = tokens.findIndex((t) => /^\d+[a-z]?$/.test(t) && t !== zip);
  const number = at >= 0 ? tokens[at] : null;
  const street: string[] = [];
  if (at >= 0) {
    for (const t of tokens.slice(at + 1)) {
      if (t === "ste" || t === zip || US_STATES.has(t) && street.length > 1) break;
      if (DIRECTIONS.has(t) && !street.length) continue;
      street.push(t);
      if (STREET_TYPES.has(t) && street.length > 1) break;
      if (street.length >= 5) break;
    }
  }
  const core = street.filter((t) => !STREET_TYPES.has(t) && !DIRECTIONS.has(t));
  return { number, street: core.length ? core : street, zip, city: [...placeWords(s)] };
}

export type AddressMatch = "same" | "different" | "unclear";

/** Is this address in another town altogether (another branch, or a namesake elsewhere)? Needs a city or zip on both sides. */
export function otherPlace(canonical: string, seen: string): boolean {
  const a = parseAddress(canonical);
  const b = parseAddress(seen);
  const cityA = a.city.filter((w) => !US_STATES.has(w));
  const cityB = b.city.filter((w) => !US_STATES.has(w));
  if (!cityA.length || !cityB.length || cityA.some((w) => cityB.includes(w))) return false;
  return !(a.zip && b.zip) || a.zip.slice(0, 3) !== b.zip.slice(0, 3);
}

/** Do two addresses point at the same place? Suite numbers and abbreviations don't matter. */
export function compareAddress(canonical: string, seen: string): AddressMatch {
  const a = parseAddress(canonical);
  const b = parseAddress(seen);
  if (!a.number) {
    // A service-area business: only the city can be compared.
    if (!a.city.length || !b.city.length) return "unclear";
    return a.city.some((w) => b.city.includes(w) && !US_STATES.has(w)) ? "same" : "different";
  }
  if (!b.number) return "unclear";
  if (a.number !== b.number) return "different";
  if (a.zip && b.zip && a.zip !== b.zip) return "different";
  const shared = a.street.filter((t) => b.street.includes(t)).length;
  if (a.street.length && b.street.length && shared === 0) return "different";
  return "same";
}

const STREET_RE = /\b(\d{1,6}[A-Za-z]?)\s+((?:[NSEW]\.?\s+)?(?:[A-Za-z0-9.'-]+\s+){0,4}?(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Blvd|Boulevard|Ln|Lane|Way|Ct|Court|Pkwy|Parkway|Hwy|Highway|Pl|Place|Cir|Circle|Trl|Trail|Loop|Pike|Ter|Terrace|Fwy|Freeway|Expy|Cv|Cove|Bend|Pass|Run|Path|Row|Xing|Plz|Plaza))\b\.?((?:[\s,]+(?:Ste|Suite|Unit|#)\.?\s*[\w-]+)?(?:[\s,]+[A-Za-z .'-]{2,30})?,?\s+[A-Z]{2}\b(?:\s+\d{5}(?:-\d{4})?)?)?/g;

/** Street addresses written out in a text, in order, without repeats. */
export function findAddresses(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const m of (text ?? "").matchAll(STREET_RE)) {
    const s = m[0].replace(/\s+/g, " ").trim();
    if (!out.some((o) => compareAddress(o, s) === "same")) out.push(s);
  }
  return out;
}

/** Does the text contain this address (number plus a street word, near each other)? */
export function textHasAddress(text: string, canonical: string): boolean {
  const a = parseAddress(canonical);
  if (!a.number || !a.street.length) return false;
  const tokens = addressTokens(text);
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] !== a.number) continue;
    // The street's first word right after the number ("901 Reinli", "901 N Reinli").
    const next = tokens.slice(i + 1, i + 4).filter((t) => !DIRECTIONS.has(t))[0];
    if (next === a.street[0]) return true;
  }
  return false;
}

/* ───────────── Websites ───────────── */

/** "https://www.Radiant-Plumbing.com/austin" → "radiant-plumbing.com". */
export function domainOf(url: string | null | undefined): string {
  const s = (url ?? "").trim();
  if (!s) return "";
  try {
    return new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Same site: one domain is the other or a subdomain of it ("austin.radiant.com" and "radiant.com"). */
export const sameSite = (a: string, b: string) => !!a && !!b && (a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`));

/* ───────────── What a listing page says ───────────── */

/** What the in-page script sends back (see PAGE_SCRIPT in the DataForSEO provider). */
export interface PageCapture {
  /** JSON-LD blocks, as text. */
  ld?: string[];
  /** tel: links. */
  tel?: string[];
  /** schema.org microdata: itemprop → value. */
  ip?: Record<string, string>;
  /** Outbound link targets (hosts, or URLs inside redirect links). */
  out?: string[];
  title?: string;
  /** The page's visible text, whitespace collapsed, cut short. */
  t?: string;
}

export interface PageFacts {
  /** The page describes the business in JSON-LD or microdata: only then can a detail it lacks be called missing. */
  structured: boolean;
  name: string | null;
  /** Numbers the page attaches to the business itself (JSON-LD, microdata, tel: links). */
  phones: string[];
  /** Numbers anywhere in the text. */
  textPhones: string[];
  address: string | null;
  textAddresses: string[];
  /** Websites the page links out to (domains). */
  sites: string[];
  text: string;
}

type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

function ldObjects(blocks: string[] = []): Obj[] {
  const out: Obj[] = [];
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== "object" || depth > 4) return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    const o = v as Obj;
    if (o["@graph"]) walk(o["@graph"], depth + 1);
    if (o.address || o.telephone) out.push(o);
    for (const k of ["mainEntity", "itemReviewed", "about", "provider"]) if (o[k]) walk(o[k], depth + 1);
  };
  for (const b of blocks) {
    try {
      walk(JSON.parse(b), 0);
    } catch {}
  }
  return out;
}

function ldAddress(a: unknown): string {
  if (typeof a === "string") return a;
  if (Array.isArray(a)) return ldAddress(a[0]);
  const o = (a ?? {}) as Obj;
  const line = [str(o.streetAddress), str(o.addressLocality), [str(o.addressRegion), str(o.postalCode)].filter(Boolean).join(" ")].filter(Boolean);
  return line.join(", ");
}

const hostOf = (s: string) => {
  try {
    return new URL(s).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(s) ? s.toLowerCase().replace(/^www\./, "") : "";
  }
};

/** The business's details as one listing page shows them. `pageHost` is the directory itself (its own links don't count as the website). */
export function readPage(cap: PageCapture, business: string, pageHost: string, place: Set<string> = new Set()): PageFacts {
  const text = (cap.t ?? "").slice(0, 12_000);
  // Several businesses can sit in one page's JSON-LD (BBB, Yelp's "people also viewed"): take the one with this business's name.
  const objs = ldObjects(cap.ld)
    .map((o) => ({ o, score: nameScore(business, str(o.name), place) }))
    .sort((x, y) => y.score - x.score);
  // An unnamed block can only be the page's subject; a named one must be this business (not the directory's own Organization).
  const best = objs[0] && (objs[0].score >= 0.5 || (objs.length === 1 && !str(objs[0].o.name))) ? objs[0].o : null;
  const raw = cap.ip ?? {};
  // Microdata counts only when it names this business: a footer's "itemprop=streetAddress" is often the directory's own office.
  const ip: Record<string, string> = raw.name && nameScore(business, raw.name, place) >= 0.5 ? raw : {};
  const name = (best && str(best.name)) || ip.name || null;
  const digitsOf = (list: unknown[]) => list.map((p) => phoneDigits(str(p).replace(/^tel:/i, ""))).filter((p, i, all) => p && all.indexOf(p) === i);
  const structured = digitsOf([best?.telephone, ip.telephone]);
  // tel: links belong to the listing only when there is one number among them; otherwise they're anyone's (ads, "people also viewed").
  const tels = digitsOf(cap.tel ?? []);
  const phones = structured.length ? [...structured, ...tels.filter((t) => !structured.includes(t))] : tels.length === 1 ? tels : [];
  const address = (best && ldAddress(best.address)) || [ip.streetAddress, ip.addressLocality, [ip.addressRegion, ip.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null;
  const sites = [
    ...(cap.out ?? []),
    ...[best?.url, ...(Array.isArray(best?.sameAs) ? best.sameAs : [best?.sameAs])].map(str),
    ip.url ?? "",
  ]
    .map((s) => hostOf(s))
    .filter((h, i, all) => h && all.indexOf(h) === i && !sameSite(h, pageHost));
  return { structured: !!best || !!ip.name, name, phones, textPhones: [...new Set([...findPhones(text), ...tels])], address: address || null, textAddresses: findAddresses(text), sites, text };
}

/* ───────────── The verdict per field ───────────── */

/**
 * An address read out of free text only counts against the listing when it is a whole address in the
 * same town: a bare street ("4250 North Fairfax Drive", a directory's own office in its footer) or one
 * in another city is page furniture.
 */
const fullAddress = (s: string) => /,?\s[A-Z]{2}\b/.test(s);

const check = (state: FieldCheck["state"], seen?: string, from?: FieldCheck["from"]): FieldCheck => ({ state, ...(seen ? { seen } : {}), ...(from ? { from } : {}) });

/**
 * NAP+W for one listing, from the page when it could be read and Google's
 * snippet otherwise. `page` is null when the page couldn't be read.
 */
export function compareListing(nap: Nap, page: PageFacts | null, snippet: { title: string; text: string }): Record<Field, FieldCheck> {
  const place = placeWords(nap.address);
  const phone = phoneDigits(nap.phone);
  const site = domainOf(nap.website);
  const snipText = `${snippet.title} ${snippet.text}`;
  const snipPhones = findPhones(snipText);
  const snipAddresses = findAddresses(snippet.text);
  const titleName = cleanTitle(snippet.title).split(/\s+[-–|]\s+/)[0] ?? "";

  // Name
  let name: FieldCheck;
  if (page?.name) name = sameName(nap.name, page.name, place) ? check("ok", page.name, "page") : check("wrong", page.name, "page");
  else if (titleName && nameScore(nap.name, titleName, place) >= 0.5) name = sameName(nap.name, titleName, place) ? check("ok", titleName, "snippet") : check("wrong", titleName, "snippet");
  else name = check("unknown");

  // Phone
  let ph: FieldCheck;
  if (!phone) ph = check("unknown");
  else if (page && (page.phones.includes(phone) || page.textPhones.includes(phone))) ph = check("ok", fmtPhone(phone), "page");
  else if (page?.phones.length) ph = check("wrong", fmtPhone(page.phones[0]), "page");
  else if (page && page.textPhones.length === 1) ph = check("wrong", fmtPhone(page.textPhones[0]), "page");
  else if (snipPhones.includes(phone)) ph = check("ok", fmtPhone(phone), "snippet");
  else if (snipPhones.length === 1) ph = check("wrong", fmtPhone(snipPhones[0]), "snippet");
  else if (page?.structured && !page.textPhones.length) ph = check("missing", undefined, "page");
  else ph = check("unknown");

  // Address
  const hasStreet = !!parseAddress(nap.address).number;
  const verdict = (seen: string, from: "page" | "snippet") => {
    if (from === "page" && seen !== page?.address && otherPlace(nap.address, seen)) return null;
    const m = compareAddress(nap.address, seen);
    return m === "same" ? check("ok", seen, from) : m === "different" ? check("wrong", seen, from) : null;
  };
  const ad: FieldCheck =
    (page?.address && verdict(page.address, "page")) ||
    (page && hasStreet && textHasAddress(page.text, nap.address) ? check("ok", nap.address, "page") : null) ||
    (page && page.textAddresses.length === 1 && fullAddress(page.textAddresses[0]) && verdict(page.textAddresses[0], "page")) ||
    (hasStreet && textHasAddress(snippet.text, nap.address) ? check("ok", nap.address, "snippet") : null) ||
    (snipAddresses.length === 1 && fullAddress(snipAddresses[0]) && verdict(snipAddresses[0], "snippet")) ||
    (!hasStreet && page && [...place].some((w) => !US_STATES.has(w) && normText(page.text).includes(w)) ? check("ok", cityOf(nap.address), "page") : null) ||
    (page?.structured && hasStreet && !page.textAddresses.length && !page.address ? check("missing", undefined, "page") : check("unknown"));

  // Website
  let web: FieldCheck;
  if (!site) web = check("unknown");
  else if (page && (page.sites.some((h) => sameSite(h, site)) || page.text.toLowerCase().includes(site))) web = check("ok", site, "page");
  else if (snipText.toLowerCase().includes(site)) web = check("ok", site, "snippet");
  else if (page?.structured) web = check("missing", undefined, "page");
  else web = check("unknown");

  return { name, address: ad, phone: ph, website: web };
}

/* ───────────── Picking the listing out of search results ───────────── */

export interface ResultItem {
  url: string;
  title: string;
  snippet: string;
}

/** Category and search pages ("Best 30 Plumbers in Austin, TX") mention a business without being its listing. */
const LIST_PAGE = /^(the\s+)?(best|top)\s+\d*|\bnear\s+(me|[A-Z])|\bshowing\s+\d|\b\d+\s+(best|top)\b|\bwith reviews\b|\bopen now\b|\bcompanies in\b/i;
const LIST_PATH = /\/(search|find|category|categories|list|lists|near-me|nearby|topic)\//i;

/** How likely a search result is this business's own listing, 0–1. */
export function resultScore(r: ResultItem, nap: Nap): number {
  const place = placeWords(nap.address);
  const title = cleanTitle(r.title);
  const name = nameScore(nap.name, title.split(/\s+[-–|]\s+/)[0] ?? title, place);
  const phone = phoneDigits(nap.phone);
  const phones = findPhones(`${r.title} ${r.snippet}`);
  let score = name;
  if (phone && phones.includes(phone)) score = Math.max(score, 0.6) + 0.25;
  const city = normText(cityOf(nap.address));
  if (city && normText(`${r.title} ${r.snippet}`).includes(city)) score += 0.1;
  let path = "";
  try {
    path = new URL(r.url).pathname;
  } catch {}
  if (LIST_PAGE.test(title) || LIST_PATH.test(path)) score -= 0.45;
  const seen = findAddresses(r.snippet);
  if (seen.length === 1 && otherPlace(nap.address, seen[0])) score -= 0.5;
  return +Math.max(0, Math.min(1, score)).toFixed(3);
}

/** Below this a result isn't taken as the listing. */
export const MATCH_MIN = 0.6;

/** The best result for this business, when one is good enough. */
export function pickListing<T extends ResultItem>(results: T[], nap: Nap): { item: T; score: number } | null {
  let best: { item: T; score: number } | null = null;
  for (const item of results) {
    const score = resultScore(item, nap);
    if (!best || score > best.score) best = { item, score };
  }
  return best && best.score >= MATCH_MIN ? best : null;
}

/* ───────────── A page fetched directly (no browser) ───────────── */

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));

/** The same capture the in-page script makes, read out of raw HTML with patterns. For the direct-fetch fallback. */
export function captureFromHtml(html: string): PageCapture {
  const ld = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].slice(0, 8).map((m) => m[1].trim().slice(0, 20_000));
  const tel = [...html.matchAll(/href=["']tel:([^"']+)["']/gi)].slice(0, 8).map((m) => `tel:${decode(m[1])}`);
  const ip: Record<string, string> = {};
  for (const k of ["name", "telephone", "streetAddress", "addressLocality", "addressRegion", "postalCode"]) {
    const m = html.match(new RegExp(`itemprop=["']${k}["'][^>]*?(?:content=["']([^"']+)["'][^>]*>|>([^<]{1,200})<)`, "i"));
    if (m) ip[k] = decode((m[1] ?? m[2] ?? "").trim());
  }
  const out = [...html.matchAll(/href=["'](https?:\/\/[^"']+)["']/gi)]
    .map((m) => {
      const href = decode(m[1]);
      // Directories wrap outbound links in their own redirect ("/biz_redir?url=https%3A%2F%2F…").
      const inner = href.match(/[?&](?:url|u|to|target|dest|website)=([^&]+)/i)?.[1];
      try {
        return inner ? decodeURIComponent(inner) : href;
      } catch {
        return href;
      }
    })
    .slice(0, 400);
  const title = decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? "");
  const body = html
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr|section|span|a)>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  return { ld, tel, ip, out, title, t: decode(body).replace(/\s+/g, " ").trim().slice(0, 12_000) };
}
