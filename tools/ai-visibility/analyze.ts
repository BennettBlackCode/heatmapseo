/**
 * Turns raw answers into the report: is the business named, in what position,
 * who else is named, and which sites the engines leaned on.
 *
 * Everything here is derived from the stored answers, so the report can be
 * rebuilt at any time and the matching can improve without re-running (or
 * re-paying for) a check. No network, no model calls.
 */
import { cleanDomain, findDomain, findMentions, foldWords, isGeneric, mergeMentions, nameMatcher, sameSite, tokenize, type Mention, type NameMatcher } from "./match";
import type { AiAnswer, EngineId, RunMetrics, Source } from "./types";

/** Plain prose for matching: no images, no citation pills, no markdown marks. */
export function markdownToText(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[((?:[^[\]]|\[[^\]]*\])*)\]\((https?:\/\/[^)\s]+)\)/g, (_, label: string, url: string) => (isCitationPill(label, url) ? "" : label))
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^(\s*)[*+-]\s+/gm, "$1");
}

/** "[1]" and "[example.com](https://example.com/…)" mark a source; they aren't part of the sentence. */
export function isCitationPill(label: string, url: string) {
  const text = label.replace(/^\[|\]$/g, "").trim().toLowerCase();
  if (/^\d+$/.test(text)) return true;
  return !!cleanDomain(text) && cleanDomain(text) === cleanDomain(url);
}

/* ───────────── Who else is named ───────────── */

const SMALL = new Set(["and", "of", "the", "in", "on", "is", "a", "an", "for", "by", "at", "to", "&", "de", "la", "n", "+"]);
/** Words of headings and labels ("Best Overall", "Pro Tip", "Texas State Board…"), folded. */
const LABEL = new Set(
  foldWords(
    "overall budget value rated review rating highly why how what when where which who licensed insured bonded experience availability response time warranty guarantee free estimate quote question checklist verify check ask compare important bottom line conclusion final thought quick phone address website hour location specialty known strength weakness con tip note cost price pricing overview summary key takeaway thing consider recommendation recommended option choice pick large small big established other well reviewed before hiring booking next step also most same day new old state board examiner department association bureau license licensing texas california florida york star stars customer satisfaction runner up honorable mention winner premium luxury full company companies list guide",
  ),
);
/** Adjectives that label a list ("Most Affordable") but also open real names ("Reliable Plumbing"). */
const NAMEY = new Set(foldWords("reliable affordable trusted quality fast honest good great cheap premium premier precision rapid"));
const SUPERLATIVE = new Set(foldWords("best top local emergency professional expert"));
/** Directories, review sites and the engines themselves: sources, not competitors. */
const NOT_A_BUSINESS = new Set(
  ["yelp", "angi", "angie list", "google", "google maps", "google reviews", "google business profile", "homeadvisor", "home advisor", "thumbtack", "bbb", "better business bureau", "nextdoor", "reddit", "facebook", "instagram", "forbes", "forbes home", "consumer affairs", "consumeraffairs", "expertise", "houzz", "porch", "tripadvisor", "opentable", "youtube", "tiktok", "chatgpt", "gemini", "perplexity", "claude", "bing", "apple maps", "yellow pages", "trustpilot", "bob vila", "this old house", "linkedin", "wikipedia"].map((s) => foldWords(s).join(" ")),
);

const startsUpper = (w: string) => /^[\p{Lu}\d]/u.test(w.replace(/^[^\p{L}\p{N}]+/u, ""));

/** Title Case, a sensible length, and at least one word that isn't a label, a trade or a place. */
function looksLikeBusiness(name: string, geo: ReadonlySet<string>) {
  if (name.length < 3 || name.length > 70 || /[?!:;]|https?:|\d{3}/.test(name)) return false;
  const words = name.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 8 || !startsUpper(words[0])) return false;
  if (!words.every((w) => SMALL.has(w.toLowerCase()) || startsUpper(w))) return false;
  const folded = foldWords(name);
  if (!folded.length || NOT_A_BUSINESS.has(folded.join(" "))) return false;
  const plain = (t: string) => isGeneric(t) || geo.has(t) || LABEL.has(t) || NAMEY.has(t);
  if (folded.every(plain)) {
    // "Reliable Plumbing" is a name; "Most Affordable Option" and "Emergency Plumbing Services" are labels.
    const trade = folded.some((t) => isGeneric(t) && t.length >= 4 && !SUPERLATIVE.has(t));
    if (!(trade && folded.some((t) => NAMEY.has(t)) && !folded.some((t) => LABEL.has(t)))) return false;
  }
  return folded.length > 1 || folded[0].length >= 4;
}

