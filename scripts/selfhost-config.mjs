/**
 * The self-host's Wrangler config, built from the hosted app's wrangler.jsonc. Used by scripts/selfhost.mjs
 * and tested in tests/selfhost.test.ts. No dependencies, no I/O.
 *
 * What a self-host gets from wrangler.jsonc: the build and runtime settings (entry point, compatibility date
 * and flags, assets, the cron trigger). What it never gets: the hosted app's name, database, routes, vars
 * (Stripe prices, Chatwoot, Cloudflare for SaaS, SITE_ORIGINS) or any other account's resources. A key this
 * file doesn't know is an error, so a new binding added to wrangler.jsonc can't leak someone else's ids
 * into a self-host: teach `selfhostConfig` about it first.
 */

export const SELFHOST_CONFIG = "wrangler.selfhost.jsonc";

/** The options of a run that hasn't finished yet, kept so the next run carries on with them. Deleted when a run finishes. */
export const SELFHOST_RUN = ".selfhost-run.json";

/** Copied as they are: settings with no account resources in them. */
const COPY = new Set(["$schema", "main", "compatibility_date", "compatibility_flags", "keep_names", "assets", "triggers", "observability", "limits", "placement", "minify", "upload_source_maps"]);

/** Replaced with the self-host's own values. */
const OWN = new Set(["name", "account_id", "d1_databases", "services", "routes", "route", "workers_dev", "preview_urls", "vars", "send_email"]);

/** Worker names: lowercase letters, digits and dashes, as in <name>.<subdomain>.workers.dev. */
export const WORKER_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const HOSTNAME = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * wrangler.jsonc → an object: comments and trailing commas are dropped, strings are left alone.
 * @param {string} text
 * @returns {Record<string, any>}
 */
export function parseJsonc(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) throw new Error("Unclosed /* comment");
      i = end + 1;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

/**
 * The self-host's config.
 *
 *   name         the Worker's name (and its WORKER_SELF_REFERENCE service)
 *   accountId    the Cloudflare account, so every later wrangler command picks the right one
 *   database     { name, id } of the self-host's own D1 database
 *   url          the app's public URL (BETTER_AUTH_URL): https://<domain>, or the workers.dev URL once known
 *   domain       optional custom domain on a zone in the same account; none means workers.dev only
 *   emailFrom    optional sender for Cloudflare Email Service; none means no EMAIL binding (links go to the log)
 *   previous     the self-host's config from an earlier run: its routes, vars and EMAIL binding are kept
 *
 * @param {Record<string, any>} hosted
 * @param {{ name: string, accountId?: string, database: { name: string, id: string }, url?: string, domain?: string, emailFrom?: string, previous?: Record<string, any> | null }} options
 * @returns {Record<string, any>}
 */
export function selfhostConfig(hosted, { name, accountId, database, url, domain, emailFrom, previous }) {
  if (!WORKER_NAME.test(name ?? "")) throw new Error(`"${name}" can't be a Worker name. Use lowercase letters, digits and dashes.`);
  if (domain && !HOSTNAME.test(domain)) throw new Error(`"${domain}" isn't a hostname. Use one like seo.youragency.com.`);
  if (emailFrom && !/@[^@\s>]+\.[^@\s>]+/.test(emailFrom)) throw new Error(`"${emailFrom}" isn't a sender. Use one like "SEO Reports <reports@youragency.com>".`);
  const unknown = Object.keys(hosted).filter((k) => !COPY.has(k) && !OWN.has(k));
  if (unknown.length) throw new Error(`wrangler.jsonc has ${unknown.map((k) => `"${k}"`).join(", ")}, which scripts/selfhost-config.mjs doesn't know how to set up for a self-host yet. Teach it in selfhostConfig().`);

  const dbs = hosted.d1_databases ?? [];
  if (dbs.length !== 1 || dbs[0].binding !== "DB") throw new Error("wrangler.jsonc should have exactly one D1 database, bound as DB.");
  const services = (hosted.services ?? []).map((s) => {
    if (s.binding !== "WORKER_SELF_REFERENCE") throw new Error(`wrangler.jsonc has a service binding "${s.binding}" that a self-host doesn't know how to point anywhere.`);
    return { ...s, service: name };
  });

  const prev = previous ?? {};
  const routes = domain ? [{ pattern: domain, custom_domain: true }] : prev.routes?.length ? prev.routes : null;
  const email = emailFrom || prev.send_email?.length ? (hosted.send_email?.length ? hosted.send_email : [{ name: "EMAIL" }]) : null;
  const vars = { ...prev.vars };
  // Marks the hosted app, where plans always apply. A self-host must never have it, even if it was added by hand.
  delete vars.HEATMAPSEO_HOSTED;
  if (url) vars.BETTER_AUTH_URL = url.replace(/\/+$/, "");
  if (emailFrom) vars.EMAIL_FROM = emailFrom;

  const out = { $schema: hosted.$schema, name, ...(accountId ? { account_id: accountId } : {}) };
  for (const [key, value] of Object.entries(hosted)) if (COPY.has(key) && key !== "$schema") out[key] = value;
  out.d1_databases = [{ binding: "DB", database_name: database.name, database_id: database.id, migrations_dir: dbs[0].migrations_dir ?? "migrations" }];
  if (email) out.send_email = email;
  out.workers_dev = true;
  if (routes) out.routes = routes;
  out.vars = vars;
  if (services.length) out.services = services;
  if (out.$schema === undefined) delete out.$schema;
  return out;
}

