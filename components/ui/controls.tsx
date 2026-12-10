"use client";

import { CaretDown, Check } from "@phosphor-icons/react";
import { useShell } from "@/components/shell-context";
import { Popover } from "./popover";
import { Tooltip } from "./tooltip";

export const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

/**
 * Buttons. Orange (`btnPrimary`) is the page's main action; everything else is the outline button.
 * Both are 10px-cornered, never pills. Add `btnLg` for the one big button of an empty page.
 */
const btnBase = `inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-[10px] px-3.5 text-small font-semibold tracking-[-.01em] whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 ${focusRing}`;
export const btnPrimary = `${btnBase} btn-primary`;
export const btnOutline = `${btnBase} btn-outline`;
export const btnLg = "!h-12 !rounded-xl !px-[22px] !text-[16px]";
/** A square icon-only outline button. */
export const btnIcon = `grid size-9 shrink-0 place-items-center rounded-[10px] btn-outline disabled:cursor-not-allowed disabled:opacity-40 ${focusRing}`;

export function SegmentedControl<T extends string>({ options, value, onChange, label, size = "md", className = "" }: { options: { value: T; label: React.ReactNode; title?: string }[]; value: T; onChange: (v: T) => void; label: string; size?: "sm" | "md"; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={`inline-flex rounded-[10px] border border-line bg-sidebar p-[3px] ${className}`}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={`flex-1 whitespace-nowrap rounded-[7px] font-medium transition-colors ${focusRing} ${size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-[5px] text-small"} ${on ? "bg-surface text-fg shadow-card" : "text-fg-subtle hover:text-fg-muted"}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  /** Right-aligned detail, e.g. an average rank. */
  hint?: string;
  sub?: string;
}

/** A menu-style picker: shows the current choice, opens a list with a detail column. */
export function SelectMenu<T extends string>({ options, value, onChange, label, icon, align = "start", className = "" }: { options: SelectOption<T>[]; value: T; onChange: (v: T) => void; label: string; icon?: React.ReactNode; align?: "start" | "end"; className?: string }) {
  const current = options.find((o) => o.value === value);
  return (
    <Popover
      align={align}
      className={className}
      panelClassName="min-w-[240px] max-w-[min(340px,calc(100vw-32px))] p-1.5"
      trigger={(props) => (
        <button type="button" {...props} aria-label={`${label}: ${current?.label ?? ""}`} className={`inline-flex h-9 max-w-full items-center gap-2 rounded-[10px] pr-2.5 pl-3 text-small font-medium btn-outline ${focusRing}`}>
          {icon}
          <span className="truncate">{current?.label ?? label}</span>
          <CaretDown weight="bold" className="size-3 shrink-0 text-fg-subtle" />
        </button>
      )}
    >
      {(close) => (
        <div role="listbox" aria-label={label} className="scroll-quiet max-h-[320px] overflow-y-auto">
          {options.map((o) => {
            const on = o.value === value;
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={on}
                onClick={() => {
                  onChange(o.value);
                  close();
                }}
                className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-small transition-colors ${focusRing} ${on ? "bg-selected" : "hover:bg-hover"}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{o.label}</span>
                  {o.sub && <span className="block truncate text-caption text-fg-muted">{o.sub}</span>}
                </span>
                {o.hint && <span className="font-mono text-caption font-medium">{o.hint}</span>}
                <Check weight="bold" className={`size-3.5 shrink-0 ${on ? "text-fg" : "invisible"}`} />
              </button>
            );
          })}
        </div>
      )}
    </Popover>
  );
}

export function IconButton({ label, children, onClick, active = false, className = "" }: { label: string; children: React.ReactNode; onClick?: () => void; active?: boolean; className?: string }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={active || undefined} onClick={onClick} className={`grid size-9 shrink-0 place-items-center rounded-[10px] border border-border-strong transition-colors ${focusRing} ${active ? "bg-inverse text-inverse-fg" : "bg-surface text-fg-muted hover:bg-hover hover:text-fg"} ${className}`}>
      {children}
    </button>
  );
}

export function Switch({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${focusRing} ${checked ? "bg-accent" : "bg-track"}`}>
      <span className={`absolute top-[3px] left-[3px] size-4 rounded-full bg-white shadow-pop transition-transform ${checked ? "translate-x-4" : ""}`} />
    </button>
  );
}

/** Shown wherever numbers come from the built-in demo provider. Inside the app the top bar shows it once (`top`), so pages don't repeat it. */
export function DemoBadge({ className = "", top = false }: { className?: string; top?: boolean }) {
  const shell = useShell();
  if (shell?.demo && !top) return null;
  return (
    <Tooltip focusable content="These numbers are generated sample data: no DataForSEO key is set, or demo data is switched on. Add a key in Settings to scan for real." className={`inline-flex shrink-0 ${top ? className : ""}`}>
      <span className={`inline-flex h-7 shrink-0 items-center gap-[7px] rounded-full bg-accent-soft px-[11px] text-[13px] whitespace-nowrap text-accent-strong ${top ? "" : className}`}>
        <span className="size-1.5 rounded-full bg-current" />
        {top ? "Demo data" : "Demo"}
      </span>
    </Tooltip>
  );
}