/** "Clarke Kent Plumbing & Radiant Plumbing" is two businesses; "ABC Home & Commercial Services" is one. */
function splitPair(name: string): string[] {
  const parts = name.split(/\s+(?:&|and)\s+/);
  if (parts.length !== 2) return [name];
  const [left, right] = parts.map((p) => p.split(/\s+/));
  const rightLead = foldWords(right[0] ?? "")[0];
  return left.length >= 2 && right.length >= 2 && rightLead && !isGeneric(rightLead) ? parts : [name];
}

/**
 * Names an answer puts forward. Engines bold the businesses they recommend
 * almost without exception, so bold text that reads like a business name is the
 * signal. It over-collects on purpose; `looksLikeBusiness` does the pruning.
 */
export function candidateNames(markdown: string, geo: ReadonlySet<string> = new Set()): string[] {
  const out: string[] = [];
  for (const m of markdown.matchAll(/\*\*([^*\n]{2,90})\*\*/g)) {
    const raw = m[1]
      .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, "$1")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .trim()
      .replace(/^\d+[.)]\s*/, "")
      .replace(/[\s:.,–—-]+$/, "");
    for (const name of splitPair(raw)) if (looksLikeBusiness(name, geo)) out.push(name);
  }
  return out;
}

/* ───────────── The report ───────────── */

export interface AnswerAnalysis {
  /** The business is named in the answer. */
  mentioned: boolean;
  /** The business's own site is among the answer's sources. */
  cited: boolean;
  /** 1 = named first. Null when it isn't named in the text. */
  position: number | null;
  /** Businesses named in this answer, including this one. */
  named: number;
  /** Competitor names in the order the answer gives them. */
  competitors: string[];
}

export interface CompetitorRow {
  name: string;
  you: boolean;
  /** Answers that name it. */
  mentions: number;
  /** Its mentions ÷ every business's mentions. */
  share: number;
  avgPosition: number | null;
  engines: EngineId[];
}

export interface SourceRow {
  domain: string;
  /** Answers that cite it. */
  answers: number;
  own: boolean;
  engines: EngineId[];
  /** Its most-cited pages. */
  pages: { url: string; title?: string; answers: number }[];
}

export interface Report {
  metrics: RunMetrics;
  /** Answers whose sources include the business's own site. */
  cited: number;
  byPrompt: { prompt: number; answered: number; mentioned: number }[];
  /** Share of voice, biggest first. Includes the business itself. */
  competitors: CompetitorRow[];
  sources: SourceRow[];
  /** By answer index `i`. Only answers that are done. */
  answers: Record<number, AnswerAnalysis>;
}

export interface ReportInput {
  business: { name: string };
  domain: string | null;
  area: string;
  prompts: string[];
  engines: EngineId[];
}

/** Place words that shouldn't make a name distinctive: the city, the region. */
export const geoOf = (area: string): Set<string> => new Set(foldWords(area));

interface Canon {
  matcher: NameMatcher;
  /** Surface forms and how often each was seen; the commonest is shown. */
  forms: Map<string, number>;
}

/** Does `text` (a name) begin with what `name` needs? */
const leads = (text: string, name: NameMatcher) => findMentions(text, name)[0]?.start === (tokenize(text)[0]?.s ?? -1);

