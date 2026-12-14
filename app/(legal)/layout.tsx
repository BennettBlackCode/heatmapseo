import Link from "next/link";
import { hostedOnly } from "./hosted-only";

// Decided per request from the Worker's settings, never at build time.
export const dynamic = "force-dynamic";

/** Plain public pages (privacy, terms): readable without an account or the site password, on the hosted app only (./hosted-only.ts). */
export default function LegalLayout({ children }: LayoutProps<"/">) {
  hostedOnly();
  return (
    <div className="min-h-screen bg-[var(--surface)] text-[var(--fg)]">
      <div className="mx-auto max-w-[680px] px-5 py-14 md:py-20">
        <Link href="/" className="text-[15px] font-semibold tracking-[-.01em]">
          HeatmapSEO
        </Link>
        <article className="mt-10 space-y-5 text-[15px] leading-[1.7] [&_h1]:text-[34px] [&_h1]:leading-[1.15] [&_h1]:font-semibold [&_h1]:tracking-[-.02em] [&_h2]:pt-4 [&_h2]:text-[19px] [&_h2]:font-semibold [&_a]:underline [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
          {children}
        </article>
      </div>
    </div>
  );
}
