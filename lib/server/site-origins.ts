/** SITE_ORIGINS ("https://heatmapseo.com,https://www.heatmapseo.com") as a list. No imports: auth.ts and tests load it. */
export const siteOrigins = (value: string | undefined): string[] =>
  (value ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
