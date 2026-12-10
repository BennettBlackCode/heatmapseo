"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { MagnifyingGlass, Plus, SlidersHorizontal, X } from "@phosphor-icons/react";
import { focusRing, SegmentedControl } from "@/components/ui/controls";
import { EmptyState, ScanPreview } from "@/components/ui/empty-state";
import { PageHead, pageCta } from "@/components/ui/page-head";
import { areaOf } from "@/lib/geogrid/format";
import { useConfig, useScans } from "@/lib/geogrid/hooks";
import { scheduleOf, scheduleStore, useSchedules } from "@/lib/geogrid/schedules";
import { buildRows, emptyFilters, FILTER_KEYS, FILTERS, filterRows, gridFilter, latestRows, listQuery, MORE_KEYS, pageOf, parseListState, sortRows, type FilterDef, type FilterKey, type ListState, type ListView } from "@/lib/geogrid/scan-list";
import { scanStore } from "@/lib/geogrid/store";
import { ChipGroups, ClientCombo, ClientFilter, CountBadge, FilterMenu, FilterSheet, MoreFilters, selTrigger, SortMenu, type ClientOpt } from "./scan-filters";
import { NoMatch, Pager, ScanHead, ScanListSkeleton, ScanRowLink } from "./scan-table";

const VIEWS: { value: ListView; label: string; title: string }[] = [
  { value: "latest", label: "Latest per keyword", title: "One row per keyword. Shows its newest scan." },
  { value: "every", label: "Every scan", title: "One row for every scan ever run." },
];

const noun = (view: ListView, n: number) => (view === "latest" ? (n === 1 ? "keyword" : "keywords") : n === 1 ? "scan" : "scans");
const toggled = (list: string[], v: string, single = false) => (list.includes(v) ? list.filter((x) => x !== v) : single ? [v] : [...list, v]);