/**
 * The config as written to wrangler.selfhost.jsonc, with a note on top.
 * @param {Record<string, any>} config
 */
export function formatSelfhostConfig(config) {
  return `// Your own HeatmapSEO install, written by \`pnpm run selfhost\` (scripts/selfhost.mjs).
// wrangler.jsonc is the hosted app's config (app.heatmapseo.com): leave it alone and pass this file to
// wrangler instead, for example:  npx wrangler tail --config ${SELFHOST_CONFIG}
// Running \`pnpm run selfhost\` again rebuilds this file from wrangler.jsonc and keeps your name, account,
// database, routes, EMAIL binding and vars. Settings go under "vars" (README, Configuration); secrets with
//   npx wrangler secret put NAME --config ${SELFHOST_CONFIG}
${JSON.stringify(config, null, "\t")}
`;
}

/** How far this computer's clock may be off Cloudflare's when a database's creation time is checked. */
const CLOCK_SLACK_MS = 2 * 60_000;

/**
 * Whether `found` (from `wrangler d1 list`) is the database an earlier run of this install was creating when it
 * stopped, so the next run may take it back. `creating` is what that run recorded as it issued `d1 create`, which it
 * only does after finding no database with the name. The database must also have been made after that run started,
 * and within the hour. Anything missing or unreadable means no: then it is another app's database.
 * @param {{ account?: string, database?: string, runStartedAt?: string } | undefined} creating
 * @param {{ name?: string, created_at?: string } | null} found
 * @param {string} accountId
 */
export function reclaimable(creating, found, accountId) {
  if (!creating || !found || creating.account !== accountId || creating.database !== found.name) return false;
  const made = Date.parse(found.created_at ?? "");
  const started = Date.parse(creating.runStartedAt ?? "");
  return Number.isFinite(made) && Number.isFinite(started) && made >= started - CLOCK_SLACK_MS && made <= started + 60 * 60_000;
}

/** Terminal output without its colour codes. */
const plain = (output) => String(output).replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g"), "");

/**
 * The https://<name>.<subdomain>.workers.dev URL in `wrangler deploy`'s output, or null.
 * @param {string} output
 * @param {string} name
 */
export function workersDevUrl(output, name) {
  const m = new RegExp(`https://${name.replace(/[^a-z0-9-]/g, "")}\\.[a-z0-9-]+\\.workers\\.dev\\b`, "i").exec(plain(output));
  return m ? m[0].toLowerCase() : null;
}

/**
 * The address a Worker gets on the account's workers.dev subdomain.
 * @param {string} name
 * @param {string} subdomain
 */
export const workersDevAddress = (name, subdomain) => `https://${name}.${subdomain}.workers.dev`.toLowerCase();

/** For the end of a deploy: a new workers.dev address can answer 404 for about a minute. Nothing for a custom domain. */
export const workersDevNote = (url) =>
  /\.workers\.dev\/?$/.test(url ?? "") ? "A new workers.dev address can answer 404 for about a minute while Cloudflare sets it up. If it does, wait a minute and reload." : "";

/**
 * A Worker name for a first install that nothing in the account is likely to have already:
 * heatmapseo- and 4 letters and digits, from the random bytes given.
 * @param {Uint8Array} bytes
 */
export function freshWorkerName(bytes) {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  return `heatmapseo-${Array.from(bytes.subarray(0, 4), (b) => chars[b % chars.length]).join("")}`;
}

/**
 * Whether wrangler's error says there is no such Worker (Cloudflare's code 10007), which is how
 * `wrangler deployments list --name <name>` answers for a name that is free.
 * @param {string} output
 */
export const workerMissing = (output) => /\b10007\b/.test(plain(output));

/**
 * The new database's id in `wrangler d1 create`'s output (it prints a config snippet), or null.
 * @param {string} output
 */
export function createdDatabaseId(output) {
  const m = /database_id["'\s]*[:=]\s*["']([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})["']/i.exec(plain(output));
  return m ? m[1].toLowerCase() : null;
}
