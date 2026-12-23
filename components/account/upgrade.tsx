import Link from "next/link";
import { featureName, PRO_PRICE, PRO_SCANS, type Feature } from "@/lib/server/entitlements";

const INCLUDED = [
  `${PRO_SCANS} scans a month on our DataForSEO key, unlimited on your own`,
  "GBP audits, AI visibility, citations and reviews",
  "Prospect reports and white-label share links",
  "Up to 5 team members",
  "Agents over MCP",
];

/** Shown in place of a tool the plan doesn't include. */
export function UpgradePrompt({ feature }: { feature?: Feature }) {
  return (
    <div className="mx-auto max-w-[560px] py-10">
      <div className="rounded-card border border-border bg-surface p-7">
        <h1 className="text-[28px] leading-[1.15] font-semibold tracking-[-.02em]">{feature ? `${featureName(feature)} ${feature === "gbp-audit" ? "is" : "are"} on Pro` : "Upgrade to Pro"}</h1>
        <p className="mt-3 text-body font-medium text-fg-muted">{PRO_PRICE}. Cancel any time.</p>
        <ul className="mt-5 space-y-2">
          {INCLUDED.map((line) => (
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
