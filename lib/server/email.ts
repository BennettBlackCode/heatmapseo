/**
 * Email: the sender, and every template (account, billing, tips, the weekly
 * portfolio update). Which ones go out, and when, is lib/server/lifecycle.ts.
 *
 * Each install brands its own mail: EMAIL_BRAND (the name in the header and
 * subjects, default "HeatmapSEO"), EMAIL_ACCENT (button colour) and EMAIL_FROM.
 * A self-host sends from its own Cloudflare Email Service domain, as itself.
 *
 * Sent through Cloudflare Email Service when the Worker has a `send_email`
 * binding named EMAIL (wrangler.jsonc, `remote: true`); heatmapseo.com is
 * onboarded. The call is `env.EMAIL.send({ to: [address], from: "HeatmapSEO
 * <hello@heatmapseo.com>", reply_to?, subject, text, html })`, which returns
 * `{ messageId }`. Empty fields are stripped first.
 *
 * Without the binding (or under `next dev`, where it isn't wired up) mail is
 * logged instead, so sign-up still works: the subject, the recipient and the
 * link, which can be opened from the console (`wrangler tail` on a deployed
 * Worker). With a binding that can't send yet, the link is logged only outside
 * production or with EMAIL_LOG_LINKS=1.
 *
 * No Next.js imports.
 */

import { PRO_PRICE, PRO_SCANS } from "./entitlements";

export interface Email {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** The one link in the message, for the console fallback. */
  link?: string;
  replyTo?: string;
}

export interface EmailSender {
  readonly kind: "cloudflare" | "console";
  send(email: Email): Promise<void>;
}

/** The slice of the Email Service binding used here. */
interface SendEmailBinding {
  send(message: { to: string[]; from: string; reply_to?: string; subject: string; html?: string; text?: string }): Promise<{ messageId?: string }>;
}

export interface EmailEnv {
  EMAIL?: unknown;
  /** The product name in emails. Default "HeatmapSEO". */
  EMAIL_BRAND?: string;
  /** Button colour, "#rrggbb". Default near-black. */
  EMAIL_ACCENT?: string;
  /** The app's public URL, for links in emails. */
  BETTER_AUTH_URL?: string;
  /** "HeatmapSEO <hello@heatmapseo.com>" or a bare address. */
  EMAIL_FROM?: string;
  EMAIL_LOG_LINKS?: string;
  NODE_ENV?: string;
}

export const DEFAULT_FROM = "HeatmapSEO <hello@heatmapseo.com>";

/** "Name <a@b.c>" → { name, email }; a bare address stays a string. */
export function parseFrom(from: string): string | { email: string; name: string } {
  const m = /^\s*(.+?)\s*<([^>]+)>\s*$/.exec(from);
  return m ? { name: m[1].replace(/^"|"$/g, ""), email: m[2].trim() } : from.trim();
}

/** The binding rejects empty fields, so they are left out. */
function withoutEmpty<T extends object>(message: T): T {
  return Object.fromEntries(Object.entries(message).filter(([, v]) => v !== undefined && v !== null && v !== "")) as T;
}

const isBinding = (v: unknown): v is SendEmailBinding => !!v && typeof (v as SendEmailBinding).send === "function";

/** The sending domain isn't onboarded yet: the binding exists but can't send. Mail is logged instead. */
const NOT_SET_UP = new Set(["E_SENDER_DOMAIN_NOT_AVAILABLE", "E_SENDER_DOMAIN_NOT_CONFIGURED", "E_EMAIL_SENDING_NOT_READY", "E_SENDER_NOT_VERIFIED"]);

