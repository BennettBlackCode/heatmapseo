/**
 * Turns a citation run into its report: the score, the counts, a bar per field
 * and the changes since the run before. Pure and deterministic, so the server
 * stores the score with it and the browser, the share page and the MCP tools
 * all read the same numbers.
 *
 * Score: each directory that could be checked has a weight. A listing with
 * every known detail right earns all of it; one with a wrong or missing detail
 * earns half plus a share for the details that are right; no listing earns
 * nothing. "Can't check" directories and unknown details count for nothing
 * either way, so the score never punishes what we couldn't see.
 */
import { DIRECTORY } from "./directories";
import { FIELDS, type CitationRun, type CitationSummary, type Field, type Listing } from "./types";

/** good: listed and right · fix: listed with a wrong or missing detail · missing: not listed · unchecked: can't check · pending: not done yet. */
export type Verdict = "good" | "fix" | "missing" | "unchecked" | "pending";

export function verdictOf(l: Listing): Verdict {
  if (l.status === "found") return l.fields && FIELDS.some((f) => l.fields![f].state === "wrong" || l.fields![f].state === "missing") ? "fix" : l.fields ? "good" : "pending";
  if (l.status === "missing") return "missing";
  if (l.status === "pending") return "pending";
  return "unchecked";
}

export interface FieldBar {
  field: Field;
  ok: number;
  wrong: number;
  missing: number;
  unknown: number;
}

export interface Change {
  dir: string;
  kind: "fixed" | "new" | "broke" | "lost";
  /** The fields that got fixed or broke. */
  fields?: Field[];
}

export interface Report {
  score: number;
  live: number;
  good: number;
  toFix: number;
  missing: number;
  unchecked: number;
  /** Directories that could be checked (live + not listed). */
  checked: number;
  fields: FieldBar[];
  /** Listing details read from the page vs only from Google's snippet. */
  fromPage: number;
  fromSnippet: number;
}

const weightOf = (dir: string) => DIRECTORY[dir]?.weight ?? 1;
const bad = (s: string | undefined) => s === "wrong" || s === "missing";

export function buildReport(run: Pick<CitationRun, "listings">): Report {
  let earned = 0;
  let possible = 0;
  const counts = { good: 0, fix: 0, missing: 0, unchecked: 0, pending: 0 };
  const bars = FIELDS.map((field): FieldBar => ({ field, ok: 0, wrong: 0, missing: 0, unknown: 0 }));
  let fromPage = 0;
  let fromSnippet = 0;

  for (const l of run.listings) {
    const v = verdictOf(l);
    counts[v]++;
    if (v === "unchecked" || v === "pending") continue;
    const w = weightOf(l.dir);
    possible += w;
    if (v === "missing" || !l.fields) continue;
    const known = FIELDS.filter((f) => l.fields![f].state !== "unknown");
    const right = known.filter((f) => l.fields![f].state === "ok").length;
    earned += v === "good" ? w : w * (0.5 + (known.length ? (0.5 * right) / known.length : 0));
    FIELDS.forEach((f, i) => {
      const s = l.fields![f];
      bars[i][s.state]++;
      if (s.from === "page") fromPage++;
      else if (s.from === "snippet") fromSnippet++;
    });
  }

  return {
    score: possible ? Math.round((earned / possible) * 100) : 0,
    live: counts.good + counts.fix,
    good: counts.good,
    toFix: counts.fix,
    missing: counts.missing,
    unchecked: counts.unchecked,
    checked: counts.good + counts.fix + counts.missing,
    fields: bars,
    fromPage,
    fromSnippet,
  };
}

/**
 * What changed since an earlier run of the same business: listings fixed or
 * newly found, and ones that broke or disappeared. Directories only one of the
 * runs could check are left out.
 */
export function compareRuns(before: Pick<CitationRun, "listings">, now: Pick<CitationRun, "listings">): Change[] {
  const out: Change[] = [];
  const prev = new Map(before.listings.map((l) => [l.dir, l]));
  for (const l of now.listings) {
    const p = prev.get(l.dir);
    if (!p) continue;
    const a = verdictOf(p);
    const b = verdictOf(l);
    if (a === "pending" || b === "pending" || a === "unchecked" || b === "unchecked") continue;
    if (a === "missing" && b !== "missing") out.push({ dir: l.dir, kind: "new" });
    else if (a !== "missing" && b === "missing") out.push({ dir: l.dir, kind: "lost" });
    else if (a !== "missing" && b !== "missing") {
      const fixed = FIELDS.filter((f) => bad(p.fields?.[f].state) && l.fields?.[f].state === "ok");
      const broke = FIELDS.filter((f) => p.fields?.[f].state === "ok" && bad(l.fields?.[f].state));
      if (fixed.length) out.push({ dir: l.dir, kind: "fixed", fields: fixed });
      if (broke.length) out.push({ dir: l.dir, kind: "broke", fields: broke });
    }
  }
  const order = { fixed: 0, new: 1, broke: 2, lost: 3 };
  return out.sort((x, y) => order[x.kind] - order[y.kind] || weightOf(y.dir) - weightOf(x.dir));
}

export function toSummary(run: CitationRun): CitationSummary {
  const r = buildReport(run);
  return { id: run.id, createdAt: run.createdAt, provider: run.provider, business: run.business, status: run.status, score: r.score, live: r.live, checked: r.checked, toFix: r.toFix, missing: r.missing, cost: run.cost };
}

export const FIELD_LABEL: Record<Field, string> = { name: "Name", address: "Address", phone: "Phone", website: "Website" };
export const FIELD_LETTER: Record<Field, string> = { name: "N", address: "A", phone: "P", website: "W" };