export function ScanList() {
  const { scans, loaded } = useScans();
  const config = useConfig();
  const schedules = useSchedules();
  const params = useSearchParams();
  // The list's state lives here and is mirrored into the URL, so coming back from a scan restores it.
  const [s, setS] = useState<ListState>(() => parseListState(new URLSearchParams(params.toString())));
  const [now] = useState(() => Date.now());
  const [sheet, setSheet] = useState(false);
  const table = useRef<HTMLDivElement>(null);
  const sheetBtn = useRef<HTMLButtonElement>(null);

  // Scheduled scans are made by the server: look again on arrival, and keep looking while one is being collected.
  const collecting = scans.some((x) => x.queued && x.status === "running");
  useEffect(() => {
    if (!loaded) return;
    const look = () => {
      void scanStore.refresh();
      void scheduleStore.refresh();
    };
    look();
    if (!collecting) return;
    const t = setInterval(look, 20_000);
    return () => clearInterval(t);
  }, [loaded, collecting]);

  const all = useMemo(() => buildRows(scans, (x) => scheduleOf(schedules, x)), [scans, schedules]);
  // One row per business + keyword (and source), showing its newest scan.
  const latest = useMemo(() => latestRows(all), [all]);
  const base = s.view === "latest" ? latest : all;
  const shown = useMemo(() => sortRows(filterRows(base, s, now), s.sort), [base, s, now]);
  const { pages, page, from, to } = pageOf(shown.length, s.page, s.per);

  // Write the state back to the URL without a server round trip. Waits for the scans, so a page number isn't clamped before there are rows.
  useEffect(() => {
    if (!loaded) return;
    const q = listQuery({ ...s, page });
    if (q !== window.location.search.slice(1)) window.history.replaceState(window.history.state, "", q ? `?${q}` : window.location.pathname);
  }, [s, page, loaded]);

  const defs = useMemo(() => ({ ...FILTERS, grid: gridFilter(all) }) as Record<FilterKey, FilterDef>, [all]);
  const clients = useMemo(() => {
    const byId = new Map<string, ClientOpt>();
    for (const r of all) if (!byId.has(r.scan.business.id)) byId.set(r.scan.business.id, { id: r.scan.business.id, name: r.scan.business.name, city: areaOf(r.scan.business.address), count: 0 });
    for (const r of base) byId.get(r.scan.business.id)!.count++;
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [all, base]);

  /** Any change but paging goes back to page 1. */
  const set = (patch: Partial<ListState>) => setS((cur) => ({ ...cur, page: 1, ...patch }));
  const toggle = (k: FilterKey, v: string) => set({ f: { ...s.f, [k]: toggled(s.f[k], v, defs[k].single) } });
  const toggleClient = (id: string) => set({ clients: toggled(s.clients, id) });
  const clearAll = () => set({ q: "", clients: [], f: emptyFilters() });
  const goPage = (p: number) => {
    setS((cur) => ({ ...cur, page: p }));
    const top = (table.current?.getBoundingClientRect().top ?? 0) + window.scrollY - 76;
    if (window.scrollY > top) window.scrollTo({ top });
  };

  const chips: { key: string; label: React.ReactNode; plain: string; remove: () => void }[] = [];
  if (s.q.trim()) chips.push({ key: "q", label: <><em className="text-fg-subtle not-italic">Keyword:</em> {s.q.trim()}</>, plain: `keyword ${s.q.trim()}`, remove: () => set({ q: "" }) });
  for (const id of s.clients) {
    const name = clients.find((c) => c.id === id)?.name ?? "Unknown client";
    chips.push({ key: `c:${id}`, label: name, plain: name, remove: () => toggleClient(id) });
  }
  for (const k of FILTER_KEYS)
    for (const v of s.f[k]) {
      const l = defs[k].opts.find((o) => o[0] === v)?.[1] ?? v;
      chips.push({ key: `${k}:${v}`, label: k === "grid" ? <><em className="text-fg-subtle not-italic">Grid:</em> {l}</> : l, plain: l, remove: () => toggle(k, v) });
    }
  const filterCount = s.clients.length + FILTER_KEYS.reduce((a, k) => a + s.f[k].length, 0);
  const total = base.length;

  if (!loaded)
    return (
      <>
        <PageHead title="Scans" />
        <ScanListSkeleton />
      </>
    );

  return (
    <>
      <PageHead title="Scans">
        {all.length > 0 && (
          <Link href="/tools/geogrid/new" className={pageCta}>
            <Plus weight="bold" className="size-4" /> New scan
          </Link>
        )}
      </PageHead>

      {all.length === 0 ? (
        <EmptyState title="Run your first scan" text="See where a business ranks on Google Maps, block by block." action={{ label: "New scan", href: "/tools/geogrid/new" }} preview={<ScanPreview />} />
      ) : (
        <>
          <div className="mb-4 grid gap-3 max-nav:grid-cols-[auto_minmax(0,1fr)] max-nav:gap-2.5">
            <div className="flex flex-wrap items-center gap-2 max-nav:contents">
              <label className="flex h-9 w-[240px] items-center gap-2 rounded-[10px] border border-border-strong bg-surface pr-2 pl-[11px] shadow-card transition-colors focus-within:border-fg-subtle hover:border-icon max-nav:order-1 max-nav:col-span-full max-nav:h-10 max-nav:w-auto">
                <MagnifyingGlass className="size-4 shrink-0 text-fg-subtle" />
                <span className="sr-only">Search keywords</span>
                <input type="search" placeholder="Search keywords" autoComplete="off" spellCheck={false} value={s.q} onChange={(e) => set({ q: e.target.value })} className="min-w-0 flex-1 border-0 bg-transparent text-small outline-none placeholder:text-fg-subtle [&::-webkit-search-cancel-button]:hidden" />
                {s.q && (
                  <button type="button" aria-label="Clear search" onClick={() => set({ q: "" })} className={`grid size-[22px] place-items-center rounded-md text-fg-subtle hover:bg-hover hover:text-fg ${focusRing}`}>
                    <X weight="bold" className="size-3" />
                  </button>
                )}
              </label>
              <ClientFilter clients={clients} selected={s.clients} total={total} onToggle={toggleClient} onAll={() => set({ clients: [] })} />
              <FilterMenu def={defs.change} values={s.f.change} onToggle={(v) => toggle("change", v)} onClear={() => set({ f: { ...s.f, change: [] } })} />
              <FilterMenu def={defs.date} values={s.f.date} onToggle={(v) => toggle("date", v)} onClear={() => set({ f: { ...s.f, date: [] } })} />
              <MoreFilters defs={MORE_KEYS.map((k) => [k, defs[k]])} f={s.f} onToggle={toggle} />
              <button ref={sheetBtn} type="button" onClick={() => setSheet(true)} className={`${selTrigger(filterCount > 0)} order-2 nav:hidden`}>
                <SlidersHorizontal className="size-[15px] shrink-0 text-fg-subtle" />
                <span>Filters</span>
                <CountBadge n={filterCount} />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 max-nav:contents">
              <div className="flex min-h-9 min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1.5 max-nav:order-5 max-nav:col-span-full max-nav:min-h-0">
                <span aria-live="polite" className="mr-1 text-small whitespace-nowrap text-fg-muted">
                  {chips.length ? (
                    <>
                      <b className="font-mono font-semibold text-fg-strong">{shown.length}</b> of <b className="font-mono font-semibold text-fg-strong">{total}</b> {noun(s.view, total)}
                    </>
                  ) : (
                    <>
                      <b className="font-mono font-semibold text-fg-strong">{total}</b> {noun(s.view, total)}
                      {s.view === "latest" && <span className="text-fg-subtle"> · {all.length} scans</span>}
                    </>
                  )}
                </span>
                {chips.map((c) => (
                  <button key={c.key} type="button" aria-label={`Remove filter: ${c.plain}`} onClick={c.remove} className={`group inline-flex h-7 max-w-[260px] items-center gap-1.5 rounded-full bg-chip pr-2 pl-[11px] text-caption font-medium whitespace-nowrap transition-colors hover:bg-selected ${focusRing}`}>
                    <span className="truncate">{c.label}</span>
                    <X weight="bold" className="size-[11px] shrink-0 text-fg-subtle group-hover:text-fg" />
                  </button>
                ))}
                {chips.length > 0 && (
                  <button type="button" onClick={clearAll} className={`h-7 rounded-lg px-1.5 text-caption font-semibold text-fg-muted underline decoration-dash underline-offset-[3px] hover:text-accent-strong ${focusRing}`}>
                    Clear all
                  </button>
                )}
              </div>
              <SegmentedControl label="View" options={VIEWS} value={s.view} onChange={(v) => set({ view: v })} className="max-nav:order-4 max-nav:col-span-full max-nav:flex" />
              <SortMenu sort={s.sort} onSort={(sort) => set({ sort })} />
            </div>
          </div>

          <div ref={table} className="@container/tbl">
            <div className="rounded-card border border-border bg-surface">
              {shown.length ? (
                <>
                  <ScanHead sort={s.sort} onSort={(sort) => set({ sort })} />
                  <div>
                    {shown.slice(from, to).map((r) => (
                      <ScanRowLink key={r.scan.id} row={r} view={s.view} />
                    ))}
                  </div>
                  <Pager page={page} pages={pages} from={from} to={to} total={shown.length} per={s.per} onPage={goPage} onPer={(per) => set({ per })} />
                </>
              ) : (
                <NoMatch onClear={clearAll} />
              )}
            </div>
          </div>

          {sheet && (
            <FilterSheet
              onClose={() => {
                setSheet(false);
                sheetBtn.current?.focus();
              }}
              onClear={clearAll}
              done={`Show ${shown.length} ${noun(s.view, shown.length)}`}
            >
              <div className="grid gap-4">
                <div>
                  <div className="mb-2 text-caption font-semibold text-fg-muted">Client</div>
                  <ClientCombo clients={clients} selected={s.clients} total={total} onToggle={toggleClient} onAll={() => set({ clients: [] })} listClass="max-h-[196px] -mx-1 rounded-inset" />
                </div>
                <ChipGroups defs={FILTER_KEYS.map((k) => [k, defs[k]])} f={s.f} onToggle={toggle} />
              </div>
            </FilterSheet>
          )}
        </>
      )}
      {config?.storage === "browser" && <p className="mt-6 text-caption text-fg-muted">Scans are stored in this browser. Export one as JSON from its Share menu to move it or back it up.</p>}
    </>
  );
}
