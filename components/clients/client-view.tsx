"use client";

import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import { useMemo, useState } from "react";
import { ArrowSquareOut, CaretRight, CircleNotch, Gear, GridNine, IdentificationCard, ListChecks, Plus, Sparkle, Star, UsersThree } from "@phosphor-icons/react";
import { MiniHeatmap } from "@/components/geogrid/rank-pin";
import { RepeatChip, RepeatMark } from "@/components/geogrid/repeat-chip";
import { ClientCitations } from "@/components/citations/client-tab";
import { ScoreRing } from "@/components/gbp-audit/report";
import { focusRing, SegmentedControl } from "@/components/ui/controls";
import { Popover } from "@/components/ui/popover";
import { Bone, Loading, PanelSkeleton } from "@/components/ui/skeleton";
import { InfoTip } from "@/components/ui/tooltip";
import { useRuns } from "@/lib/ai-visibility/client";
import { clientPortfolio, rankChange, type ClientPortfolio, type KeywordTrack } from "@/lib/clients/portfolio";
import { usePortal } from "@/lib/clients/portal-client";
import { useClients } from "@/lib/clients/store";
import { useAudits } from "@/lib/gbp-audit/store";
import { fmtDate, fmtDateYear } from "@/lib/geogrid/format";
import { useScans } from "@/lib/geogrid/hooks";
import { useSchedules } from "@/lib/geogrid/schedules";
import { ENGINES } from "@/tools/ai-visibility/engines";
import type { ScanSchedule } from "@/tools/geogrid/types";
import { ClientSettings } from "./client-settings";
import { Avatar, btnGhost, btnPrimary, card, Change, Crumb, Sparkline, Tag } from "./parts";

export type Tab = "heatmaps" | "ai" | "audits" | "citations" | "settings";

