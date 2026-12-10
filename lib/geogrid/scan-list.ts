/**
 * The Scans page's list: rows, filters, sorts, paging and how they sit in the URL.
 *
 * Pure (relative imports only): the browser and the tests share it.
 */
import { gridLabel, scanMetrics, type Metrics } from "../../tools/geogrid/grid";
import { sourceOf } from "../../tools/geogrid/scan";
import type { Scan, ScanSchedule } from "../../tools/geogrid/types";

export type ListView = "latest" | "every";
export type ChangeKind = "improved" | "dropped" | "same" | "first" | "none";
export type SortKey = "keyword" | "client" | "avg" | "change" | "top3" | "vis" | "date" | "n";
export type SortDir = "asc" | "desc";
export type FilterKey = "change" | "date" | "grid" | "source" | "repeat" | "status";

/** One row of the table: a scan with what the list needs worked out once. */
export interface ScanRow {
  scan: Scan;
  /** Same business + keyword + source, oldest first. */
  history: Scan[];
  /** 1-based place of `scan` in `history`. */
  idx: number;
  m: Metrics;
  /** Avg rank change since the scan before; positive is better. Null for the first scan, a running one, or no rank. */
  change: number | null;
  kind: ChangeKind;
  schedule?: ScanSchedule;
  grid: string;
  time: number;
}

/** "Latest per keyword" groups on this: one row per business + keyword + source. */
export const groupKey = (s: Scan) => `${s.business.id}|${s.keyword}|${sourceOf(s)}`;

/** Every scan as a row. `scans` come newest first, and so do the rows. */
export function buildRows(scans: Scan[], scheduleOf: (s: Scan) => ScanSchedule | undefined): ScanRow[] {
  const groups = new Map<string, Scan[]>();
  for (const s of scans) {
    const k = groupKey(s);
    const g = groups.get(k);
    if (g) g.push(s);
    else groups.set(k, [s]);
  }
  const metrics = new Map<string, Metrics>();
  const mOf = (s: Scan) => {
    let m = metrics.get(s.id);
    if (!m) metrics.set(s.id, (m = scanMetrics(s)));
    return m;
  };
  const hist = new Map<string, Scan[]>();
  for (const [k, g] of groups) hist.set(k, [...g].sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
  return scans.map((scan) => {
    const history = hist.get(groupKey(scan))!;
    const i = history.indexOf(scan);
    const m = mOf(scan);
    const before = i > 0 ? mOf(history[i - 1]) : null;
    const running = scan.status === "running";
    const change = running || !before || m.avgRank == null || before.avgRank == null ? null : before.avgRank - m.avgRank;
    const kind: ChangeKind = running ? "none" : !before ? "first" : change == null ? "same" : change >= 0.05 ? "improved" : change <= -0.05 ? "dropped" : "same";
    return { scan, history, idx: i + 1, m, change, kind, schedule: scheduleOf(scan), grid: gridLabel(scan.grid), time: Date.parse(scan.createdAt) };
  });
}

/** The newest row of each group, newest first. */
export function latestRows(rows: ScanRow[]) {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const k = groupKey(r.scan);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export interface FilterDef {
  label: string;
  /** The "nothing picked" choice of a menu. */
  any?: string;
  single?: boolean;
  mono?: boolean;
  opts: [string, string][];
}

export const FILTERS: Record<Exclude<FilterKey, "grid">, FilterDef> = {
  change: { label: "Change", any: "Any change", opts: [["improved", "Improved"], ["dropped", "Dropped"], ["same", "No change"], ["first", "First scan"]] },
  date: { label: "Date", any: "All time", single: true, opts: [["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"]] },
  source: { label: "Source", opts: [["maps", "Google Maps"], ["pack", "Local Pack"]] },
  repeat: { label: "Repeat", opts: [["yes", "Repeating"], ["no", "One-off"]] },
  status: { label: "Status", opts: [["complete", "Done"], ["running", "Running"], ["partial", "Incomplete"]] },
};
export const FILTER_KEYS: FilterKey[] = ["change", "date", "grid", "source", "repeat", "status"];
/** The filters in the "More filters" popover. */
export const MORE_KEYS: FilterKey[] = ["grid", "source", "repeat", "status"];

/** Grid sizes the scans use: squares first, then circles, small to big. */
export function gridFilter(rows: ScanRow[]): FilterDef {
  const seen = new Map<string, Scan["grid"]>();
  for (const r of rows) if (!seen.has(r.grid)) seen.set(r.grid, r.scan.grid);
  const opts = [...seen].sort(([, a], [, b]) => (a.shape === b.shape ? a.size - b.size : a.shape === "square" ? -1 : 1)).map(([k]): [string, string] => [k, k]);
  return { label: "Grid size", mono: true, opts };
}

export interface ListState {
  view: ListView;
  q: string;
  clients: string[];
  f: Record<FilterKey, string[]>;
  sort: { key: SortKey; dir: SortDir };
  page: number;
  per: number;
}

export const PER_PAGE = [25, 50, 100];
export const DEFAULT_SORT = { key: "date", dir: "desc" } as const;
export const emptyFilters = (): Record<FilterKey, string[]> => ({ change: [], date: [], grid: [], source: [], repeat: [], status: [] });

/** The 8 sorts of the Sort menu. Column headers can make the other directions too. */
export const SORTS: { key: SortKey; dir: SortDir; label: string }[] = [
  { key: "date", dir: "desc", label: "Newest" },
  { key: "date", dir: "asc", label: "Oldest" },
  { key: "avg", dir: "asc", label: "Avg rank, best first" },
  { key: "avg", dir: "desc", label: "Avg rank, worst first" },
  { key: "change", dir: "asc", label: "Biggest drop" },
  { key: "change", dir: "desc", label: "Biggest gain" },
  { key: "client", dir: "asc", label: "Client A to Z" },
  { key: "keyword", dir: "asc", label: "Keyword A to Z" },
];

const SORT_NAME: Record<SortKey, string> = { keyword: "Keyword", client: "Client", avg: "Avg rank", change: "Change", top3: "Top 3", vis: "Visibility", date: "Date", n: "Scans" };
/** The direction a column header sorts in when first clicked. */
export const FIRST_DIR: Record<SortKey, SortDir> = { keyword: "asc", client: "asc", avg: "asc", change: "desc", top3: "desc", vis: "desc", date: "desc", n: "desc" };

export function sortLabel({ key, dir }: ListState["sort"]) {
  const hit = SORTS.find((o) => o.key === key && o.dir === dir);
  if (hit) return hit.label;
  return `${SORT_NAME[key]}, ${key === "client" || key === "keyword" ? "Z to A" : dir === "asc" ? "low to high" : "high to low"}`;
}

const DAY = 864e5;

/** Rows that pass the search, the client picks and every filter. */
export function filterRows(rows: ScanRow[], s: ListState, now: number) {
  const q = s.q.trim().toLowerCase();
  const has = (k: FilterKey, v: string) => !s.f[k].length || s.f[k].includes(v);
  const since = s.f.date.length ? now - Number(s.f.date[0]) * DAY : -Infinity;
  const clients = new Set(s.clients);
  return rows.filter(
    (r) =>
      (!q || r.scan.keyword.toLowerCase().includes(q)) &&
      (!clients.size || clients.has(r.scan.business.id)) &&
      has("change", r.kind) &&
      r.time >= since &&
      has("grid", r.grid) &&
      has("source", sourceOf(r.scan)) &&
      has("repeat", r.schedule ? "yes" : "no") &&
      has("status", r.scan.status),
  );
}

const valueOf = (r: ScanRow, k: SortKey): string | number | null => {
  switch (k) {
    case "keyword":
      return r.scan.keyword.toLowerCase();
    case "client":
      return r.scan.business.name.toLowerCase();
    case "avg":
      return r.m.n ? r.m.avgRank : null;
    case "change":
      return r.change;
    case "top3":
      return r.m.n ? r.m.solv : null;
    case "vis":
      return r.m.n ? r.m.visibility : null;
    case "date":
      return r.time;
    case "n":
      return r.history.length;
  }
};

/** Sorted copy. Rows with no value always go last; ties go newest first. */
export function sortRows(rows: ScanRow[], { key, dir }: ListState["sort"]) {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = valueOf(a, key);
    const y = valueOf(b, key);
    if (x == null || y == null) return x != null ? -1 : y != null ? 1 : b.time - a.time;
    const d = typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number);
    return d ? d * sign : b.time - a.time;
  });
}

