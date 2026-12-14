import Link from "next/link";
import { billingReady } from "@/lib/server/billing";
import { billingEnv } from "@/lib/server/billing-env";
import { featureName, PRO_PRICE, type Feature } from "@/lib/server/entitlements";

/** What Pro includes. Without billing (a self-host) the included scans run on the install's own key. */
const included = (billing: boolean) => [
  `300 scans a month on ${billing ? "our" : "this install's"} DataForSEO key, unlimited on your own`,
  "GBP audits, AI visibility, citations and reviews",
  "Prospect reports and white-label share links",
  "Up to 5 team members",
  "Agents over MCP",
];

/** Shown in place of a tool the plan doesn't include. A server component: it checks billing itself. */
export function UpgradePrompt({ feature }: { feature?: Feature }) {
  const billing = billingReady(billingEnv());
  return (
    <div className="mx-auto max-w-[560px] py-10">
      <div className="rounded-card border border-border bg-surface p-7">
        <h1 className="text-[28px] leading-[1.15] font-semibold tracking-[-.02em]">{feature ? `${featureName(feature)} ${feature === "gbp-audit" ? "is" : "are"} on Pro` : "Upgrade to Pro"}</h1>
        <p className="mt-3 text-body font-medium text-fg-muted">{billing ? `${PRO_PRICE}. Cancel any time.` : "Plans on this install are set by its admin."}</p>
        <ul className="mt-5 space-y-2">
          {included(billing).map((line) => (
            <li key={line} className="flex items-center gap-2.5 text-small font-medium">
              <span className="size-1.5 shrink-0 rounded-full bg-accent" />
              {line}
            </li>
          ))}
        </ul>
        <Link href="/upgrade" className="mt-6 inline-flex h-10 items-center justify-center rounded-[10px] btn-primary px-5 text-small font-semibold">
          See Pro
        </Link>
      </div>
    </div>
  );
}
