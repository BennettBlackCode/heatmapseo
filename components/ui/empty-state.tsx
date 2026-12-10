"use client";

import Link from "next/link";
import { ArrowRight, Check, Plus, X } from "@phosphor-icons/react";
import { btnLg, btnPrimary } from "./controls";

type Action = { label: string; href?: string; onClick?: () => void };

/**
 * A page (or a client's tab) with nothing in it yet. One pattern everywhere:
 * what the page is for in one line, one orange button, and on the right a faded
 * preview of what will show up, built from the same parts as the real page.
 * `small` is for a tab inside a page: same words and button, no preview.
 */
export function EmptyState({ title, text, action, secondary, preview, small = false, children, className = "" }: { title: string; text?: string; action: Action; secondary?: React.ReactNode; preview?: React.ReactNode; small?: boolean; children?: React.ReactNode; className?: string }) {
  const button = (cls: string) => {
    const body = (
      <>
        <Plus weight="bold" className="size-4" /> {action.label}
      </>
    );
    return action.href ? (
      <Link href={action.href} className={cls}>
        {body}
      </Link>
    ) : (
      <button type="button" onClick={action.onClick} className={cls}>
        {body}
      </button>
    );
  };

  if (small)
    return (
      <div className={`flex flex-wrap items-center gap-x-5 gap-y-4 rounded-card border border-border bg-surface p-5 sm:p-7 ${className}`}>
        <div className="mr-auto min-w-0">
          <h2 className="text-[19px] leading-[1.3] font-medium tracking-[-.02em]">{title}</h2>
          {text && <p className="mt-0.5 text-[14.5px] text-fg-subtle">{text}</p>}
        </div>
        {button(`${btnPrimary} !h-10 !px-4 max-sm:w-full`)}
      </div>
    );

  return (
    <div className={`grid overflow-hidden rounded-card border border-border bg-surface nav:grid-cols-[minmax(0,1fr)_minmax(0,400px)] ${className}`}>
      <div className="flex flex-col items-start justify-center px-[22px] py-[26px] nav:px-10 nav:pt-10 nav:pb-[38px]">
        <h2 className="text-[24px] leading-[1.15] font-medium tracking-[-.03em] text-balance nav:text-[28px]">{title}</h2>
        {text && <p className="mt-2.5 max-w-[26em] text-[16px] text-fg-subtle">{text}</p>}
        <div className="mt-6 flex flex-wrap items-center gap-x-[18px] gap-y-2.5 max-sm:w-full">
          {button(`${btnPrimary} ${btnLg} max-sm:w-full`)}
          {secondary}
        </div>
        {children}
      </div>
      {preview && (
        <div aria-hidden className="lined ghost grid min-h-0 content-center gap-[9px] border-t border-border px-[22px] py-5 select-none nav:min-h-[250px] nav:border-t-0 nav:border-l nav:px-7 nav:py-[26px]">
          {preview}
        </div>
      )}
    </div>
  );
}

/** The text link that sits beside an empty state's button. */
export const emptyLink = "inline-flex items-center gap-[5px] text-[14.5px] font-semibold whitespace-nowrap hover:text-accent-strong";

/** A dashed block under the button, for a second way in ("Or add one you already scanned"). */
export function EmptyMore({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-[22px] w-full border-t border-dashed border-dash pt-[18px]">
      <small className="mb-2 block text-small text-fg-subtle">{label}</small>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}
export const emptyChip = "inline-flex h-[30px] max-w-full items-center gap-2 rounded-full border border-dashed border-dash bg-surface pr-[11px] pl-[9px] text-[13px] whitespace-nowrap transition-colors hover:border-accent hover:text-accent-strong disabled:opacity-40";

/* ───────────── Preview parts ───────────── */

const rowBox = "flex items-center gap-2.5 rounded-[10px] border border-line bg-surface px-2.5 py-[7px] text-small";
const RANK = [
  "bg-[var(--rank-s1)] text-[var(--rank-s1-fg)]",
  "bg-[var(--rank-s4)] text-[var(--rank-s4-fg)]",
  "bg-[var(--rank-s5)] text-[var(--rank-s5-fg)]",
  "bg-[var(--rank-s6)] text-[var(--rank-s6-fg)]",
];
/** 0: ranks 1–3, 1: 4–10, 2: 11–15, 3: 16–20. */
const tier = (rank: number) => (rank <= 3 ? 0 : rank <= 10 ? 1 : rank <= 15 ? 2 : 3);

function Mark({ ok }: { ok: boolean | "next" }) {
  if (ok === "next") return <ArrowRight weight="bold" className="size-[15px] shrink-0 text-accent" />;
  return ok ? <Check weight="bold" className="size-[15px] shrink-0 text-good" /> : <X weight="bold" className="size-[15px] shrink-0 text-bad" />;
}

/** A found / missing line: "Yelp … Matches". */
function CheckRow({ ok, label, note }: { ok: boolean | "next"; label: string; note?: string }) {
  return (
    <div className={rowBox}>
      <Mark ok={ok} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {note && <span className="shrink-0 text-fg-subtle">{note}</span>}
    </div>
  );
}

function ScoreRow({ score, label, right }: { score: number; label: string; right?: React.ReactNode }) {
  const c = 2 * Math.PI * 19;
  return (
    <div className="flex items-center gap-3.5 rounded-[10px] border border-line bg-surface px-3 py-2.5">
      <svg viewBox="0 0 46 46" className="size-[46px] shrink-0 fill-none" strokeWidth="5">
        <circle cx="23" cy="23" r="19" className="stroke-track" />
        <circle cx="23" cy="23" r="19" className="stroke-accent" strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 23 23)" />
      </svg>
      <div className="min-w-0 flex-1">
        <b className="block font-head text-[24px] leading-none font-medium tracking-[-.03em]">{score}</b>
        <small className="block text-caption text-fg-subtle">{label}</small>
      </div>
      {right}
    </div>
  );
}

