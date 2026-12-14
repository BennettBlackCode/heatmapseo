import Link from "next/link";
import { PRO_PRICE, subscribed, type Plan } from "@/lib/server/entitlements";
import { BillingButton } from "./checkout";

/** The plans side by side. Without billing (a self-host) the included scans run on the install's own key. */
const rows = (billing: boolean): [string, string, string][] => [
  [billing ? "Scans on our DataForSEO key" : "Scans on this install's DataForSEO key", "3 in total", "300 a month"],
  ["With your own DataForSEO key", "–", "Unlimited, at cost"],
  ["Grid size", "Up to 9×9", "Up to 21×21 on your own key"],
  ["Repeating scans", "–", "Included"],
  ["GBP audit, AI visibility, citations, reviews", "–", "Included"],
  ["Prospect reports", "–", "Included"],
  ["Share links", "HeatmapSEO badge", "White label"],
  ["Team members", "Just you", "Up to 5"],
  ["Agents (MCP)", "–", "Included"],
];

/** A self-host has no price and nothing "on us", so its Free plan heading says what Pro adds instead. */
const SELF_HOSTED_FREE: [string, string] = ["You're on the Free plan", "Pro unlocks every tool, repeating scans, white-label share links and a team of up to 5."];

const HEAD: Record<Plan, [string, string]> = {
  free: [`Unlimited Google Maps rank tracking for ${PRO_PRICE}`, "300 scans on us every month, or add your own key for unlimited."],
  pro: ["You're on Pro", "Everything is unlocked. Connect your own DataForSEO key in Settings for unlimited scans."],
  lifetime: ["You're on Lifetime", "Everything is unlocked for this workspace, for good."],
};

/**
 * `billing`: Stripe is set up. Without it (a self-host) there is no checkout, so the offer says who
 * sets plans instead: an admin (ADMIN_EMAILS) at /admin, or whoever runs the install with scripts/set-plan.sh.
 */
export function UpgradeOffer({ plan, manager, billing = true, admin = false }: { plan: Plan; manager: boolean; billing?: boolean; admin?: boolean }) {
  const [title, sub] = plan === "free" && !billing ? SELF_HOSTED_FREE : HEAD[plan];
  return (
    <div className="mx-auto max-w-[820px]">
      <h1 className="text-[34px] leading-[1.1] font-medium tracking-[-.03em] md:text-display">{title}</h1>
      <p className="mt-3 text-body font-medium text-fg-muted">{sub}</p>

      <div className="mt-6 overflow-x-auto rounded-card border border-border bg-surface">
        <table className="w-full min-w-[520px] text-left text-small">
          <thead>
            <tr className="border-b border-border">
              <th className="px-5 py-3.5 font-semibold" />
              <th className="px-4 py-3.5 font-semibold">Free</th>
              <th className="px-4 py-3.5 font-semibold">
                Pro {billing && <span className="font-mono font-medium text-fg-muted">{PRO_PRICE}</span>}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows(billing).map(([what, free, pro]) => (
              <tr key={what} className="border-b border-border last:border-0">
                <td className="px-5 py-3 font-medium">{what}</td>
                <td className="px-4 py-3 font-medium text-fg-muted">{free}</td>
                <td className="px-4 py-3 font-semibold">{pro}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-small font-medium text-fg-subtle">Included scans are 9×9 grids and reset on the 1st of each month. Unused scans don&apos;t roll over. Scans on your own key are billed by DataForSEO, about $0.05 for a 9×9.</p>

      {plan !== "lifetime" && !billing && (
        <div className="mt-6 rounded-card border border-border bg-surface p-5">
          <p className="text-body font-medium">Billing isn&apos;t set up on this install, so plans are set by hand.</p>
          {admin ? (
            <p className="mt-2 text-small font-medium text-fg-muted">
              You&apos;re an admin, so you can change any workspace&apos;s plan in{" "}
              <Link href="/admin" className="font-semibold text-accent-strong hover:underline">
                Admin
              </Link>
              .
            </p>
          ) : (
            <p className="mt-2 text-small font-medium text-fg-muted">
              Whoever runs it can change the plan in Admin, once their email is in <code className="font-code">ADMIN_EMAILS</code>, or with <code className="font-code">scripts/set-plan.sh</code>.
            </p>
          )}
        </div>
      )}

      {plan !== "lifetime" && billing && (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          {manager ? (
            <BillingButton portal={subscribed(plan)} className="btn-primary inline-flex h-11 items-center justify-center rounded-xl px-6 text-body font-semibold">
              {subscribed(plan) ? "Manage billing" : `Get Pro, ${PRO_PRICE}`}
            </BillingButton>
          ) : (
            <p className="text-body font-medium">Ask the workspace owner to {subscribed(plan) ? "change the plan" : "upgrade"}.</p>
          )}
        </div>
      )}
    </div>
  );
}
