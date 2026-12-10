"use client";

import { createContext, useContext } from "react";
import { MapPin } from "@phosphor-icons/react";
import { focusRing } from "@/components/ui/controls";
import { EMPTY_BRANDING, onColor, type Branding } from "@/lib/branding/types";

const Ctx = createContext<Branding>(EMPTY_BRANDING);

/** The agency's branding for everything inside. */
export const useBranding = () => useContext(Ctx);

/** The brand colour as CSS variables: it takes over the accent, so badges and highlights follow it. */
export function brandStyle(b: Branding): React.CSSProperties | undefined {
  if (!b.color) return undefined;
  return { "--accent": b.color, "--accent-fg": onColor(b.color), "--accent-soft": `color-mix(in oklab, ${b.color} 14%, var(--surface))`, "--brand": b.color } as React.CSSProperties;
}

/**
 * Hands the branding down and applies its colour. `display: contents` keeps the
 * wrapper out of the layout; the variables still reach every child.
 */
export function BrandingProvider({ value, children }: { value: Branding; children: React.ReactNode }) {
  return (
    <Ctx.Provider value={value}>
      <div className="contents" style={brandStyle(value)}>
        {children}
      </div>
    </Ctx.Provider>
  );
}

function HeatmapMark() {
  return (
    <span className="inline-flex items-center gap-1.5 text-small font-medium">
      <span className="grid size-5 place-items-center rounded-full bg-inverse text-inverse-fg">
        <MapPin weight="fill" className="size-3" />
      </span>
      HeatmapSEO
    </span>
  );
}

/**
 * The mark in a shared page's header: the agency's logo, else its name with an
 * initial in the brand colour, else HeatmapSEO. Hidden entirely when HeatmapSEO
 * branding is off and nothing else is set.
 */
export function BrandMark({ branding }: { branding?: Branding }) {
  const ctx = useBranding();
  const b = branding ?? ctx;
  if (b.logo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={b.logo} alt={b.name ?? "Logo"} className="block h-7 w-auto max-w-[180px] object-contain object-left" />;
  }
  if (b.name) {
    return (
      <span className="inline-flex min-w-0 items-center gap-2 text-small font-semibold">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-inverse text-[12px] font-semibold text-inverse-fg" style={b.color ? { background: b.color, color: onColor(b.color) } : undefined}>
          {b.name.slice(0, 1).toUpperCase()}
        </span>
        <span className="truncate">{b.name}</span>
      </span>
    );
  }
  if (b.hideBranding) return null;
  return <HeatmapMark />;
}

const hostOf = (url: string) => {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).host;
  } catch {
    return url;
  }
};

/**
 * The agency credit on share views: a small "Prepared by" over the agency's mark,
 * the mark linked to its site when one is set. A custom footer line that says more
 * than that is kept under it. Without agency branding, just the mark.
 */
export function BrandCredit() {
  const b = useBranding();
  if (!b.name && !b.logo) return <BrandMark />;
  const mark = b.footerUrl ? (
    <a href={b.footerUrl} target="_blank" rel="noreferrer" className={`flex w-fit min-w-0 rounded-md hover:opacity-80 ${focusRing}`}>
      <BrandMark />
    </a>
  ) : (
    <BrandMark />
  );
  const extra = b.footerText && b.footerText.trim().toLowerCase() !== `prepared by ${b.name ?? ""}`.trim().toLowerCase() ? b.footerText : null;
  // A name mark starts with a 24px initial and an 8px gap: the label lines up with the name.
  return (
    <>
      <span className={`block text-micro text-fg-subtle ${b.logo ? "" : "pl-8"}`}>Prepared by</span>
      {mark}
      {extra && <span className="block truncate text-caption text-fg-muted">{extra}</span>}
    </>
  );
}

/** The footer of a shared page: the agency's line and link, and "Made with HeatmapSEO" unless that is turned off. */
export function BrandFooter({ branding, className = "" }: { branding?: Branding; className?: string }) {
  const ctx = useBranding();
  const b = branding ?? ctx;
  const credit = !b.hideBranding && (b.name || b.logo);
  if (!b.footerText && !b.footerUrl && !credit) return null;
  const line = b.footerText ?? (b.footerUrl ? hostOf(b.footerUrl) : null);
  return (
    <footer className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border pt-4 text-small font-medium ${className}`}>
      {line ? (
        b.footerUrl ? (
          <a href={b.footerUrl} target="_blank" rel="noreferrer" className={`rounded underline decoration-border-strong underline-offset-2 hover:decoration-fg ${focusRing}`}>
            {line}
          </a>
        ) : (
          <span>{line}</span>
        )
      ) : (
        <span />
      )}
      {credit && (
        <span className="inline-flex items-center gap-1.5">
          <MapPin weight="fill" className="size-3.5" /> Made with HeatmapSEO
        </span>
      )}
    </footer>
  );
}
