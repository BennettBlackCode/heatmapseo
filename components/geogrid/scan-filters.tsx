"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowsDownUp, CaretDown, Check, MagnifyingGlass, SlidersHorizontal, Users, X } from "@phosphor-icons/react";
import { btnOutline, btnPrimary, focusRing } from "@/components/ui/controls";
import { Popover } from "@/components/ui/popover";
import { SORTS, sortLabel, type FilterDef, type FilterKey, type ListState } from "@/lib/geogrid/scan-list";

/** A filter's trigger: the outline select look, with a darker edge while it filters. */
export const selTrigger = (on = false) => `inline-flex h-9 max-w-full items-center gap-2 rounded-[10px] pr-2.5 pl-3 text-small font-medium whitespace-nowrap btn-outline max-nav:h-10 ${on ? "!border-fg-subtle" : ""} ${focusRing}`;
const lead = "size-[15px] shrink-0 text-fg-subtle";
const caret = <CaretDown weight="bold" className="size-3 shrink-0 text-fg-subtle" />;
const menuList = "scroll-quiet max-h-[320px] overflow-y-auto";
const sep = <div className="mx-1 my-[5px] h-px bg-line" />;

/** A count badge on a trigger. */
export function CountBadge({ n }: { n: number }) {
  if (!n) return null;
  return <b className="inline-grid h-[18px] min-w-[18px] place-items-center rounded-full bg-inverse px-[5px] font-mono text-[11px] leading-none font-semibold text-inverse-fg">{n}</b>;
}

