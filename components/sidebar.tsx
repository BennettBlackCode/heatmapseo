"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/icon";
import { DemoBadge, focusRing } from "@/components/ui/controls";
import { ThemeToggle } from "@/components/theme-toggle";
import { resetSupportChat } from "@/components/support-chat";
import { useWorkspace } from "@/components/account/workspace";
import { authClient, reloadTo } from "@/lib/auth/client";
import { useClients } from "@/lib/clients/store";
import { can, PRO_PRICE, rulesFor, type Feature } from "@/lib/server/entitlements";
import { useProvider, useScans } from "@/lib/geogrid/hooks";
import { spendThisMonth } from "@/lib/geogrid/portfolio";
import { fmtUsd } from "@/tools/geogrid/grid";
import { tools } from "@/tools/registry";

type Item = { href: string; label: string; icon: string; count?: number; soon?: boolean; locked?: boolean };

/** Only pages that exist. Unbuilt tools are listed as "soon" but aren't links. */
const workspaceItems = (scanCount?: number, clientCount?: number): Item[] => [
  { href: "/", label: "Overview", icon: "SquaresFour" },
  { href: "/clients", label: "Clients", icon: "UsersThree", count: clientCount },
  ...tools.filter((t) => t.group === "workspace").map((t) => ({ href: `/tools/${t.id}`, label: t.name, icon: t.icon, count: t.id === "geogrid" ? scanCount : undefined })),
];
const toolItems = (group: "tools" | "growth", locked: (id: string) => boolean): Item[] =>
  tools.filter((t) => t.group === group).map((t) => ({ href: `/tools/${t.id}`, label: t.name, icon: t.icon, soon: t.status === "soon", locked: locked(t.id) }));

function NavItem({ item, active }: { item: Item; active: boolean }) {
  const body = (
    <>
      <Icon name={item.icon} weight="regular" className={`size-[19px] shrink-0 ${active ? "text-accent" : "text-icon"}`} />
      {item.label}
      {!!item.count && <span className={`ml-auto rounded-full px-[7px] font-mono text-[12px] leading-5 ${active ? "bg-accent-soft text-accent-strong" : "bg-line text-fg-subtle"}`}>{item.count}</span>}
      {item.soon && <span className="ml-auto rounded-full border border-dashed border-border-strong px-[7px] text-[10.5px] text-fg-subtle">soon</span>}
      {item.locked && <Icon name="LockSimple" weight="regular" className="ml-auto size-3.5 text-icon" />}
    </>
  );
  const base = "flex h-[38px] items-center gap-[11px] rounded-[10px] border px-2.5 text-nav tracking-[-.01em]";
  // Not built yet: shown so the roadmap is visible, but nothing to click through to.
  if (item.soon) return <span className={`${base} cursor-default border-transparent text-fg-subtle`}>{body}</span>;
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined} className={`${base} transition-colors ${focusRing} ${active ? "border-line bg-surface text-fg-strong shadow-card" : "border-transparent text-fg hover:bg-line"}`}>
      {body}
    </Link>
  );
}

function Section({ title, items, path }: { title: string; items: Item[]; path: string }) {
  return (
    <>
      <div className="mx-2.5 mt-[18px] mb-1.5 text-[13px] text-icon">{title}</div>
      <nav className="grid gap-0.5">{items.map((i) => <NavItem key={i.href} item={i} active={i.href === "/" ? path === "/" : path.startsWith(i.href)} />)}</nav>
    </>
  );
}

/** The dot-grid mark from the landing page. */
export function LogoMark() {
  // The heatmapseo.com favicon: a blue tile with a 3x3 grid and a green centre.
  const fill = (i: number) => (i === 4 ? "#12B76A" : i % 2 ? "#6F84FF" : "#FFFFFF");
  return (
    <svg className="size-full" viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#3D5AFE" />
      {Array.from({ length: 9 }, (_, i) => (
        <rect key={i} x={6.5 + (i % 3) * 7} y={6.5 + Math.floor(i / 3) * 7} width="5" height="5" rx="1.5" fill={fill(i)} />
      ))}
    </svg>
  );
}
export const logoTile = "grid shrink-0 place-items-center overflow-hidden rounded-[10px] shadow-card";

/**
 * This month's spend from the server's ledger (every tool, every way a run can start).
 * Null until it answers, or when there is no ledger: the sidebar then adds up scan costs itself.
 */
function useLedger(refreshKey: string) {
  const [ledger, setLedger] = useState<{ monthUsd: number; capUsd: number | null } | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/settings/budget")
      .then((r) => r.json() as Promise<{ ledger?: boolean; monthUsd?: number; capUsd?: number | null }>)
      .then((j) => alive && setLedger(j.ledger && typeof j.monthUsd === "number" ? { monthUsd: j.monthUsd, capUsd: j.capUsd ?? null } : null))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [refreshKey]);
  return ledger;
}

const initials = (name: string) =>
  name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** Who is signed in, and the way out. */
function Account() {
  const ws = useWorkspace();
  const [busy, setBusy] = useState(false);
  if (!ws) return null;
  const name = ws.user.name || ws.user.email;
  return (
    <div className="mt-2.5 flex items-center gap-2.5 border-t border-line px-1.5 pt-2">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft font-head text-[12px] leading-none font-semibold text-accent-strong">{initials(name)}</span>
      <div className="min-w-0 flex-1 leading-tight">
        <b className="block truncate text-small font-semibold" title={ws.user.email}>
          {name}
        </b>
        <small className="block truncate text-caption text-fg-subtle" title={ws.name}>
          {ws.plan === "selfhost" ? ws.name : `${ws.name} · ${rulesFor(ws.plan).name}`}
        </small>
      </div>
      <ThemeToggle />
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          resetSupportChat();
          await authClient.signOut().catch(() => undefined);
          reloadTo("/sign-in");
        }}
        aria-label="Sign out"
        title="Sign out"
        className={`grid size-[34px] shrink-0 place-items-center rounded-lg text-fg-subtle transition-colors hover:bg-line hover:text-accent-strong ${focusRing}`}
      >
        <Icon name="SignOut" weight="regular" className="size-[18px]" />
      </button>
    </div>
  );
}

