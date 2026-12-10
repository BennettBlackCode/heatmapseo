"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Plus, Repeat, Storefront, X } from "@phosphor-icons/react";
import { BusinessPicker } from "@/components/business-picker";
import { focusRing, SegmentedControl } from "@/components/ui/controls";
import { ClientsPreview, emptyChip, EmptyMore, EmptyState } from "@/components/ui/empty-state";
import { PageHead, pageCta } from "@/components/ui/page-head";
import { InfoTip } from "@/components/ui/tooltip";
import { Bone, CardSkeleton, ActionsSkeleton, Loading, PanelSkeleton } from "@/components/ui/skeleton";
import { healthRow } from "@/lib/clients/health";
import { useRuns } from "@/lib/ai-visibility/client";
import { clientPortfolio, rankChange, suggestedClients, type ClientPortfolio } from "@/lib/clients/portfolio";
import { clientStore, useClients } from "@/lib/clients/store";
import type { Client } from "@/lib/clients/types";
import { useAudits } from "@/lib/gbp-audit/store";
import { areaOf, fmtDate } from "@/lib/geogrid/format";
import { useProvider, useScans } from "@/lib/geogrid/hooks";
import { useSchedules } from "@/lib/geogrid/schedules";
import type { Business, ScanSchedule } from "@/tools/geogrid/types";
import { HealthTable } from "./health-table";
import { Avatar, btnGhost, card, Change, clientHref, Sparkline, Tag } from "./parts";
import { PortfolioMap } from "./portfolio-map";

export type ClientsView = "cards" | "table" | "map";
const VIEWS: { value: ClientsView; label: string }[] = [
  { value: "cards", label: "Cards" },
  { value: "table", label: "Table" },
  { value: "map", label: "Map" },
];

const num = "font-mono text-[22px] leading-7 font-semibold tracking-[-.02em] whitespace-nowrap";

function Stat({ name, value, change, whole, children }: { name: string; value: string; change?: number | null; whole?: boolean; children?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="truncate text-caption font-medium">{name}</dt>
      <dd className="mt-0.5 flex items-baseline gap-1.5">
        <span className={num}>{value}</span>
        <Change value={change ?? null} whole={whole} />
      </dd>
      {children}
    </div>
  );
}

function ClientCard({ client, p, schedules }: { client: Client; p: ClientPortfolio; schedules: ScanSchedule[] }) {
  const b = client.business;
  const sub = [areaOf(b.address), b.category].filter(Boolean).join(" · ") || b.address;
  const repeating = schedules.filter((s) => s.businessId === client.id && s.active).length;
  return (
    <Link href={clientHref(client.id)} className={`group flex flex-col ${card} p-[18px] transition-[border-color,box-shadow] hover:border-icon hover:shadow-card ${focusRing}`}>
      <div className="flex items-start gap-3">
        <Avatar />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-title font-semibold">{b.name}</h3>
          <p className="truncate text-small text-fg-muted">{sub}</p>
        </div>
        {client.label && <Tag>{client.label}</Tag>}
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-2 rounded-inset bg-surface-2 px-3.5 py-3">
        <Stat name="Avg rank" value={p.avgRank == null ? "–" : p.avgRank.toFixed(1)} change={rankChange(p)}>
          <Sparkline values={p.rankTrend} lowerIsBetter width={56} height={16} label="Average rank over time" className="mt-1" />
        </Stat>
        <Stat name="AI visibility" value={p.ai?.metrics?.score == null ? "–" : `${Math.round(p.ai.metrics.score * 100)}%`} change={p.ai?.metrics?.score != null && p.aiBefore?.metrics?.score != null ? (p.ai.metrics.score - p.aiBefore.metrics.score) * 100 : null} whole />
        <Stat name="GBP score" value={p.audit ? String(p.audit.score) : "–"} change={p.audit && p.auditBefore ? p.audit.score - p.auditBefore.score : null} whole />
      </dl>
      <div className="mt-3 flex items-center gap-1.5 text-caption font-medium">
        {p.keywords.length > 0 && (
          <span className="rounded-md bg-chip px-1.5 py-px font-mono text-micro">
            {p.keywords.length} keyword{p.keywords.length === 1 ? "" : "s"}
          </span>
        )}
        {repeating > 0 && (
          <span title={`${repeating} repeating scan${repeating === 1 ? "" : "s"}`} className="grid h-[18px] w-6 place-items-center rounded-md bg-chip">
            <Repeat weight="bold" className="size-3" aria-label={`${repeating} repeating`} />
          </span>
        )}
        <span className="ml-auto">{p.lastAt ? fmtDate(p.lastAt) : fmtDate(client.createdAt)}</span>
      </div>
    </Link>
  );
}

function SuggestionRow({ business, lastAt }: { business: Business; lastAt: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <li className={`flex items-center gap-3 ${card} px-3.5 py-3`}>
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-chip">
        <Storefront weight="fill" className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-small font-semibold">{business.name}</div>
        <div className="truncate text-caption text-fg-muted">
          {areaOf(business.address) || business.address} · {fmtDate(lastAt)}
        </div>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await clientStore.add(business);
          } catch {
            setBusy(false);
          }
        }}
        className={btnGhost}
      >
        <Plus weight="bold" className="size-3.5" /> Add
      </button>
    </li>
  );
}

