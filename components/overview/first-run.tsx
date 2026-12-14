"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowRight, MagnifyingGlass } from "@phosphor-icons/react";
import { useWorkspace } from "@/components/account/workspace";
import { Icon } from "@/components/icon";
import { btnLg, btnPrimary, focusRing } from "@/components/ui/controls";
import { demoScan } from "@/lib/geogrid/demo";
import { rank1 } from "@/lib/geogrid/format";
import { PRO_PRICE } from "@/lib/server/entitlements";
import { scanMetrics } from "@/tools/geogrid/grid";
import { rankColors } from "@/tools/geogrid/scale";
import { tools } from "@/tools/registry";
import { ArrowLink, Badge, card, RankLegend, Thumb } from "./parts";
import { ScanMap } from "./scan-map";

/** What each other tool does, in one short line. */
const TOOL_LINE: Record<string, string> = {
  "gbp-audit": "Score a profile and get a list of fixes.",
  citations: "Find missing or wrong listings.",
  reviews: "Compare reviews with competitors.",
  "ai-visibility": "See if ChatGPT names the business.",
  prospects: "Make a report that wins a new client.",
};
const TOOL_ORDER = ["gbp-audit", "citations", "reviews", "ai-visibility", "prospects"];

const AT = "2026-11-30T16:04:00Z";
/** Built-in sample scans, drawn in memory: the previews on this page. Nothing is stored. */
function samples() {
  const sample = (id: string, keyword: string, size: number, spacing: number, businessId = "mock:austin-plumbing") => demoScan({ id, businessId, keyword, size, spacing, at: AT });
  return { hero: sample("sample-hero", "plumber near me", 7, 1.5), rows: [sample("sample-a", "plumber near me", 5, 2), sample("sample-b", "emergency plumber", 5, 4)], other: sample("sample-c", "ac repair", 5, 1, "mock:hill-country-hvac").business };
}

const miniRow = "flex items-center gap-2.5 rounded-[10px] border border-line bg-surface px-2.5 py-[7px] text-small";
const softPill = "rounded-full bg-accent-soft px-2 py-px text-xs font-semibold whitespace-nowrap text-accent-strong";
const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

function Step({ n, when, title, now = false, children, line }: { n: number; when: string; title: string; now?: boolean; line: string; children: React.ReactNode }) {
  return (
    <div className={`${card} flex flex-col gap-3.5 px-[22px] pt-5 pb-[22px]`}>
      <div className={`flex items-center gap-2.5 text-small ${now ? "text-accent-strong" : "text-fg-subtle"}`}>
        <i className={`grid size-6 place-items-center rounded-full font-mono text-xs font-medium not-italic ${now ? "bg-accent text-accent-fg" : "bg-chip text-fg-muted"}`}>{n}</i>
        {when}
      </div>
      <div>
        <h3 className="text-[19px] font-medium">{title}</h3>
        <p className="mt-1 text-nav text-fg-muted">{line}</p>
      </div>
      <div className="lined ghost mt-auto grid min-h-[104px] content-center gap-2 rounded-inset border border-line p-3" aria-hidden>
        {children}
      </div>
    </div>
  );
}

/**
 * The Overview of a workspace with no scans: one field to start the first
 * scan, then what comes after it. The field opens scan setup with the business
 * search already running.
 */
