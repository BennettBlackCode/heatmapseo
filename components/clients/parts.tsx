"use client";

import { Storefront } from "@phosphor-icons/react";
import { btnIcon as uiBtnIcon, btnOutline, btnPrimary as uiBtnPrimary } from "@/components/ui/controls";
import { PageCrumb } from "@/components/shell-context";

export const btnGhost = btnOutline;
export const btnPrimary = uiBtnPrimary;
/** A square icon-only button. */
export const btnIcon = uiBtnIcon;
export const card = "rounded-card border border-border bg-surface";
export const input = "h-10 w-full rounded-[12px] border border-border-strong bg-surface px-3 text-small outline-none transition-colors placeholder:text-fg-subtle focus:border-fg";

/** Client pages encode the business id: Place ids are safe, but "cid:…" and "manual:lat,lng" are not. */
export const clientHref = (id: string) => `/clients/${encodeURIComponent(id)}`;

/** Names the client in the top bar's breadcrumb. */
export const Crumb = ({ name }: { name?: string }) => <PageCrumb page={name} />;

export function Avatar({ size = 40 }: { size?: number }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-[10px] bg-inverse text-inverse-fg" style={{ width: size, height: size }}>
      <Storefront weight="fill" style={{ width: size * 0.45, height: size * 0.45 }} />
    </span>
  );
}

export function Tag({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex h-6 max-w-full shrink-0 items-center truncate rounded-full bg-accent-soft px-2 text-caption font-medium text-accent">{children}</span>;
}

/**
 * A tiny line of how a number moved, oldest on the left. `lowerIsBetter` turns
 * it over (ranks), so up always means better. Null values (not found) sit at the bottom.
 */
export function Sparkline({ values, lowerIsBetter = false, width = 64, height = 22, label, className = "" }: { values: (number | null)[]; lowerIsBetter?: boolean; width?: number; height?: number; label: string; className?: string }) {
  const nums = values.filter((v): v is number => v != null);
  if (values.length < 2 || !nums.length) return null;
  const pad = 3;
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  const span = hi - lo || 1;
  const x = (i: number) => pad + (i / (values.length - 1)) * (width - pad * 2);
  const y = (v: number | null) => {
    if (v == null) return height - pad;
    const t = hi === lo ? 0.5 : (v - lo) / span;
    return pad + (lowerIsBetter ? t : 1 - t) * (height - pad * 2);
  };
  const pts = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  const last = values.length - 1;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label} className={`shrink-0 overflow-visible ${className}`}>
      <polyline points={pts.join(" ")} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last)} cy={y(values[last])} r="2.6" className="fill-accent" />
    </svg>
  );
}

/** Points up = better. `whole` rounds to whole points. */
export function Change({ value, whole = false, className = "" }: { value: number | null; whole?: boolean; className?: string }) {
  if (value === null || Math.abs(value) < (whole ? 0.5 : 0.05)) return null;
  const up = value > 0;
  return (
    <span className={`font-mono text-caption font-semibold whitespace-nowrap ${up ? "text-good" : "text-bad"} ${className}`}>
      <span aria-hidden>{up ? "▲" : "▼"}</span>
      <span className="sr-only">{up ? "Better by" : "Worse by"}</span>
      {Math.abs(value).toFixed(whole ? 0 : 1)}
    </span>
  );
}