function AddPanel({ onClose, suggestions, demo }: { onClose: () => void; suggestions: Business[]; demo: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const add = async (b: Business) => {
    setSaving(true);
    setError(null);
    try {
      await clientStore.add(b);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add that client.");
      setSaving(false);
    }
  };
  return (
    <section aria-label="Add client" className={`${card} mb-6 max-w-[600px] p-5 ${saving ? "pointer-events-none opacity-60" : ""}`}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-0.5 text-title font-semibold">
          Add client
          <InfoTip label="adding a client">A client gets its own page with every heatmap, AI visibility check and audit run for that business, and shows first whenever a tool asks for a business.</InfoTip>
        </h2>
        <button type="button" aria-label="Close" onClick={onClose} className={`grid size-8 place-items-center rounded-full hover:bg-hover ${focusRing}`}>
          <X weight="bold" className="size-4" />
        </button>
      </div>
      <BusinessPicker demo={demo} clients={false} recent={suggestions} onPick={(b) => void add(b)} />
      {error && <p className="mt-1 text-caption font-medium text-bad">{error}</p>}
    </section>
  );
}

export function ClientList({ view = "cards" }: { view?: ClientsView }) {
  const router = useRouter();
  const { clients, loaded } = useClients();
  const { scans, loaded: scansLoaded } = useScans();
  const { audits } = useAudits();
  const { runs } = useRuns();
  const schedules = useSchedules();
  const provider = useProvider();
  const [adding, setAdding] = useState(false);

  const cards = useMemo(() => clients.map((c) => ({ client: c, p: clientPortfolio(c.id, scans, runs, audits) })), [clients, scans, runs, audits]);
  const suggestions = useMemo(() => suggestedClients(clients, scans, runs, audits), [clients, scans, runs, audits]);
  const rows = useMemo(() => (view === "cards" ? [] : cards.map(({ client, p }) => healthRow(client, p, schedules))), [view, cards, schedules]);

  if (!loaded || !scansLoaded)
    return (
      <Loading>
        <ActionsSkeleton width={340} />
        {view === "map" ? (
          <Bone className="mt-[26px] h-[min(72dvh,680px)] min-h-[420px] rounded-card" />
        ) : view === "table" ? (
          <PanelSkeleton lines={6} className="mt-[26px]" />
        ) : (
          <div className="mt-[26px] grid gap-[18px] lg:grid-cols-2 2xl:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <CardSkeleton key={i} rows={2} />
            ))}
          </div>
        )}
      </Loading>
    );

  return (
    <>
      <PageHead title="Clients">
        {cards.length > 0 && <SegmentedControl label="View" options={VIEWS} value={view} onChange={(v) => router.replace(v === "cards" ? "/clients" : `/clients?view=${v}`, { scroll: false })} />}
        {cards.length > 0 && (
          <button type="button" onClick={() => setAdding(true)} className={pageCta}>
            <Plus weight="bold" className="size-4" /> Add client
          </button>
        )}
      </PageHead>

      {adding && <AddPanel onClose={() => setAdding(false)} suggestions={suggestions.map((s) => s.business)} demo={provider === "mock"} />}

      {cards.length > 0 && view === "table" && <HealthTable rows={rows} />}
      {cards.length > 0 && view === "map" && <PortfolioMap rows={rows} />}

      {cards.length > 0 && view === "cards" && (
        <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {cards.map(({ client, p }) => (
            <ClientCard key={client.id} client={client} p={p} schedules={schedules} />
          ))}
        </div>
      )}

      {!cards.length && !adding && (
        <EmptyState title="Add your first client" text="Keep each business and its scans, audits and reviews in one place." action={{ label: "Add client", onClick: () => setAdding(true) }} preview={<ClientsPreview />}>
          {suggestions.length > 0 && (
            <EmptyMore label="Or add one you already scanned">
              {suggestions.slice(0, 4).map((s) => (
                <button key={s.business.id} type="button" onClick={() => void clientStore.add(s.business).catch(() => undefined)} className={`${emptyChip} ${focusRing}`}>
                  <Plus weight="bold" className="size-3 shrink-0" />
                  <span className="truncate">{s.business.name}</span>
                </button>
              ))}
            </EmptyMore>
          )}
        </EmptyState>
      )}

      {cards.length > 0 && suggestions.length > 0 && !adding && view !== "map" && (
        <section className="mt-10">
          <h2 className="mb-3 flex items-center gap-0.5 text-h2 font-semibold">
            Suggested
            <InfoTip label="suggested clients">Businesses you&apos;ve scanned, audited or checked that aren&apos;t clients yet.</InfoTip>
          </h2>
          <ul className="grid gap-2.5 md:grid-cols-2 2xl:grid-cols-3">
            {suggestions.slice(0, 6).map((s) => (
              <SuggestionRow key={s.business.id} business={s.business} lastAt={s.lastAt} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
