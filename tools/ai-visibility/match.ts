/**
 * Finding a business name in free text.
 *
 * AI answers rarely repeat a listing's name exactly. "Radiant Plumbing, Air
 * Conditioning, & Electrical" shows up as "Radiant Plumbing", "Radiant Plumbing
 * & Air" or "Radiant Plumbing and Air Conditioning LLC". So a name is matched
 * as a run of words rather than a string:
 *
 *   - case, accents, punctuation and apostrophes are ignored ("Stan’s" = "Stans")
 *   - "&", "and" and "+" are dropped on both sides
 *   - legal suffixes (LLC, Inc, Co…) are dropped from the name
 *   - plurals and possessives are folded ("Plumbers" = "Plumber")
 *   - word breaks are loose ("RooterMan" = "Rooter-Man" = "Rooter Man")
 *   - one typo is allowed in a long distinctive word ("Radient")
 *
 * A mention has to carry enough of the name to be unmistakable: the leading
 * words up to and including the first distinctive one, and at least two words.
 * "Radiant Plumbing" counts; "Radiant" alone or "Austin plumbing" do not.
 *
 * This file imports nothing, so it runs anywhere (Workers, Node, the browser).
 */

export interface Token {
  /** Folded form used for comparing. */
  t: string;
  /** Offsets into the original text. */
  s: number;
  e: number;
}