const sideCard = `mt-2.5 block rounded-xl border border-line bg-surface px-3.5 py-3 text-small shadow-card transition-colors hover:border-border-strong ${focusRing}`;

/** The app's sidebar. Below the `nav` width it is a drawer: `open` slides it in. */
export function Sidebar({ open = false }: { open?: boolean }) {
  const path = usePathname();
  const ws = useWorkspace();
  const locked = (id: string) => !!ws && !can(ws.plan, id as Feature);
  const { scans, loaded } = useScans();
  const provider = useProvider();
  const clients = useClients();
  const workspace = workspaceItems(loaded ? scans.length : undefined, clients.loaded ? clients.clients.length : undefined);
  const spend = spendThisMonth(scans);
  // Ask again when a scan is added, and on every move between pages (an audit or a settings change may have happened).
  const ledger = useLedger(`${scans.length}:${path}`);
  const used = ledger?.capUsd ? Math.min(1, ledger.monthUsd / ledger.capUsd) : null;
  return (
    <aside
      id="app-sidebar"
      className={`scroll-quiet z-50 flex h-dvh flex-col overflow-y-auto border-r border-line bg-sidebar px-3 pt-4 pb-3.5 max-nav:fixed max-nav:inset-y-0 max-nav:left-0 max-nav:w-[284px] max-nav:transition-[transform,visibility] max-nav:duration-300 max-nav:ease-[cubic-bezier(.2,.7,.2,1)] motion-reduce:transition-none nav:sticky nav:top-0 ${open ? "max-nav:shadow-float" : "max-nav:invisible max-nav:-translate-x-full"}`}
    >
      <Link href="/" className={`flex items-center gap-2.5 rounded-[10px] px-1.5 pt-0.5 pb-3.5 font-head text-[19px] tracking-[-.02em] ${focusRing}`}>
        <span className={`${logoTile} size-[38px]`}>
          <LogoMark />
        </span>
        HeatmapSEO
      </Link>

      <Section title="Workspace" items={workspace} path={path} />
      <Section title="Tools" items={toolItems("tools", locked)} path={path} />
      <Section title="Growth" items={toolItems("growth", locked)} path={path} />

      <div className="min-h-4 flex-1" />
      {provider === "mock" && <DemoBadge top className="mb-2 ml-1.5 self-start" />}
      <nav className="grid gap-0.5">
        <NavItem item={{ href: "/settings", label: "Settings", icon: "GearSix" }} active={path.startsWith("/settings")} />
      </nav>
      {ws?.plan === "free" && (
        <Link href="/upgrade" className={sideCard}>
          <b className="block font-semibold">{ws.scansLeft === 0 ? "No free scans left" : `${ws.scansLeft} free scan${ws.scansLeft === 1 ? "" : "s"} left`}</b>
          <small className="mt-0.5 block text-caption font-semibold text-accent-strong">Get Pro, {PRO_PRICE}</small>
        </Link>
      )}
      {/* Included scans on our key: this month's count. Opens Billing. */}
      {ws?.month && provider === "dataforseo" && (
        <Link href="/settings/billing" className={sideCard}>
          <b className="flex justify-between gap-2 font-semibold">
            Scans this month
            <span className="font-mono">
              {ws.month.used}/{ws.month.included}
            </span>
          </b>
          <small className="mt-0.5 block text-caption text-fg-subtle">Resets {ws.month.resets}</small>
          <span className="mt-[9px] block h-[5px] overflow-hidden rounded-full bg-line">
            <span className={`block h-full rounded-full ${ws.month.used >= ws.month.included ? "bg-bad" : "bg-accent"}`} style={{ width: `${Math.max(2, Math.min(100, (ws.month.used / Math.max(1, ws.month.included)) * 100))}%` }} />
          </span>
        </Link>
      )}
      {/* Real money only: what the workspace's own DataForSEO key was charged this month. Hidden on demo data and on our key. Opens Settings, where the cap is. */}
      {provider === "dataforseo" && loaded && ws?.ownKey && (
        <Link href="/settings" className={sideCard}>
          <b className="flex justify-between gap-2 font-semibold">
            DataForSEO spend
            <span className="font-mono">
              {!ledger && spend.estimated ? "≈ " : ""}
              {fmtUsd(ledger ? ledger.monthUsd : spend.usd)}
            </span>
          </b>
          <small className="mt-0.5 block text-caption text-fg-subtle">
            This month,{" "}
            {ledger?.capUsd != null ? (
              <>
                of <span className="font-mono">{fmtUsd(ledger.capUsd)}</span>
              </>
            ) : (
              <>
                <span className="font-mono">{spend.scans}</span> scan{spend.scans === 1 ? "" : "s"}
              </>
            )}
          </small>
          {used != null && (
            <span className="mt-[9px] block h-[5px] overflow-hidden rounded-full bg-line">
              <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.max(2, used * 100)}%` }} />
            </span>
          )}
        </Link>
      )}
      <Account />
    </aside>
  );
}
