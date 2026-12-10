/**
 * White-label branding: what an agency puts on the pages its clients see
 * (share links, the prospect report, PNG exports). One set per deployment,
 * kept server-side in the settings table so public pages can read it.
 *
 * No Next.js or browser imports: shared by the routes, the share page, the
 * Settings form and the tests.
 */

export interface Branding {
  /** Agency name, shown in place of the HeatmapSEO wordmark. */
  name: string | null;
  /** A small image as a data URL (PNG, JPEG, WebP, GIF or SVG). */
  logo: string | null;
  /** "#rrggbb". Used for the report's accents. */
  color: string | null;
  footerText: string | null;
  /** http(s) link the footer text points to. */
  footerUrl: string | null;
  /** Leave "Made with HeatmapSEO" off shared pages and exports. */
  hideBranding: boolean;
}

export const EMPTY_BRANDING: Branding = { name: null, logo: null, color: null, footerText: null, footerUrl: null, hideBranding: false };

export const MAX_NAME = 60;
export const MAX_FOOTER = 140;
export const MAX_URL = 300;
/** Characters of the data URL. About 90 KB of image: plenty for a logo at 2x header size. */
export const MAX_LOGO = 120_000;

const LOGO = /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+=*$/;
const HEX = /^#[0-9a-f]{6}$/i;

export class BrandingInputError extends Error {}

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").slice(0, max) : null);

function cleanUrl(v: unknown): string | null {
  const raw = text(v, MAX_URL);
  if (!raw) return null;
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Branding from untrusted JSON. `strict` (a save from the Settings page) throws
 * on a bad logo, colour or link instead of quietly dropping it.
 */
export function cleanBranding(v: unknown, strict = false): Branding {
  const b = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const fail = (msg: string) => {
    if (strict) throw new BrandingInputError(msg);
    return null;
  };

  let logo: string | null = null;
  if (typeof b.logo === "string" && b.logo) {
    if (b.logo.length > MAX_LOGO) logo = fail("The logo is too large. Use a smaller image (under about 90 KB).");
    else if (!LOGO.test(b.logo)) logo = fail("The logo must be a PNG, JPEG, WebP, GIF or SVG image.");
    else logo = b.logo;
  }

  let color: string | null = null;
  if (typeof b.color === "string" && b.color.trim()) color = HEX.test(b.color.trim()) ? b.color.trim().toLowerCase() : fail("The brand colour must look like #1a73e8.");

  let footerUrl: string | null = null;
  if (typeof b.footerUrl === "string" && b.footerUrl.trim()) footerUrl = cleanUrl(b.footerUrl) ?? fail("The footer link must be a web address.");

  return { name: text(b.name, MAX_NAME), logo, color, footerText: text(b.footerText, MAX_FOOTER), footerUrl, hideBranding: b.hideBranding === true || b.hideOpenLocal === true }; // hideOpenLocal: the name saved before the rename
}

/** Nothing set: public pages look exactly as they did before branding existed. */
export const isEmptyBranding = (b: Branding) => !b.name && !b.logo && !b.color && !b.footerText && !b.footerUrl && !b.hideBranding;

/** Black or white text, whichever reads better on the brand colour. */
export function onColor(hex: string): "#ffffff" | "#141414" {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.4 ? "#141414" : "#ffffff";
}
