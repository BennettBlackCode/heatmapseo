import { MapPin } from "@phosphor-icons/react/dist/ssr";

/** "Made with HeatmapSEO" on links shared from a free workspace: a small fixed badge that links home. */
export function MadeWithBadge() {
  return (
    <a
      href="https://heatmapseo.com/?ref=share"
      target="_blank"
      rel="noreferrer"
      className="fixed right-4 bottom-4 z-50 inline-flex h-9 items-center gap-1.5 rounded-full border border-border-strong bg-surface px-3.5 text-small font-medium text-fg shadow-float transition-colors hover:bg-hover print:hidden"
    >
      <MapPin weight="fill" className="size-3.5 text-accent" />
      Made with HeatmapSEO
    </a>
  );
}