export function FirstRun() {
  const router = useRouter();
  const ws = useWorkspace();
  const [name, setName] = useState("");
  const { hero, rows, other } = useMemo(() => samples(), []);
  const left = ws?.plan === "free" ? ws.scansLeft : null;
  // A self-host has no checkout, so its link to /upgrade names no price.
  const getPro = ws?.billing === false ? "See what Pro adds" : `Get Pro, ${PRO_PRICE}`;
  const city = hero.business.address.split(",")[1]?.trim();

  const start = (e: React.FormEvent) => {
    e.preventDefault();
    const q = name.trim();
    router.push(q ? `/tools/geogrid/new?q=${encodeURIComponent(q)}` : "/tools/geogrid/new");
  };

  return (
    <>
      <section className={`${card} grid overflow-hidden !rounded-[24px] nav:grid-cols-[minmax(0,1fr)_minmax(0,460px)]`}>
        <div className="flex flex-col justify-center px-[22px] py-7 nav:px-12 nav:pt-12 nav:pb-11">
          <h2 className="max-w-[10em] text-[34px] leading-[1.08] font-medium tracking-[-.03em] text-balance nav:text-[44px]">Run your first scan</h2>
          <p className="mt-3.5 max-w-[27em] text-[17px] leading-[1.5] text-fg-muted">Pick a business and a keyword. You get a map of its Google Maps rank, block by block.</p>
          <form onSubmit={start} className="mt-7 flex max-w-[520px] gap-2 rounded-[14px] border border-border-strong bg-surface p-2 shadow-card transition-[border-color,box-shadow] focus-within:border-accent focus-within:shadow-[0_0_0_4px_var(--accent-soft)] max-sm:flex-col sm:p-1.5">
            <label className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 text-fg-subtle">
              <MagnifyingGlass weight="bold" className="size-[18px] shrink-0" />
              <input value={name} onChange={(e) => setName(e.target.value)} type="text" placeholder="Business name or Maps link" aria-label="Business name or Google Maps link" className="h-11 min-w-0 flex-1 bg-transparent text-[16px] text-fg outline-none placeholder:text-fg-subtle" />
            </label>
            <button type="submit" className={`${btnPrimary} ${btnLg}`}>
              Start scan <ArrowRight weight="bold" className="size-4" />
            </button>
          </form>
          <p className="mt-3.5 text-body font-semibold">
            {left === 0 ? (
              <>
                No free scans left.{" "}
                <Link href="/upgrade" className={`rounded-sm text-accent-strong underline underline-offset-2 ${focusRing}`}>
                  {getPro}
                </Link>
              </>
            ) : left ? (
              <>
                <span className="font-mono">{left}</span> free scan{left === 1 ? "" : "s"}. No card needed. Takes about a minute.
              </>
            ) : (
              "Takes about a minute."
            )}
          </p>
        </div>
        <div className="lined flex flex-col justify-center gap-3.5 border-t border-border p-[18px] nav:border-t-0 nav:border-l nav:p-7">
          <Badge tone="steady" dot={false} className="self-start">
            Sample scan
          </Badge>
          <ScanMap scan={hero} />
          <div className="text-small text-fg-muted">
            <b className="font-semibold text-fg">{hero.business.name}</b> for “{hero.keyword}”{city && ` in ${city}`}
          </div>
          <RankLegend />
        </div>
      </section>

      <div className="mt-4 grid gap-4 nav:grid-cols-3">
        <Step n={1} when="Now" now title="Scan a business" line="See where it ranks and where it does not show up.">
          {rows.map((s) => {
            const avg = scanMetrics(s).avgRank;
            const c = avg === null ? null : rankColors(Math.round(avg));
            return (
              <div key={s.id} className={miniRow}>
                <Thumb scan={s} className="size-7 !rounded-md p-[3px]" />
                <span className="truncate">{s.keyword}</span>
                <span className="flex-1" />
                <span className="rounded-full px-2 font-mono text-xs leading-[22px] font-medium" style={c ? { background: c.bg, color: c.fg } : undefined}>
                  {rank1(avg)}
                </span>
              </div>
            );
          })}
        </Step>
        <Step n={2} when="Next" title="Save it as a client" line="Keep its scans, audits and reviews in one place.">
          {([[hero.business.name, "improving", "Improving"], [other.name, "dropping", "Dropping"]] as const).map(([biz, tone, label]) => (
            <div key={biz} className={miniRow}>
              <span className="grid size-6 shrink-0 place-items-center rounded-[7px] bg-inverse text-[10px] leading-none font-semibold text-inverse-fg">{initials(biz)}</span>
              <span className="truncate">{biz}</span>
              <span className="flex-1" />
              <Badge tone={tone}>{label}</Badge>
            </div>
          ))}
        </Step>
        <Step n={3} when="Then" title="Set it to repeat" line="We scan again each week. This page shows what changed.">
          {rows.map((s, i) => (
            <div key={s.id} className={miniRow}>
              <span className="truncate">{s.keyword}</span>
              <span className="flex-1" />
              <span className={softPill}>{i ? "Monthly" : "Weekly"}</span>
            </div>
          ))}
        </Step>
      </div>

      <div className="mt-9 mb-4 flex items-end justify-between gap-4 nav:mt-11">
        <h2 className="text-h2 font-medium">More tools</h2>
        {ws?.plan === "free" && <ArrowLink href="/upgrade">{getPro}</ArrowLink>}
      </div>
      <div className="grid grid-cols-2 gap-3 md:max-[1179px]:grid-cols-3 min-[1180px]:grid-cols-5">
        {TOOL_ORDER.flatMap((id) => tools.filter((t) => t.id === id)).map((t) => (
          <Link key={t.id} href={`/tools/${t.id}`} className={`${card} flex flex-col gap-1.5 p-4 transition-[border-color,box-shadow] hover:border-border-strong hover:shadow-card ${focusRing}`}>
            <Icon name={t.icon} weight="regular" className="mb-1 size-[18px] text-accent" />
            <b className="font-head text-[16px] font-medium">{t.name}</b>
            <p className="text-small leading-[1.4] text-fg-muted">{TOOL_LINE[t.id] ?? t.description}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