const row = `flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-hover sm:gap-[18px] sm:px-5 ${focusRing}`;
const menuItem = `flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-small font-medium hover:bg-hover ${focusRing}`;
const pctOf = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v * 100)}%`);

/* ───────────── Header ───────────── */

function NewMenu({ id }: { id: string }) {
  const q = `?business=${encodeURIComponent(id)}`;
  return (
    <Popover
      align="end"
      panelClassName="w-[200px] p-1.5"
      trigger={(props) => (
        <button type="button" {...props} className={btnGhost}>
          <Plus weight="bold" className="size-4" /> New
        </button>
      )}
    >
      <Link href={`/tools/geogrid/new${q}`} className={menuItem}>
        <GridNine weight="fill" className="size-4" /> New scan
      </Link>
      <Link href={`/tools/ai-visibility/new${q}`} className={menuItem}>
        <Sparkle weight="fill" className="size-4" /> New check
      </Link>
      <Link href={`/tools/gbp-audit/new${q}`} className={menuItem}>
        <IdentificationCard weight="fill" className="size-4" /> New audit
      </Link>
      <Link href={`/tools/reviews/new${q}`} className={menuItem}>
        <Star weight="fill" className="size-4" /> New reviews run
      </Link>
      <Link href={`/tools/citations/new${q}`} className={menuItem}>
        <ListChecks weight="fill" className="size-4" /> New citation check
      </Link>
    </Popover>
  );
}

/* ───────────── Headline numbers ───────────── */

function Headline({ name, short, tip, value, change, whole, children }: { name: string; short?: string; tip: React.ReactNode; value: string; change: number | null; whole?: boolean; children?: React.ReactNode }) {
  return (
    <div className={`${card} min-w-0 px-4 pt-3.5 pb-4 sm:px-5`}>
      <div className="flex items-center gap-0.5 text-small font-medium whitespace-nowrap">
        <span className="truncate max-sm:hidden">{name}</span>
        <span className="truncate sm:hidden">{short ?? name}</span>
        <InfoTip label={name}>{tip}</InfoTip>
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="font-mono text-[26px] leading-9 font-semibold tracking-[-.03em] sm:text-[34px] sm:leading-10">{value}</span>
        <Change value={change} whole={whole} />
      </div>
      {children}
    </div>
  );
}

/* ───────────── Tabs ───────────── */

function EmptyTab({ title, text, href, action }: { title: string; text: string; href: string; action: string }) {
  return <EmptyState small title={title} text={text} action={{ label: action, href }} />;
}

function KeywordRow({ k, schedule }: { k: KeywordTrack; schedule?: ScanSchedule }) {
  const running = k.latest.status === "running";
  return (
    <li>
      <Link href={`/tools/geogrid/${k.latest.id}`} className={row}>
        <span className="grid size-14 shrink-0 place-items-center rounded-[12px] bg-map-land p-1.5">
          <MiniHeatmap scan={k.latest} className="size-full" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-nav font-semibold">{k.keyword}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-caption font-medium">
            {schedule && <RepeatMark schedule={schedule} />}
            <span className="truncate">
              {fmtDate(k.latest.createdAt)}
              {k.history.length > 1 && ` · ${k.history.length} scans`}
            </span>
          </span>
        </span>
        <Sparkline values={k.trend} lowerIsBetter width={96} height={28} label={`Average rank for ${k.keyword} over ${k.history.length} scans`} className="max-sm:hidden" />
        <span className="w-[76px] shrink-0 text-right">
          {running ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 font-mono text-micro font-medium text-accent">
              {k.latest.points.length}/{k.latest.total}
            </span>
          ) : (
            <>
              <span className="block font-mono text-[22px] leading-7 font-semibold tracking-[-.02em]">{k.now.avgRank == null ? "–" : k.now.avgRank.toFixed(1)}</span>
              <Change value={k.before && k.now.avgRank != null && k.before.avgRank != null ? k.before.avgRank - k.now.avgRank : null} />
            </>
          )}
        </span>
        <CaretRight weight="bold" className="size-4 shrink-0 text-icon" />
      </Link>
    </li>
  );
}

function Heatmaps({ p, id, schedules }: { p: ClientPortfolio; id: string; schedules: ScanSchedule[] }) {
  if (!p.keywords.length && !schedules.length) return <EmptyTab title="No scans for this client yet" text="See where it ranks on Google Maps, block by block." href={`/tools/geogrid/new?business=${encodeURIComponent(id)}`} action="New scan" />;
  return (
    <>
      {p.keywords.length > 0 && (
        <ul className={`${card} divide-y divide-border overflow-hidden`}>
          {p.keywords.map((k) => (
            <KeywordRow key={k.keyword} k={k} schedule={schedules.find((s) => s.keyword === k.keyword)} />
          ))}
        </ul>
      )}
      {schedules.length > 0 && (
        <section className="mt-6">
          <h3 className="mb-2.5 flex items-center gap-0.5 text-title font-semibold">
            Repeating
            <InfoTip label="repeating scans">Scans the server runs again on a schedule. Click one to pause, resume or stop it.</InfoTip>
          </h3>
          <ul className="flex flex-wrap gap-2">
            {schedules.map((s) => (
              <li key={s.id} className="flex max-w-full items-center gap-2 rounded-full border border-border bg-surface py-1 pr-1 pl-3.5">
                <span className="truncate text-small font-semibold">{s.keyword}</span>
                <RepeatChip schedule={s} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function AiRuns({ p, id }: { p: ClientPortfolio; id: string }) {
  if (!p.runs.length) return <EmptyTab title="No AI checks for this client yet" text="See if ChatGPT, Gemini and Claude name it." href={`/tools/ai-visibility/new?business=${encodeURIComponent(id)}`} action="New check" />;
  return (
    <ul className={`${card} divide-y divide-border overflow-hidden`}>
      {p.runs.map((run, i) => {
        const m = run.metrics;
        const prev = p.runs.slice(i + 1).find((r) => r.metrics?.score != null);
        const running = run.status === "running";
        return (
          <li key={run.id}>
            <Link href={`/tools/ai-visibility/${run.id}`} className={row}>
              <span className="grid size-14 shrink-0 place-items-center rounded-[12px] bg-surface-2">
                {running && !m?.answered ? <CircleNotch weight="bold" className="size-5 animate-spin text-accent motion-reduce:animate-none" aria-label="Running" /> : <Sparkle weight="fill" className="size-5" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-nav font-semibold">{fmtDateYear(run.createdAt)}</span>
                <span className="mt-0.5 block truncate text-caption font-medium">
                  {run.prompts.length} prompt{run.prompts.length === 1 ? "" : "s"} · {run.engines.map((e) => ENGINES[e].label).join(", ")}
                </span>
              </span>
              <span className="w-[76px] shrink-0 text-right">
                {running ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 font-mono text-micro font-medium text-accent">
                    {run.done}/{run.total}
                  </span>
                ) : (
                  <>
                    <span className="block font-mono text-[22px] leading-7 font-semibold tracking-[-.02em]">{pctOf(m?.score)}</span>
                    <Change value={m?.score != null && prev?.metrics?.score != null ? (m.score - prev.metrics.score) * 100 : null} whole />
                  </>
                )}
              </span>
              <CaretRight weight="bold" className="size-4 shrink-0 text-icon" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Audits({ p, id }: { p: ClientPortfolio; id: string }) {
  if (!p.audits.length) return <EmptyTab title="No audits for this client yet" text="Score its Google Business Profile and get a list of fixes." href={`/tools/gbp-audit/new?business=${encodeURIComponent(id)}`} action="New audit" />;
  return (
    <ul className={`${card} divide-y divide-border overflow-hidden`}>
      {p.audits.map((a, i) => {
        const prev = p.audits[i + 1];
        return (
          <li key={a.id}>
            <Link href={`/tools/gbp-audit/${a.id}`} className={row}>
              <ScoreRing score={a.score} size={56} stroke={10} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-nav font-semibold">{fmtDateYear(a.createdAt)}</span>
                <span className="mt-0.5 block truncate text-caption font-medium">
                  {a.fixes} gap{a.fixes === 1 ? "" : "s"}
                  {a.rivalScore != null && ` · competitors ${a.rivalScore}`}
                </span>
              </span>
              <span className="w-[76px] shrink-0 text-right">
                <Change value={prev ? a.score - prev.score : null} whole />
              </span>
              <CaretRight weight="bold" className="size-4 shrink-0 text-icon" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/* ───────────── Page ───────────── */

function ViewSkeleton() {
  return (
    <Loading>
      <div className="flex items-center gap-3">
        <Bone className="h-9 w-[220px]" />
        <div className="flex-1" />
        <Bone className="size-9" />
        <Bone className="h-9 w-[84px]" />
      </div>
      <div className="mt-[26px] flex items-center gap-4">
        <Bone className="size-14 shrink-0" />
        <div className="min-w-0 flex-1">
          <Bone className="h-9 w-[320px] max-w-full rounded-xl" />
          <Bone className="mt-2.5 h-3.5 w-[260px] max-w-full" />
        </div>
      </div>
      <div className="mt-[26px] grid grid-cols-3 gap-2.5 sm:gap-[18px]">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`${card} p-4 sm:p-5`}>
            <Bone className="h-3.5 w-[90px] max-w-full" />
            <Bone className="mt-3 h-9 w-[80px] max-w-full rounded-xl" />
          </div>
        ))}
      </div>
      <Bone className="mt-[26px] h-10 w-[340px] max-w-full" />
      <PanelSkeleton lines={6} className="mt-[18px]" />
    </Loading>
  );
}

export function ClientView({ id, initialTab = "heatmaps" }: { id: string; initialTab?: Tab }) {
  const { clients, loaded } = useClients();
  const { scans, loaded: scansLoaded } = useScans();
  const { audits } = useAudits();
  const { runs } = useRuns();
  const allSchedules = useSchedules();
  const [tab, setTab] = useState<Tab>(initialTab);
  const portal = usePortal(id);

  const client = clients.find((c) => c.id === id);
  const p = useMemo(() => clientPortfolio(id, scans, runs, audits), [id, scans, runs, audits]);
  const schedules = useMemo(() => allSchedules.filter((s) => s.businessId === id), [allSchedules, id]);

  if (!loaded || !scansLoaded) return <ViewSkeleton />;
  if (!client)
    return (
      <div className="grid min-h-[60dvh] place-items-center p-8 text-center">
        <div>
          <div className="mx-auto grid size-12 place-items-center rounded-full bg-chip">
            <UsersThree weight="fill" className="size-5" />
          </div>
          <h1 className="mt-4 text-h2 font-semibold">Not a client</h1>
          <Link href="/clients" className={`${btnPrimary} mt-5`}>
            All clients
          </Link>
        </div>
      </div>
    );

  const b = client.business;
  const setTabInUrl = (t: Tab) => {
    setTab(t);
    // Kept in the address so Back from a scan returns to the same tab.
    const url = new URL(window.location.href);
    if (t === "heatmaps") url.searchParams.delete("tab");
    else url.searchParams.set("tab", t);
    window.history.replaceState(window.history.state, "", url);
  };
  const tabLabel = (name: string, n: number) => (
    <span className="inline-flex items-center gap-1.5">
      {name}
      {n > 0 && <span className="font-mono text-caption">{n}</span>}
    </span>
  );

  return (
    <>
      <Crumb name={b.name} />
      <div className="flex flex-wrap items-start justify-end gap-x-4 gap-y-3">
        <Avatar size={56} />
        <div className="min-w-[min(100%,240px)] flex-1">
          <h1 className="text-[30px] leading-[1.1] font-medium tracking-[-.03em] break-words nav:text-display">{b.name}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-small">
            {client.label && <Tag>{client.label}</Tag>}
            {b.rating != null && (
              <span className="inline-flex items-center gap-1 font-mono font-medium">
                <Star weight="fill" className="size-3.5 text-star" />
                {b.rating.toFixed(1)}
                {b.reviews != null && <span>({b.reviews.toLocaleString("en-US")})</span>}
              </span>
            )}
            {b.category && <span className="font-medium">{b.category}</span>}
            <span className="min-w-0 text-fg-muted">{b.address}</span>
          </div>
          {client.note && <p className="mt-3 max-w-[640px] text-small leading-[1.55] whitespace-pre-line">{client.note}</p>}
        </div>
        <div className="flex items-center gap-2.5">
          {portal.state?.on && portal.state.url && (
            <a href={portal.state.url} target="_blank" rel="noreferrer" className={btnGhost}>
              <ArrowSquareOut weight="bold" className="size-4" /> Open portal
            </a>
          )}
          <NewMenu id={client.id} />
        </div>
      </div>

      <div className="mt-[26px] grid grid-cols-3 gap-2.5 sm:gap-[18px]">
        <Headline name="Avg rank" tip="Average Google Maps rank over the newest scan of each keyword. Lower is better; points where the business wasn't found count as one past the scan's depth." value={p.avgRank == null ? "–" : p.avgRank.toFixed(1)} change={rankChange(p)}>
          <Sparkline values={p.rankTrend} lowerIsBetter width={88} height={22} label="Average rank per scan day" className="mt-2 max-sm:hidden" />
        </Headline>
        <Headline name="AI visibility" short="AI" tip="Share of AI answers in the newest check that mention the business." value={pctOf(p.ai?.metrics?.score)} change={p.ai?.metrics?.score != null && p.aiBefore?.metrics?.score != null ? (p.ai.metrics.score - p.aiBefore.metrics.score) * 100 : null} whole>
          <Sparkline values={[...p.runs].reverse().filter((r) => r.metrics?.score != null).map((r) => r.metrics!.score)} width={88} height={22} label="AI visibility per check" className="mt-2 max-sm:hidden" />
        </Headline>
        <Headline name="GBP score" short="GBP" tip="The Business Profile score from the newest audit, out of 100, measured against its competitors." value={p.audit ? String(p.audit.score) : "–"} change={p.audit && p.auditBefore ? p.audit.score - p.auditBefore.score : null} whole>
          <Sparkline values={[...p.audits].reverse().map((a) => a.score)} width={88} height={22} label="GBP score per audit" className="mt-2 max-sm:hidden" />
        </Headline>
      </div>

      <div className="mt-[26px] mb-[18px] overflow-x-auto">
        <SegmentedControl
          label="Show"
          value={tab}
          onChange={setTabInUrl}
          options={[
            { value: "heatmaps", label: tabLabel("Heatmaps", p.keywords.length) },
            { value: "ai", label: tabLabel("AI visibility", p.runs.length) },
            { value: "audits", label: tabLabel("Audits", p.audits.length) },
            { value: "citations", label: "Citations" },
            {
              value: "settings",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Gear weight="bold" className="size-3.5" /> Settings
                </span>
              ),
            },
          ]}
        />
      </div>

      {tab === "heatmaps" && <Heatmaps p={p} id={client.id} schedules={schedules} />}
      {tab === "ai" && <AiRuns p={p} id={client.id} />}
      {tab === "audits" && <Audits p={p} id={client.id} />}
      {tab === "citations" && <ClientCitations id={client.id} />}
      {tab === "settings" && <ClientSettings client={client} p={p} schedules={schedules} portal={portal} />}
    </>
  );
}