export function emailSender(env: EmailEnv): EmailSender {
  const from = env.EMAIL_FROM?.trim() || DEFAULT_FROM;
  const showLinks = env.EMAIL_LOG_LINKS === "1" || (env.NODE_ENV ?? process.env.NODE_ENV) !== "production";
  const log = (email: Email, why: string, link = showLinks) => console.log(`[email] (${why}, not sent) to=${email.to} subject="${email.subject}"${link && email.link ? `\n[email] link: ${email.link}` : ""}`);
  if (isBinding(env.EMAIL)) {
    const binding = env.EMAIL;
    return {
      kind: "cloudflare",
      async send(email) {
        // Outside production the link is printed too: under `pnpm dev` the binding is a local stand-in that delivers nowhere.
        if (showLinks && email.link) console.log(`[email] to=${email.to} subject="${email.subject}"\n[email] link: ${email.link}`);
        try {
          await binding.send(withoutEmpty({ to: [email.to], from, reply_to: email.replyTo, subject: email.subject, html: email.html, text: email.text }));
        } catch (e) {
          const code = (e as { code?: string })?.code;
          if (code && NOT_SET_UP.has(code)) return log(email, `Email Service not set up: ${code}`);
          console.error(`[email] send failed${code ? ` (${code})` : ""}: ${e instanceof Error ? e.message : e}`);
          throw new Error("We couldn't send the email. Try again in a minute.");
        }
      },
    };
  }
  // No binding at all (a self-host without email): the log is the only place the link can go, or nobody could
  // confirm their address. Only people with access to the Worker's logs can read it.
  return { kind: "console", send: async (email) => log(email, "no EMAIL binding", true) };
}

/* ───────────── Brand ───────────── */

export interface Brand {
  name: string;
  accent: string;
  /** The app's public URL, no trailing slash. */
  url: string;
}

export const DEFAULT_BRAND: Brand = { name: "HeatmapSEO", accent: "#18181b", url: "https://app.heatmapseo.com" };

export function brandOf(env: EmailEnv): Brand {
  const accent = env.EMAIL_ACCENT?.trim();
  return {
    name: env.EMAIL_BRAND?.trim() || DEFAULT_BRAND.name,
    accent: accent && /^#[0-9a-f]{6}$/i.test(accent) ? accent : DEFAULT_BRAND.accent,
    url: (env.BETTER_AUTH_URL?.trim() || DEFAULT_BRAND.url).replace(/\/+$/, ""),
  };
}

/* ───────────── Templates ───────────── */

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The wordmark: HeatmapSEO keeps its two-tone mark, any other brand is its name. */
const mark = (b: Brand) => (b.name === "HeatmapSEO" ? 'Heatmap<span style="color:#3d5afe">SEO</span>' : esc(b.name));

interface Layout {
  title: string;
  /** HTML paragraphs (already escaped). */
  body: string;
  /** Extra HTML under the body: a table, a list. */
  extra?: string;
  button?: { label: string; url: string };
  footer?: string;
  /** Marketing and reports only: where to turn this kind of email off. */
  unsubscribe?: { label: string; url: string };
}