/** A made-up scan: rank grows with distance from one strong spot, plus a little fixed noise. */
function heat(n: number, o: { seed: number; base: number; slope: number; cx: number; cy: number }) {
  let s = o.seed >>> 0;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const cx = o.cx * (n - 1);
  const cy = o.cy * (n - 1);
  return Array.from({ length: n * n }, (_, i) => {
    const d = Math.hypot((i % n) - cx, Math.floor(i / n) - cy) * (6 / (n - 1));
    return Math.max(1, Math.round(o.base + o.slope * d * d + (rnd() - 0.5) * 2.5));
  });
}

function HeatDots({ n, ranks, gap, className = "" }: { n: number; ranks: number[]; gap: number; className?: string }) {
  return (
    <div className={`grid aspect-square ${className}`} style={{ gridTemplateColumns: `repeat(${n}, 1fr)`, gap }}>
      {ranks.map((r, i) => (
        <i key={i} className={`aspect-square rounded-full ${r > 20 ? "bg-track" : RANK[tier(r)].split(" ")[0]}`} />
      ))}
    </div>
  );
}

/* ───────────── The previews, one per page ───────────── */

const CLIENTS: [string, string, number][] = [
  ["RC", "Rose City Plumbing", 2.9],
  ["HC", "Hill Country HVAC", 8.9],
  ["MH", "Mile High Dental Studio", 4.2],
  ["DA", "Desert Air Heating & Cooling", 10.5],
];
export function ClientsPreview() {
  return (
    <>
      {CLIENTS.map(([initials, name, rank]) => (
        <div key={name} className={rowBox}>
          <span className="grid size-6 shrink-0 place-items-center rounded-[7px] bg-inverse font-head text-[10px] leading-none font-semibold text-inverse-fg">{initials}</span>
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <span className={`shrink-0 rounded-full px-2 font-mono text-[12px] leading-[22px] ${RANK[tier(rank)]}`}>{rank.toFixed(1)}</span>
        </div>
      ))}
    </>
  );
}

const SCAN = heat(7, { seed: 21, base: 1, slope: 0.55, cx: 0.55, cy: 0.45 });
export function ScanPreview() {
  return <HeatDots n={7} ranks={SCAN} gap={5} className="mx-auto w-[190px]" />;
}

const PROSPECT = heat(5, { seed: 5, base: 2, slope: 1.4, cx: 0.4, cy: 0.5 });
export function ProspectPreview() {
  return (
    <>
      <ScoreRow score={38} label="Local visibility score" right={<HeatDots n={5} ranks={PROSPECT} gap={2} className="size-[46px] shrink-0 rounded-[10px] bg-map-land p-[5px]" />} />
      <CheckRow ok={false} label="3 competitors rank above them" />
      <CheckRow ok={false} label="Not found on 41% of the map" />
      <CheckRow ok="next" label="Shared as a link with your logo" />
    </>
  );
}

export function AuditPreview() {
  return (
    <>
      <ScoreRow score={72} label="Profile score, out of 100" />
      <CheckRow ok label="Main category matches the top 3" />
      <CheckRow ok={false} label="No photos added in 90 days" />
      <CheckRow ok={false} label="Services list is empty" />
    </>
  );
}

export function CitationsPreview() {
  return (
    <>
      <CheckRow ok label="Yelp" note="Matches" />
      <CheckRow ok label="Bing Places" note="Matches" />
      <CheckRow ok={false} label="Apple Maps" note="Missing" />
      <CheckRow ok={false} label="Yellow Pages" note="Wrong phone" />
    </>
  );
}

const REVIEWS: [string, number][] = [
  ["Rose City Plumbing", 12],
  ["Mr. Rooter of Portland", 26],
  ["Apollo Drain & Rooter", 19],
  ["Meticulous Plumbing", 8],
];
export function ReviewsPreview() {
  return (
    <>
      {REVIEWS.map(([name, perMonth], i) => (
        <div key={name} className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 text-[13px]">
          <span className="truncate">{name}</span>
          <em className="font-mono text-[12px] leading-[1.5] not-italic">{perMonth}/mo</em>
          <i className={`col-span-full block h-[7px] rounded-full ${i === 0 ? "bg-accent" : "bg-track"}`} style={{ width: `${(perMonth / 26) * 100}%` }} />
        </div>
      ))}
    </>
  );
}

export function AiPreview() {
  return (
    <>
      <div className="rounded-[10px] border border-line bg-surface px-3 py-[9px] text-small">Who is the best plumber in Portland?</div>
      <CheckRow ok label="ChatGPT" note="Named 2nd" />
      <CheckRow ok label="Claude" note="Named 1st" />
      <CheckRow ok={false} label="Gemini" note="Not named" />
    </>
  );
}
