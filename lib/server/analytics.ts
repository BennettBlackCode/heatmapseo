import { envOnly } from "@/tools/geogrid/providers";

/** The Google Analytics measurement ID sign-ups are counted under (GOOGLE_ANALYTICS_ID), or undefined: no tag is loaded. */
export function analyticsId(): string | undefined {
  const id = envOnly("GOOGLE_ANALYTICS_ID");
  return id && /^G-[A-Z0-9]{4,20}$/.test(id) ? id : undefined;
}

/** Someone joining a team they were invited to isn't a new customer, and their link carries their email address. */
export const isInvite = (next: string | undefined, email?: string) => !!email || !!next?.startsWith("/accept-invite/");