/** Plain, branded HTML that renders the same in every client: one column, at most one button. */
function layout(b: Brand, o: Layout) {
  const p = (html: string) => html.split("\n\n").map((x) => `<p style="margin:0 0 12px">${x}</p>`).join("");
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(o.title)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;padding:32px">
<tr><td style="font-size:15px;font-weight:700;letter-spacing:-.01em;padding-bottom:24px">${mark(b)}</td></tr>
<tr><td style="font-size:22px;font-weight:650;letter-spacing:-.02em;line-height:1.25;padding-bottom:12px">${esc(o.title)}</td></tr>
<tr><td style="font-size:15px;line-height:1.55;padding-bottom:12px">${p(o.body)}</td></tr>
${o.extra ? `<tr><td style="padding-bottom:16px">${o.extra}</td></tr>` : ""}
${o.button ? `<tr><td style="padding:8px 0 24px"><a href="${esc(o.button.url)}" style="display:inline-block;background:${b.accent};color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 20px;border-radius:10px">${esc(o.button.label)}</a></td></tr>` : ""}
<tr><td style="font-size:13px;line-height:1.5;color:#52525b;border-top:1px solid #e4e4e7;padding-top:16px">${o.footer ?? ""}${o.button ? `${o.footer ? "<br><br>" : ""}If the button doesn't work, paste this into your browser:<br><a href="${esc(o.button.url)}" style="color:#18181b;word-break:break-all">${esc(o.button.url)}</a>` : ""}${o.unsubscribe ? `<br><br><a href="${esc(o.unsubscribe.url)}" style="color:#71717a">${esc(o.unsubscribe.label)}</a>` : ""}</td></tr>
</table></td></tr></table></body></html>`;
}

/** Plain-text twin of a layout. */
function plain(o: Layout, extraText = "") {
  const strip = (h: string) => h.replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  return [o.title, strip(o.body), extraText, o.button ? `${o.button.label}: ${o.button.url}` : "", o.footer ? strip(o.footer) : "", o.unsubscribe ? `${o.unsubscribe.label}: ${o.unsubscribe.url}` : ""].filter(Boolean).join("\n\n");
}

function make(b: Brand, to: string, subject: string, o: Layout, extraText = ""): Email {
  return { to, subject, link: o.button?.url, html: layout(b, o), text: plain(o, extraText) };
}

/* Account */

export function verifyEmail(to: string, url: string, b: Brand = DEFAULT_BRAND): Email {
  return make(b, to, `Confirm your ${b.name} email`, { title: "Confirm your email", body: `Confirm this address to finish setting up your ${esc(b.name)} account.`, button: { label: "Confirm email", url }, footer: "Didn't sign up? Ignore this email and no account will be made." });
}

export function resetPassword(to: string, url: string, b: Brand = DEFAULT_BRAND): Email {
  return make(b, to, `Reset your ${b.name} password`, { title: "Reset your password", body: `Someone asked to reset the password for this ${esc(b.name)} account. The link works for one hour.`, button: { label: "Choose a new password", url }, footer: "Didn't ask for this? Ignore this email and your password stays the same." });
}

export function invitation(to: string, url: string, workspace: string, inviter: string, b: Brand = DEFAULT_BRAND): Email {
  return make(b, to, `${inviter} invited you to ${workspace} on ${b.name}`, {
    title: `Join ${workspace} on ${b.name}`,
    body: `${esc(inviter)} invited you to join <strong>${esc(workspace)}</strong> on ${esc(b.name)}, to share its scans, clients and reports.`,
    button: { label: "Accept invitation", url },
    footer: "The invitation expires in 48 hours. Not expecting it? Ignore this email.",
  });
}

/** After the address is confirmed (or a Google sign-up). `hosted`: the Free plan's 3 scans are mentioned. */
export function welcome(to: string, name: string, hosted: boolean, b: Brand = DEFAULT_BRAND): Email {
  const hi = name ? `Hi ${esc(name.split(" ")[0])},` : "Hi,";
  return make(b, to, `Welcome to ${b.name}`, {
    title: `Welcome to ${b.name}`,
    body: `${hi}\n\nPick a business and a keyword, and you'll see where it ranks on Google Maps at every point across town.${hosted ? "\n\nYou have 3 free scans. They run on our data, so there's nothing to set up." : ""}`,
    button: { label: "Run your first scan", url: `${b.url}/tools/geogrid/new` },
    footer: "Questions? Just reply to this email.",
  });
}

/* Billing (hosted) */

export function proStarted(to: string, b: Brand = DEFAULT_BRAND): Email {
  return make(b, to, `You're on ${b.name} Pro`, {
    title: "You're on Pro",
    body: `Thanks for upgrading. Everything is unlocked.\n\n<strong>${PRO_SCANS} scans a month</strong> run on our data, grids up to 9×9. Add your own DataForSEO key in Settings for unlimited scans and grids up to 21×21.\n\nNext: set your logo and colors for white-label share links, invite your team, and set scans to repeat every week.`,
    button: { label: "Open Settings", url: `${b.url}/settings` },
    footer: "Your receipt comes from Stripe. Questions? Just reply.",
  });
}

export function paymentFailed(to: string, b: Brand = DEFAULT_BRAND): Email {
  return make(b, to, `Your ${b.name} payment didn't go through`, {
    title: "Your payment didn't go through",
    body: "We couldn't charge your card for Pro. Stripe will try again over the next few days, and you keep Pro while it does.\n\nUpdate your card to keep your scans and clients running.",
    button: { label: "Update card", url: `${b.url}/settings/billing` },
  });
}