export function buildReport(run: ReportInput, answers: AiAnswer[]): Report {
  const geo = geoOf(run.area);
  const domain = cleanDomain(run.domain);
  const self = nameMatcher(run.business.name, geo);
  const isSelf = (name: string, site?: string) => findMentions(name, self).length > 0 || (!!site && sameSite(cleanDomain(site), domain));
  const done = answers.filter((a) => a.status === "done" && typeof a.markdown === "string");

  // Pass 1: read each answer once, and pool every name any answer puts forward.
  const canon: Canon[] = [];
  const add = (name: string) => {
    const matcher = nameMatcher(name, geo);
    if (!matcher.need || isSelf(name)) return;
    const hit = canon.find((c) => leads(name, c.matcher) || leads([...c.forms.keys()][0], matcher));
    if (!hit) return void canon.push({ matcher, forms: new Map([[name, 1]]) });
    hit.forms.set(name, (hit.forms.get(name) ?? 0) + 1);
    // Keep the fullest form for matching: its leading words still catch the short ones.
    if (matcher.tokens.length > hit.matcher.tokens.length) hit.matcher = matcher;
  };
  const read = done.map((a) => {
    const text = markdownToText(a.markdown!);
    const entities = a.entities ?? [];
    for (const name of candidateNames(a.markdown!, geo)) add(name);
    for (const e of entities) if (!isSelf(e.name, e.domain)) add(e.name);
    return { a, text, tokens: tokenize(text), entities };
  });
  const names = canon.map((c) => [...c.forms.entries()].sort((x, y) => y[1] - x[1] || x[0].length - y[0].length)[0][0]);

  // Pass 2: look for every pooled name in every answer, so a business bolded once is still counted where it's mentioned in passing.
  const tally = canon.map(() => ({ mentions: 0, positions: [] as number[], engines: new Set<EngineId>() }));
  const own = { mentions: 0, positions: [] as number[], engines: new Set<EngineId>() };
  const analysis: Record<number, AnswerAnalysis> = {};
  let cited = 0;

  for (const { a, text, tokens, entities } of read) {
    const selfAt = selfMentions(text, self, domain, tokens)[0]?.start;
    const mentioned = selfAt !== undefined || entities.some((e) => isSelf(e.name, e.domain));
    const isCited = (a.sources ?? []).some((s) => sameSite(s.domain, domain));
    if (isCited) cited++;

    const found: { idx: number; at: number }[] = [];
    canon.forEach((c, idx) => {
      const at = findMentions(text, c.matcher, tokens)[0]?.start;
      if (at !== undefined) found.push({ idx, at });
      else if (entities.some((e) => findMentions(e.name, c.matcher).length)) found.push({ idx, at: Number.MAX_SAFE_INTEGER });
    });
    found.sort((x, y) => x.at - y.at);

    const position = selfAt === undefined ? null : found.filter((f) => f.at < selfAt).length + 1;
    found.forEach((f, order) => {
      const t = tally[f.idx];
      t.mentions++;
      t.engines.add(a.engine);
      if (f.at !== Number.MAX_SAFE_INTEGER) t.positions.push(order + 1 + (selfAt !== undefined && selfAt < f.at ? 1 : 0));
    });
    if (mentioned) {
      own.mentions++;
      own.engines.add(a.engine);
      if (position !== null) own.positions.push(position);
    }
    analysis[a.i] = { mentioned, cited: isCited, position, named: found.length + (mentioned ? 1 : 0), competitors: found.map((f) => names[f.idx]) };
  }

  const avg = (xs: number[]) => (xs.length ? +(xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(2) : null);
  const voices = own.mentions + tally.reduce((s, t) => s + t.mentions, 0);
  const row = (name: string, you: boolean, t: typeof own): CompetitorRow => ({ name, you, mentions: t.mentions, share: voices ? t.mentions / voices : 0, avgPosition: avg(t.positions), engines: run.engines.filter((e) => t.engines.has(e)) });
  const competitors = [row(run.business.name, true, own), ...tally.map((t, idx) => row(names[idx], false, t)).filter((r) => r.mentions > 0)].sort(
    (x, y) => y.mentions - x.mentions || (x.avgPosition ?? 99) - (y.avgPosition ?? 99) || Number(y.you) - Number(x.you) || x.name.localeCompare(y.name),
  );

  const failed = answers.filter((a) => a.status === "failed").length;
  const metrics: RunMetrics = {
    answered: done.length,
    mentioned: own.mentions,
    failed,
    score: done.length ? own.mentions / done.length : null,
    avgPosition: avg(own.positions),
    byEngine: run.engines.map((engine) => {
      const mine = done.filter((a) => a.engine === engine);
      return { engine, answered: mine.length, mentioned: mine.filter((a) => analysis[a.i]?.mentioned).length };
    }),
  };

  return {
    metrics,
    cited,
    byPrompt: run.prompts.map((_, prompt) => {
      const mine = done.filter((a) => a.prompt === prompt);
      return { prompt, answered: mine.length, mentioned: mine.filter((a) => analysis[a.i]?.mentioned).length };
    }),
    competitors,
    sources: sourceRows(done, domain, run.engines),
    answers: analysis,
  };
}

/** Where the business is named in a piece of text: by name or by its domain written out. */
export function selfMentions(text: string, self: NameMatcher, domain: string, tokens = tokenize(text)): Mention[] {
  return mergeMentions([...findMentions(text, self, tokens), ...findDomain(text, domain)]);
}

function sourceRows(done: AiAnswer[], own: string, engines: EngineId[]): SourceRow[] {
  const byDomain = new Map<string, { answers: Set<number>; engines: Set<EngineId>; pages: Map<string, { title?: string; answers: Set<number> }> }>();
  for (const a of done) {
    for (const s of a.sources ?? ([] as Source[])) {
      if (!s.domain) continue;
      const d = byDomain.get(s.domain) ?? { answers: new Set(), engines: new Set(), pages: new Map() };
      byDomain.set(s.domain, d);
      d.answers.add(a.i);
      d.engines.add(a.engine);
      const page = d.pages.get(s.url) ?? { title: s.title, answers: new Set<number>() };
      d.pages.set(s.url, page);
      page.title ??= s.title;
      page.answers.add(a.i);
    }
  }
  return [...byDomain.entries()]
    .map(([domain, d]) => ({
      domain,
      answers: d.answers.size,
      own: sameSite(domain, own),
      engines: engines.filter((e) => d.engines.has(e)),
      pages: [...d.pages.entries()].map(([url, p]) => ({ url, title: p.title, answers: p.answers.size })).sort((x, y) => y.answers - x.answers).slice(0, 5),
    }))
    .sort((x, y) => y.answers - x.answers || x.domain.localeCompare(y.domain));
}
