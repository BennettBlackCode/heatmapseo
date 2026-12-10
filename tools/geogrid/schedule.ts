import type { RepeatRule, RepeatUnit, Schedule } from "./types";

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** A sensible first rule: weekly, starting tomorrow at 9 AM. */
export function defaultRule(now = new Date()): RepeatRule {
  const t = new Date(now);
  t.setDate(t.getDate() + 1);
  return { every: 1, unit: "week", start: isoDay(t), time: "09:00" };
}

/** The rule behind any stored schedule, or null for a one-off scan. */
export function ruleOf(s: Schedule, createdAt?: string): RepeatRule | null {
  if (s === "once") return null;
  if (typeof s === "object") return s;
  const base = defaultRule(createdAt ? new Date(createdAt) : undefined);
  return s === "weekly" ? base : { ...base, unit: "month" };
}

const PER_MONTH: Record<RepeatUnit, number> = { day: 30.44, week: 4.35, month: 1 };
export const runsPerMonth = (r: RepeatRule | null) => (r ? PER_MONTH[r.unit] / Math.max(1, r.every) : 0);

/** "Every week", "Every 2 weeks". */
export function repeatLabel(r: RepeatRule) {
  const n = Math.max(1, r.every);
  return n === 1 ? `Every ${r.unit}` : `Every ${n} ${r.unit}s`;
}

export function isRepeatRule(v: unknown): v is RepeatRule {
  const r = v as Partial<RepeatRule> | null;
  return !!r && typeof r === "object" && Number.isInteger(r.every) && r.every! >= 1 && r.every! <= 366 && (r.unit === "day" || r.unit === "week" || r.unit === "month") && /^\d{4}-\d{2}-\d{2}$/.test(r.start ?? "") && /^\d{2}:\d{2}$/.test(r.time ?? "");
}

/**
 * Run `n` (0 = the first) as a wall-clock time, encoded as if it were UTC so the
 * calendar maths never touches a time zone. Months clamp to the last day, so the
 * 31st becomes the 30th in a short month.
 */
function wallAt(r: RepeatRule, n: number) {
  const [y, m, d] = r.start.split("-").map(Number);
  const [hh, mm] = r.time.split(":").map(Number);
  const step = Math.max(1, r.every) * n;
  if (r.unit === "month") {
    const last = new Date(Date.UTC(y, m - 1 + step + 1, 0)).getUTCDate();
    return Date.UTC(y, m - 1 + step, Math.min(d, last), hh, mm);
  }
  return Date.UTC(y, m - 1, d + step * (r.unit === "week" ? 7 : 1), hh, mm);
}

/** The date of run `n` in this device's time zone (what the setup form shows). */
export function runAt(r: RepeatRule, n: number) {
  const w = new Date(wallAt(r, n));
  return new Date(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate(), w.getUTCHours(), w.getUTCMinutes());
}

/** The next `count` runs from now on. */
export function nextRuns(r: RepeatRule, count = 3, now = new Date()) {
  const out: Date[] = [];
  for (let n = 0; out.length < count && n < 5000; n++) {
    const t = runAt(r, n);
    if (t > now) out.push(t);
  }
  return out;
}

/* ───────────── Time zones: what the server uses, since it runs in UTC ───────────── */

const zoneFmt = new Map<string, Intl.DateTimeFormat>();

export function isTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** This device's IANA zone, e.g. "America/Chicago". */
export const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** How far `tz` is ahead of UTC at instant `t`, in ms. */
function zoneOffset(t: number, tz: string) {
  let fmt = zoneFmt.get(tz);
  if (!fmt) zoneFmt.set(tz, (fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })));
  const p: Record<string, number> = {};
  for (const part of fmt.formatToParts(new Date(t))) if (part.type !== "literal") p[part.type] = Number(part.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}

/** Run `n` as a real instant (ms since epoch), reading the rule's date and time in `tz`. Follows daylight saving. */
export function runAtIn(r: RepeatRule, n: number, tz: string) {
  const wall = wallAt(r, n);
  // Two passes settle the offset on either side of a daylight-saving change.
  const guess = wall - zoneOffset(wall, tz);
  return wall - zoneOffset(guess, tz);
}

const DAY = 86_400_000;

/** The first run strictly after `after` (ms), as ms since epoch. */
export function nextRunAfter(r: RepeatRule, tz: string, after: number) {
  const first = runAtIn(r, 0, tz);
  if (first > after) return first;
  // Jump close using the longest a step can be, then walk the last few.
  const longest = Math.max(1, r.every) * (r.unit === "month" ? 31 : r.unit === "week" ? 7 : 1) * DAY + DAY;
  let n = Math.max(0, Math.floor((after - first) / longest) - 1);
  let t = runAtIn(r, n, tz);
  for (let guard = 0; t <= after && guard < 10_000; guard++) t = runAtIn(r, ++n, tz);
  return t;
}