/** How many pages, and the page actually shown (a stale page number from the URL is pulled back in range). */
export function pageOf(total: number, page: number, per: number) {
  const pages = Math.max(1, Math.ceil(total / per));
  const p = Math.min(Math.max(1, page), pages);
  return { pages, page: p, from: (p - 1) * per, to: Math.min(total, p * per) };
}

/** Page buttons to show: first, last, and the current page's neighbours. `0` is a gap. */
export function pageButtons(page: number, pages: number) {
  const out: number[] = [];
  let last = 0;
  for (let p = 1; p <= pages; p++) {
    if (p !== 1 && p !== pages && Math.abs(p - page) > 1) continue;
    if (p - last > 1) out.push(0);
    out.push(p);
    last = p;
  }
  return out;
}

const SORT_KEYS = Object.keys(SORT_NAME) as SortKey[];
const list = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);

/** The list's state from the page's query string. Unknown values are dropped. */
export function parseListState(params: URLSearchParams): ListState {
  const f = emptyFilters();
  for (const k of FILTER_KEYS) {
    const vals = list(params.get(k));
    const def = k === "grid" ? null : FILTERS[k];
    f[k] = def ? vals.filter((v) => def.opts.some((o) => o[0] === v)).slice(0, def.single ? 1 : undefined) : vals;
  }
  const [key, dir] = (params.get("sort") ?? "").split("-");
  const per = Number(params.get("per"));
  return {
    view: params.get("view") === "every" ? "every" : "latest",
    q: params.get("q") ?? "",
    clients: list(params.get("client")),
    f,
    sort: SORT_KEYS.includes(key as SortKey) && (dir === "asc" || dir === "desc") ? { key: key as SortKey, dir } : { ...DEFAULT_SORT },
    page: Math.max(1, Math.floor(Number(params.get("page"))) || 1),
    per: PER_PAGE.includes(per) ? per : 50,
  };
}

/** The query string for a state, leaving out defaults so a plain list has a plain URL. */
export function listQuery(s: ListState) {
  const p = new URLSearchParams();
  if (s.q.trim()) p.set("q", s.q.trim());
  if (s.clients.length) p.set("client", s.clients.join(","));
  for (const k of FILTER_KEYS) if (s.f[k].length) p.set(k, s.f[k].join(","));
  if (s.view !== "latest") p.set("view", s.view);
  if (s.sort.key !== DEFAULT_SORT.key || s.sort.dir !== DEFAULT_SORT.dir) p.set("sort", `${s.sort.key}-${s.sort.dir}`);
  if (s.per !== 50) p.set("per", String(s.per));
  if (s.page > 1) p.set("page", String(s.page));
  return p.toString();
}
