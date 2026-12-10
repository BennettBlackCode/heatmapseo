"use client";

import { PageCrumb } from "@/components/shell-context";

export const prospectHref = (id: string) => `/tools/prospects/${encodeURIComponent(id)}`;

/** Names the page in the top bar's breadcrumb. */
export const Crumb = ({ page }: { page?: string }) => <PageCrumb page={page} />;