export function cancelled(to: string, until: string | null, b: Brand = DEFAULT_BRAND): Email {
  const when = until ? new Date(until).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }) : null;
  return make(b, to, `Your ${b.name} Pro plan has ended`, {
    title: "Your Pro plan has ended",
    body: `${when ? `Pro ran until ${when}. ` : ""}This workspace is on Free now. Your scans, clients and reports are all still here. Repeating scans are paused, and share links show our badge again.\n\nCome back any time and everything picks up where it was.`,
    button: { label: "Get Pro again", url: `${b.url}/upgrade` },
    footer: "Mind telling us why you left? Just reply. It helps a lot.",
  });
}

/* Usage (hosted) */

export function freeUsedUp(to: string, b: Brand = DEFAULT_BRAND): Email {
  return make(b, to, "You've used your 3 free scans", {
    title: "You've used your 3 free scans",
    body: `Pro includes ${PRO_SCANS} scans a month for ${PRO_PRICE}. Add your own key for unlimited scans. You also get repeating scans, white-label share links, GBP audits, citations, reviews and 5 team seats.`,
    button: { label: `Get Pro, ${PRO_PRICE}`, url: `${b.url}/upgrade` },
  });
}

export function scansLow(to: string, used: number, included: number, resets: string, b: Brand = DEFAULT_BRAND): Email {
  return make(b, to, `${included - used} scans left this month`, {
    title: `${used} of ${included} scans used`,
    body: `This month's included scans start again on ${esc(resets)}.\n\nAdd your own DataForSEO key and scans keep going on it once these run out: unlimited, about $0.05 a scan, billed by DataForSEO.`,
    button: { label: "Add your key", url: `${b.url}/settings` },
  });
}

export function scansOut(to: string, included: number, resets: string, b: Brand = DEFAULT_BRAND): Email {
  return make(b, to, "You've used this month's scans", {
    title: `All ${included} scans are used`,
    body: `New scans and repeating scans wait until ${esc(resets)}, when your ${included} scans start again.\n\nAdd your own DataForSEO key to keep going now: unlimited, about $0.05 a scan.`,
    button: { label: "Add your key", url: `${b.url}/settings` },
  });
}

/* Tips for new Free accounts (hosted, can be turned off) */

export type Tip = "first-scan" | "share" | "pro" | "used-up" | "last";

export function tip(kind: Tip, to: string, unsubscribe: string, b: Brand = DEFAULT_BRAND): Email {
  const off = { label: "Stop these tips", url: unsubscribe };
  const T: Record<Tip, [string, Layout]> = {
    "first-scan": ["See a client's Google Maps rank in a minute", { title: "Run your first scan", body: "Pick a client, type the keyword they want to win, and press Start. You'll see their rank at every point across town, green where they win and red where they're missing.\n\nTip: try a 7×7 grid with 1 mile spacing to cover a small city.", button: { label: "Run a scan", url: `${b.url}/tools/geogrid/new` }, unsubscribe: off }],
    share: ["How to read your heatmap", { title: "How to read your heatmap", body: "Each pin is one search, run from that spot. <strong>Green (1–3)</strong> means the business is in the map pack there. <strong>Yellow to orange (4–10)</strong> is page one, below the pack. <strong>Red</strong> is buried, and a dash means not in the top 20.\n\nTap a pin to see who ranks there. Then press Share to send your client a link. They don't need to log in.", button: { label: "Open your scans", url: `${b.url}/tools/geogrid` }, unsubscribe: off }],
    pro: ["What Pro adds for your clients", { title: "What Pro adds", body: `<strong>Repeating scans</strong> every week, so you see each client move.\n\n<strong>White-label share links</strong> with your logo and colors.\n\n<strong>GBP audits, citations, reviews and AI visibility</strong> in the same place, and 5 team seats.\n\nPro includes ${PRO_SCANS} scans a month for ${PRO_PRICE}. Add your own key for unlimited scans.`, button: { label: "See Pro", url: `${b.url}/upgrade` }, unsubscribe: off }],
    "used-up": ["Pick up where your free scans left off", { title: "Keep tracking your clients", body: `You've used your 3 free scans. Pro gives you ${PRO_SCANS} scans a month, grids up to 9×9, and unlimited scans on your own key, for ${PRO_PRICE}. Cancel any time.`, button: { label: `Get Pro, ${PRO_PRICE}`, url: `${b.url}/upgrade` }, unsubscribe: off }],
    last: ["Still tracking Google Maps rankings?", { title: "Still tracking Google Maps rankings?", body: "If something got in the way, reply and tell us. We read every email.\n\nOr pick up where you left off: your scans are still there.", button: { label: `Open ${b.name}`, url: b.url }, unsubscribe: off }],
  };
  const [subject, o] = T[kind];
  return make(b, to, subject, o);
}