/** One option in a menu: label, optional sub line and right-hand number, a check when picked. */
function MenuItem({ on, label, sub, hint, active = false, ...rest }: { on: boolean; label: React.ReactNode; sub?: string; hint?: React.ReactNode; active?: boolean } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children">) {
  return (
    <button type="button" role="option" aria-selected={on} {...rest} className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-small transition-colors ${focusRing} ${on ? "bg-selected" : "hover:bg-hover"} ${active ? "bg-hover shadow-[inset_0_0_0_1.5px_var(--border-strong)]" : ""}`}>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{label}</span>
        {sub && <span className="block truncate text-caption text-fg-muted">{sub}</span>}
      </span>
      {hint !== undefined && <span className="font-mono text-caption leading-none font-medium text-fg-subtle">{hint}</span>}
      <Check weight="bold" className={`size-3.5 shrink-0 ${on ? "text-fg" : "invisible"}`} />
    </button>
  );
}

/** Up and down arrows walk a menu's options. */
function walk(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
  const i = items.indexOf(document.activeElement as HTMLButtonElement);
  e.preventDefault();
  items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
}

/** A menu for one filter. Multi-choice menus stay open so you can pick more; single-choice ones close. */
export function FilterMenu({ def, values, onToggle, onClear }: { def: FilterDef; values: string[]; onToggle: (v: string) => void; onClear: () => void }) {
  const text = values.length === 0 ? def.any : values.length === 1 ? def.opts.find((o) => o[0] === values[0])?.[1] : `${def.label}: ${values.length}`;
  return (
    <Popover
      className="max-nav:hidden"
      panelClassName="min-w-[240px] max-w-[min(340px,calc(100vw-32px))] p-1.5"
      trigger={(props) => (
        <button type="button" {...props} aria-label={`${def.label}: ${text}`} className={selTrigger(values.length > 0)}>
          <span className="truncate">{text}</span>
          {caret}
        </button>
      )}
    >
      {(close) => (
        <div role="listbox" aria-label={def.label} aria-multiselectable={!def.single || undefined} className={menuList} onKeyDown={walk}>
          <MenuItem
            on={values.length === 0}
            label={def.any}
            onClick={() => {
              onClear();
              close();
            }}
          />
          {sep}
          {def.opts.map(([v, l]) => (
            <MenuItem
              key={v}
              on={values.includes(v)}
              label={l}
              onClick={() => {
                onToggle(v);
                if (def.single) close();
              }}
            />
          ))}
        </div>
      )}
    </Popover>
  );
}

/** The Sort menu. Kept in step with the column headers. */
export function SortMenu({ sort, onSort }: { sort: ListState["sort"]; onSort: (s: ListState["sort"]) => void }) {
  const label = sortLabel(sort);
  return (
    <Popover
      align="end"
      className="max-nav:order-3 max-nav:justify-self-start"
      panelClassName="min-w-[240px] max-w-[min(340px,calc(100vw-32px))] p-1.5"
      trigger={(props) => (
        <button type="button" {...props} aria-label={`Sort by: ${label}`} className={selTrigger()}>
          <ArrowsDownUp className={lead} />
          <span className="truncate">{label}</span>
          {caret}
        </button>
      )}
    >
      {(close) => (
        <div role="listbox" aria-label="Sort by" className={menuList} onKeyDown={walk}>
          {SORTS.map((o) => (
            <MenuItem
              key={o.label}
              on={o.key === sort.key && o.dir === sort.dir}
              label={o.label}
              onClick={() => {
                onSort({ key: o.key, dir: o.dir });
                close();
              }}
            />
          ))}
        </div>
      )}
    </Popover>
  );
}

export interface ClientOpt {
  id: string;
  name: string;
  city: string;
  count: number;
}

/**
 * Client combobox: type to filter, arrows to move, Enter to pick. Picks are multi-select and the list stays open.
 * Counts are the rows each client has in the current view.
 */
export function ClientCombo({ clients, selected, total, onToggle, onAll, autoFocus = false, listClass = "max-h-[320px]" }: { clients: ClientOpt[]; selected: string[]; total: number; onToggle: (id: string) => void; onAll: () => void; autoFocus?: boolean; listClass?: string }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const needle = q.trim().toLowerCase();
  const hits = clients.filter((c) => !needle || c.name.toLowerCase().includes(needle) || c.city.toLowerCase().includes(needle));
  // Option 0 is "All clients" while nothing is typed.
  const opts: (ClientOpt | null)[] = needle ? hits : [null, ...hits];
  const at = Math.min(active, Math.max(0, opts.length - 1));
  const choose = (o: ClientOpt | null | undefined) => {
    if (o === undefined) return;
    if (o === null) onAll();
    else onToggle(o.id);
  };
  useEffect(() => {
    if (focused) list.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at, focused]);
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const n = opts.length;
    if (!n) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((at + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      setActive(e.key === "Home" ? 0 : n - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(opts[at]);
    }
  };
  return (
    <>
      <label className="mb-1.5 flex h-[38px] items-center gap-2 rounded-[10px] border border-line bg-surface-2 px-2.5 focus-within:border-fg-subtle">
        <MagnifyingGlass className="size-4 shrink-0 text-fg-subtle" />
        <span className="sr-only">Find a client</span>
        <input
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={opts.length ? `${id}-${at}` : undefined}
          autoFocus={autoFocus}
          placeholder="Find a client"
          autoComplete="off"
          spellCheck={false}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKey}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          className="min-w-0 flex-1 border-0 bg-transparent text-small outline-none placeholder:text-fg-subtle"
        />
      </label>
      {/* Pressing an option keeps typing focus in the box. */}
      <div ref={list} id={`${id}-list`} role="listbox" aria-label="Clients" aria-multiselectable="true" onPointerDown={(e) => e.preventDefault()} className={`scroll-quiet overflow-y-auto ${listClass}`}>
        {opts.length === 0 && <div className="px-2.5 py-[18px] text-center text-small text-fg-subtle">No client by that name</div>}
        {opts.map((o, i) => (
          <div key={o?.id ?? "all"}>
            <MenuItem id={`${id}-${i}`} data-i={i} tabIndex={-1} active={focused && i === at} on={o ? selected.includes(o.id) : selected.length === 0} label={o ? o.name : "All clients"} sub={o?.city || undefined} hint={o ? o.count : total} onClick={() => choose(o)} />
            {o === null && sep}
          </div>
        ))}
      </div>
    </>
  );
}

/** The Client filter's trigger and popover. */
export function ClientFilter({ clients, selected, total, onToggle, onAll }: { clients: ClientOpt[]; selected: string[]; total: number; onToggle: (id: string) => void; onAll: () => void }) {
  const text = selected.length === 0 ? "All clients" : selected.length === 1 ? (clients.find((c) => c.id === selected[0])?.name ?? "1 client") : `${selected.length} clients`;
  return (
    <Popover
      className="max-nav:hidden"
      panelClassName="w-[300px] max-w-[calc(100vw-32px)] p-1.5"
      trigger={(props) => (
        <button type="button" {...props} aria-label={`Client: ${text}`} className={`${selTrigger(selected.length > 0)} max-w-[220px]`}>
          <Users className={lead} />
          <span className="truncate">{text}</span>
          {caret}
        </button>
      )}
    >
      {(close) => (
        <ClientCombo
          autoFocus
          clients={clients}
          selected={selected}
          total={total}
          onToggle={onToggle}
          onAll={() => {
            onAll();
            close();
          }}
        />
      )}
    </Popover>
  );
}

/** Toggle-chip groups: the "More filters" popover and the phone sheet share these. */
export function ChipGroups({ defs, f, onToggle }: { defs: [FilterKey, FilterDef][]; f: ListState["f"]; onToggle: (k: FilterKey, v: string) => void }) {
  return (
    <div className="grid gap-4">
      {defs.map(([k, def]) => (
        <div key={k} role="group" aria-label={def.label}>
          <div className="mb-2 text-caption font-semibold text-fg-muted">{def.label}</div>
          <div className="flex flex-wrap gap-1.5">
            {def.opts.map(([v, l]) => {
              const on = f[k].includes(v);
              return (
                <button key={v} type="button" aria-pressed={on} onClick={() => onToggle(k, v)} className={`inline-flex h-8 items-center rounded-full px-3 whitespace-nowrap transition-colors ${def.mono ? "font-mono text-caption" : "text-small font-medium"} ${on ? "bg-inverse text-inverse-fg" : "bg-chip hover:bg-selected"} ${focusRing}`}>
                  {l}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The "More filters" popover: grid size, source, repeat and status. */
export function MoreFilters({ defs, f, onToggle }: { defs: [FilterKey, FilterDef][]; f: ListState["f"]; onToggle: (k: FilterKey, v: string) => void }) {
  const n = defs.reduce((a, [k]) => a + f[k].length, 0);
  return (
    <Popover
      className="max-nav:hidden"
      panelClassName="p-1.5"
      trigger={(props) => (
        <button type="button" {...props} className={selTrigger(n > 0)}>
          <SlidersHorizontal className={lead} />
          <span>More filters</span>
          <CountBadge n={n} />
        </button>
      )}
    >
      <div className="w-[308px] max-w-[calc(100vw-46px)] p-2.5">
        <ChipGroups defs={defs} f={f} onToggle={onToggle} />
      </div>
    </Popover>
  );
}

/** Phones: every filter in a sheet from the bottom of the screen. */
export function FilterSheet({ onClose, onClear, done, children }: { onClose: () => void; onClear: () => void; done: string; children: React.ReactNode }) {
  const closeBtn = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  });
  useEffect(() => {
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && latest.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <button type="button" aria-label="Close filters" onClick={onClose} className="fixed inset-0 z-[60] bg-scrim" />
      <section role="dialog" aria-modal="true" aria-labelledby={titleId} className="sheet-up fixed inset-x-0 bottom-0 z-[61] flex max-h-[88dvh] flex-col rounded-t-hero border border-b-0 border-border bg-surface shadow-float">
        <div className="flex items-center justify-between pt-4 pr-4 pb-2 pl-5">
          <h2 id={titleId} className="text-[20px] font-medium">
            Filters
          </h2>
          <button ref={closeBtn} type="button" aria-label="Close" onClick={onClose} className={`grid size-[34px] place-items-center rounded-lg text-fg-subtle transition-colors hover:bg-line hover:text-fg ${focusRing}`}>
            <X className="size-[18px]" />
          </button>
        </div>
        <div className="scroll-quiet overflow-y-auto px-5 pt-2 pb-5">{children}</div>
        <div className="flex gap-2.5 border-t border-line px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
          <button type="button" onClick={onClear} className={`${btnOutline} !h-11 !text-[14.5px]`}>
            Clear all
          </button>
          <button type="button" onClick={onClose} className={`${btnPrimary} !h-11 flex-1 !text-[14.5px]`}>
            {done}
          </button>
        </div>
      </section>
    </>
  );
}
