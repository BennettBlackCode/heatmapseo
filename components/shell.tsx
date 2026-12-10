"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { List } from "@phosphor-icons/react";
import { useWorkspace } from "@/components/account/workspace";
import { ShellContext, useCrumbLeaf } from "@/components/shell-context";
import { Sidebar } from "@/components/sidebar";
import { useStartSupportChat } from "@/components/support-chat";
import { focusRing } from "@/components/ui/controls";
import { PAGE_ACTIONS_ID } from "@/components/ui/page-actions";
import { useProvider } from "@/lib/geogrid/hooks";

/** Where each section lives. The longest matching path wins. */
const SECTIONS: [path: string, label: string][] = [
  ["/tools/geogrid", "Scans"],
  ["/tools/citations", "Citations"],
  ["/tools/reviews", "Reviews"],
  ["/tools/gbp-audit", "GBP audit"],
  ["/tools/ai-visibility", "AI visibility"],
  ["/tools/prospects", "Prospects"],
  ["/clients", "Clients"],
  ["/settings", "Settings"],
  ["/upgrade", "Upgrade"],
  ["/admin", "Admin"],
];
/** Pages under a section that don't name themselves. */
const PAGES: Record<string, string> = {
  "/tools/geogrid/new": "New scan",
  "/tools/ai-visibility/new": "New check",
  "/settings/team": "Team",
  "/settings/api-keys": "API keys",
  "/settings/billing": "Billing",
  "/settings/whitelabel": "Whitelabel",
};

function useCrumb(path: string) {
  const leaf = useCrumbLeaf();
  const section = SECTIONS.find(([p]) => path === p || path.startsWith(`${p}/`));
  if (!section) return { section: "Overview", href: "/", page: null };
  const page = path === section[0] ? null : (leaf ?? PAGES[path] ?? null);
  return { section: section[1], href: section[0], page };
}

function TopBar({ onMenu, open }: { onMenu: () => void; open: boolean }) {
  const path = usePathname();
  const ws = useWorkspace();
  const { section, href, page } = useCrumb(path);
  return (
    <header className="sticky top-0 z-30 flex h-[60px] shrink-0 items-center gap-2.5 border-b border-line bg-bg/85 px-4 backdrop-blur-[14px] nav:h-16 nav:gap-3 nav:px-8">
      {/* Same side padding as <main>, so the page's actions line up with its content. */}
      <div className="flex w-full min-w-0 items-center gap-2.5 nav:gap-3">
        <button type="button" aria-label="Menu" aria-expanded={open} aria-controls="app-sidebar" onClick={onMenu} className={`grid size-10 shrink-0 place-items-center rounded-[10px] border border-border-strong bg-surface nav:hidden ${focusRing}`}>
          <List className="size-[18px]" />
        </button>
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[14.5px] text-fg-subtle">
          {ws && (
            <>
              <span className="truncate max-nav:hidden">{ws.name}</span>
              <span aria-hidden className="text-icon max-nav:hidden">/</span>
            </>
          )}
          {page ? (
            <>
              <Link href={href} className={`rounded whitespace-nowrap hover:text-fg max-nav:hidden ${focusRing}`}>
                {section}
              </Link>
              <span aria-hidden className="text-icon max-nav:hidden">/</span>
              <b className="truncate font-semibold text-fg max-nav:font-head max-nav:text-[18px] max-nav:font-medium max-nav:tracking-[-.02em]">{page}</b>
            </>
          ) : (
            <b className="truncate font-semibold text-fg max-nav:font-head max-nav:text-[18px] max-nav:font-medium max-nav:tracking-[-.02em]">{section}</b>
          )}
        </nav>
        <div id={PAGE_ACTIONS_ID} className="ml-auto flex shrink-0 items-center gap-3 empty:hidden max-nav:hidden" />
      </div>
    </header>
  );
}

/**
 * The app frame: sidebar, sticky top bar, then the page.
 * `fill` is for full-bleed pages (maps): the page fills what is left of the screen and never page-scrolls.
 */
export function Shell({ children, fill = false }: { children: React.ReactNode; fill?: boolean }) {
  const path = usePathname();
  const demo = useProvider() === "mock";
  useStartSupportChat();
  const [open, setOpen] = useState(false);
  // The drawer closes when a link in it is followed, and on Escape.
  const [seen, setSeen] = useState(path);
  if (seen !== path) {
    setSeen(path);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <ShellContext.Provider value={{ demo }}>
      <div className={`grid grid-cols-1 nav:grid-cols-[256px_minmax(0,1fr)] ${fill ? "fixed inset-0 grid-rows-[minmax(0,1fr)] overflow-hidden" : "min-h-dvh"}`}>
        <Sidebar open={open} />
        {open && <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="fixed inset-0 z-40 bg-scrim nav:hidden" />}
        <div className={`flex min-w-0 flex-col ${fill ? "min-h-0" : ""}`}>
          <TopBar open={open} onMenu={() => setOpen((v) => !v)} />
          {fill ? <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden">{children}</main> : <main className="w-full px-4 pt-[22px] pb-14 nav:px-8 nav:pt-8 nav:pb-[72px]">{children}</main>}
        </div>
      </div>
    </ShellContext.Provider>
  );
}