const WORD = /[\p{L}\p{N}]+(?:['’‘`][\p{L}]+)*/gu;
const JOINERS = new Set(["and", "n"]);
const LEGAL = new Set(["llc", "inc", "incorporated", "corp", "corporation", "co", "company", "ltd", "limited", "pllc", "plc", "lp", "llp", "pc", "pa", "dba", "gmbh"]);

/** Words that describe a trade or a kind of business rather than naming one. Stored folded. */
const GENERIC_WORDS =
  "plumbing plumber air conditioning heating cooling hvac ac heat electric electrical electrician roofing roofer roof service home commercial residential repair group solution pro contractor contracting construction builder dental dentist dentistry orthodontic law firm office attorney lawyer legal landscaping landscape lawn pest control exterminator auto automotive car cleaning cleaner restoration drain sewer rooter mechanical family care clinic center centre studio shop store restaurant bar grill cafe kitchen pizza best top local quality professional expert emergency team associate partner specialist tree pool garage door moving mover painting painter flooring floor window remodeling remodel handyman appliance locksmith towing salon spa medical health chiropractic chiropractor insurance agency realty real estate property management water heater leak detection foundation fence fencing concrete paving solar energy power comfort system the of in on at by for a an is to north south east west central greater area city county metro";

const fold = (word: string) => {
  const w = word.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’‘`]/g, "");
  // Plurals and possessives: "plumbers" → "plumber", "stans" → "stan". Applied to both sides, so it only has to be consistent.
  return w.length >= 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
};

const GENERIC = new Set(GENERIC_WORDS.split(" ").map(fold));
export const isGeneric = (folded: string) => GENERIC.has(folded) || /^\d+$/.test(folded);

/** Words with offsets, minus "and" (and "&", which is not a word to begin with). */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(WORD)) {
    const t = fold(m[0]);
    if (!t || JOINERS.has(t)) continue;
    out.push({ t, s: m.index, e: m.index + m[0].length });
  }
  return out;
}

export const foldWords = (text: string) => tokenize(text).map((t) => t.t);

/** A name prepared for matching. */
export interface NameMatcher {
  tokens: string[];
  /** How many leading tokens a mention must carry. 0 = the name is too generic to match on. */
  need: number;
}

/**
 * `geo` holds folded place words ("austin", "tx") that are common around this
 * business, so they don't count as distinctive: "Austin Plumbing Co" then has
 * to be matched whole.
 */
export function nameMatcher(name: string, geo: ReadonlySet<string> = new Set()): NameMatcher {
  let tokens = foldWords(name);
  while (tokens.length > 1 && LEGAL.has(tokens[tokens.length - 1])) tokens = tokens.slice(0, -1);
  if (tokens.length > 1 && tokens[0] === "the") tokens = tokens.slice(1);
  if (!tokens.length) return { tokens, need: 0 };

  const distinctive = (t: string) => t.length >= 2 && !isGeneric(t) && !geo.has(t);
  let need = tokens.length;
  for (let m = 1; m <= tokens.length; m++) {
    const head = tokens.slice(0, m);
    // Enough words (2+), enough letters (5+), and something that isn't a trade or a place.
    if (m >= Math.min(2, tokens.length) && head.join("").length >= 5 && head.some(distinctive)) {
      need = m;
      break;
    }
  }
  // "Plumbers" on its own would match every answer.
  if (tokens.length === 1 && !distinctive(tokens[0])) need = 0;
  if (tokens.join("").length < 3) need = 0;
  return { tokens, need };
}

function editWithin1(a: string, b: string) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  // Skip one character on the longer side (or both for a substitution); the rest must be equal.
  const ra = a.slice(a.length >= b.length ? i + 1 : i);
  const rb = b.slice(b.length >= a.length ? i + 1 : i);
  return ra === rb;
}

const same = (name: string, word: string) => name === word || (name.length >= 6 && word.length >= 5 && name[0] === word[0] && !isGeneric(name) && !isGeneric(word) && editWithin1(name, word));

/** What may sit between two words of one name: spaces, commas, "&", "and", hyphens. Never a sentence break or a new line. */
const GAP = /^(?:[ \t,&+\-–—/'’.]|\band\b|\bn\b)*$/i;
const gapOk = (text: string, a: Token, b: Token) => b.s - a.e <= 7 && GAP.test(text.slice(a.e, b.s)) && !/\.\s/.test(text.slice(a.e, b.s));

export interface Mention {
  start: number;
  end: number;
}

/** Every place `name` is mentioned in `text`, longest reading first, never overlapping. */
export function findMentions(text: string, name: NameMatcher, tokens: Token[] = tokenize(text)): Mention[] {
  const out: Mention[] = [];
  if (!name.need) return out;
  const n = name.tokens;
  for (let i = 0; i < tokens.length; i++) {
    let k = 0;
    let j = i;
    while (k < n.length && j < tokens.length) {
      if (j > i && !gapOk(text, tokens[j - 1], tokens[j])) break;
      if (same(n[k], tokens[j].t)) {
        k++;
        j++;
      } else if (k + 1 < n.length && n[k] + n[k + 1] === tokens[j].t) {
        // "Rooter Man" in the name, "RooterMan" in the text.
        k += 2;
        j++;
      } else if (j + 1 < tokens.length && tokens[j].t + tokens[j + 1].t === n[k] && gapOk(text, tokens[j], tokens[j + 1])) {
        k++;
        j += 2;
      } else break;
    }
    if (k >= name.need) {
      out.push({ start: tokens[i].s, end: tokens[j - 1].e });
      i = j - 1;
    }
  }
  return out;
}

/** "https://www.Radiantplumbing.com/austin" → "radiantplumbing.com". Empty when it isn't a domain. */
export function cleanDomain(input: string | null | undefined): string {
  const s = (input ?? "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#\s]/)[0].replace(/:\d+$/, "").replace(/\.$/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : "";
}

/** True when `host` is `domain` or one of its subdomains. */
export const sameSite = (host: string, domain: string) => !!domain && (host === domain || host.endsWith(`.${domain}`));

/** Places a bare domain ("radiantplumbing.com") is written out in the text. */
export function findDomain(text: string, domain: string): Mention[] {
  if (!domain) return [];
  const out: Mention[] = [];
  const lower = text.toLowerCase();
  for (let at = lower.indexOf(domain); at !== -1; at = lower.indexOf(domain, at + domain.length)) {
    const before = lower[at - 1];
    const after = lower[at + domain.length];
    if ((before && /[a-z0-9-]/.test(before)) || (after && /[a-z0-9-]/.test(after))) continue;
    out.push({ start: at, end: at + domain.length });
  }
  return out;
}

/** Sorted, merged ranges, for highlighting. */
export function mergeMentions(list: Mention[]): Mention[] {
  const sorted = [...list].sort((a, b) => a.start - b.start);
  const out: Mention[] = [];
  for (const m of sorted) {
    const last = out[out.length - 1];
    if (last && m.start <= last.end) last.end = Math.max(last.end, m.end);
    else out.push({ ...m });
  }
  return out;
}