/* The weekly portfolio update */

export interface WeeklyClient {
  name: string;
  avgRank: number | null;
  /** Change since the scan before, lower is better: negative = improved. */
  d: number | null;
  top3: number;
  move: { keyword: string; d: number; now: number } | null;
  scansThisWeek: number;
}

export function weeklyUpdate(to: string, workspace: string, clients: WeeklyClient[], settingsUrl: string, b: Brand = DEFAULT_BRAND): Email {
  const up = clients.filter((c) => c.d !== null && c.d <= -0.5).length;
  const down = clients.filter((c) => c.d !== null && c.d >= 0.5).length;
  const parts = [up && `${up} up`, down && `${down} down`].filter(Boolean).join(", ");
  const r = (v: number | null) => (v === null ? "–" : v.toFixed(1));
  const moveCell = (c: WeeklyClient) => {
    if (c.d === null || Math.abs(c.d) < 0.5) return '<span style="color:#71717a">Steady</span>';
    const good = c.d < 0;
    return `<span style="color:${good ? "#15803d" : "#b91c1c"};font-weight:600">${good ? "▲" : "▼"} ${Math.abs(c.d).toFixed(1)}</span>`;
  };
  const rows = clients
    .map(
      (c) => `<tr>
<td style="padding:10px 8px 10px 0;border-top:1px solid #e4e4e7;font-size:14px"><strong>${esc(c.name)}</strong>${c.move ? `<br><span style="font-size:12.5px;color:#52525b">${esc(c.move.keyword)}: ${c.move.d < 0 ? "up" : "down"} ${Math.abs(c.move.d).toFixed(1)} to ${c.move.now.toFixed(1)}</span>` : ""}</td>
<td style="padding:10px 8px;border-top:1px solid #e4e4e7;font-size:14px;text-align:right;white-space:nowrap">${r(c.avgRank)}</td>
<td style="padding:10px 0 10px 8px;border-top:1px solid #e4e4e7;font-size:14px;text-align:right;white-space:nowrap">${moveCell(c)}</td></tr>`,
    )
    .join("");
  const extra = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
<tr><td style="font-size:12px;color:#71717a;padding:0 8px 6px 0">Client</td><td style="font-size:12px;color:#71717a;padding:0 8px 6px;text-align:right">Avg rank</td><td style="font-size:12px;color:#71717a;padding:0 0 6px 8px;text-align:right">Change</td></tr>${rows}</table>`;
  const text = clients.map((c) => `${c.name}: avg rank ${r(c.avgRank)}${c.d === null ? "" : `, ${c.d < 0 ? "up" : c.d > 0 ? "down" : "steady"} ${Math.abs(c.d).toFixed(1)}`}${c.move ? ` (${c.move.keyword}: ${c.move.now.toFixed(1)})` : ""}`).join("\n");
  return make(
    b,
    to,
    `Your clients this week${parts ? `: ${parts}` : ""}`,
    {
      title: `${workspace}: this week`,
      body: `How each client ranks now, from their latest scans. Change is since the scan before: ▲ is better.`,
      extra,
      button: { label: "Open Overview", url: b.url },
      unsubscribe: { label: "Change or turn off this weekly email", url: settingsUrl },
    },
    text,
  );
}
