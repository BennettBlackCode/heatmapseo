"use client";

import { PageCrumb } from "@/components/shell-context";
import Link from "next/link";
import { Star } from "@phosphor-icons/react";
import { btnPrimary } from "@/components/gbp-audit/report";

export { btnGhost, btnPrimary, card } from "@/components/gbp-audit/report";

/** Names the page in the top bar's breadcrumb. */
export const Crumb = ({ page }: { page?: string }) => <PageCrumb page={page} />;

export function Notice({ title, children, href = "/tools/reviews", action = "All runs" }: { title: string; children?: React.ReactNode; href?: string; action?: string }) {
  return (
    <div className="grid min-h-[60dvh] place-items-center p-8 text-center">
      <div className="max-w-[380px]">
        <div className="mx-auto grid size-12 place-items-center rounded-full bg-chip">
          <Star weight="fill" className="size-5" />
        </div>
        <h1 className="mt-4 text-h2 font-semibold">{title}</h1>
        {children && <p className="mt-1.5 text-small leading-[1.5] text-fg-muted">{children}</p>}
        <Link href={href} className={`${btnPrimary} mt-5`}>
          {action}
        </Link>
      </div>
    </div>
  );
}
