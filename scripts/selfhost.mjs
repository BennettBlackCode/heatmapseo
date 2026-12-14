#!/usr/bin/env node
/**
 * Deploy HeatmapSEO to your own Cloudflare account:  pnpm run selfhost [options]
 *
 * wrangler.jsonc is the hosted app's config (app.heatmapseo.com) and this script never touches it. It writes
 * your own config, wrangler.selfhost.jsonc (git-ignored), and every step uses that file:
 *
 *   1. Finds your Cloudflare account (`npx wrangler login`, or CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID).
 *   2. Creates the D1 database, or finds the one it created before.
 *   3. Writes wrangler.selfhost.jsonc: your Worker name, your database, workers.dev and no custom routes
 *      (unless you pass --domain), and none of the hosted app's settings.
 *   4. Applies the database migrations.
 *   5. Builds and deploys the Worker.
 *   6. Sets BETTER_AUTH_SECRET and HEATMAPSEO_SECRET to new random values when they aren't set yet, and
 *      ADMIN_EMAILS when you pass --admin. Secrets that are already set are never changed.
 *
 * Run it again any time, for example after `git pull`. It keeps your database, secrets and settings,
 * applies new migrations and redeploys.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { formatSelfhostConfig, parseJsonc, SELFHOST_CONFIG, selfhostConfig, workersDevUrl } from "./selfhost-config.mjs";

const USAGE = `Deploy HeatmapSEO to your own Cloudflare account.

  pnpm run selfhost [options]

Options:
  --name <worker>       Worker and database name. Default: heatmapseo.
  --account <id>        Cloudflare account id, when your login has more than one account.
  --admin <emails>      Comma-separated emails that may open /admin and set plans (ADMIN_EMAILS).
  --domain <host>       Also serve the app on your own domain, on a zone in the same Cloudflare account.
  --email-from <from>   Send email with Cloudflare Email Service from this sender, like
                        "SEO Reports <reports@youragency.com>". Onboard the domain to Email Service first.
                        Without it, email links are written to the Worker's log.
  --dry-run             Show what would happen and the config it would write. Changes nothing.
  -h, --help            Show this help.

Log in first with: npx wrangler login`;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG = join(ROOT, SELFHOST_CONFIG);
const WIN = process.platform === "win32";
const bin = (name) => join(ROOT, "node_modules", ".bin", WIN ? `${name}.cmd` : name);

class Stop extends Error {}
const stop = (message) => {
  throw new Stop(message);
};
const say = (line = "") => console.log(line);
const step = (n, text) => say(`\n[${n}/6] ${text}`);

function options() {
  // `pnpm run selfhost -- --name x` passes the "--" along: drop it, or every flag after it would be ignored.
  const args = process.argv.slice(2).filter((a, i) => !(i === 0 && a === "--"));
  try {
    return parseArgs({
      args,
      options: {
        name: { type: "string" },
        account: { type: "string" },
        admin: { type: "string" },
        domain: { type: "string" },
        "email-from": { type: "string" },
        "dry-run": { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    }).values;
  } catch (e) {
    stop(`${e.message}\n\n${USAGE}`);
  }
}

/** Runs a command where the user can see it (and answer its questions). */
function run(cmd, args, env, input) {
  say(`$ ${[cmd.replace(`${ROOT}/node_modules/.bin/`, ""), ...args].join(" ")}`);
  const r = spawnSync(cmd, args, { cwd: ROOT, env, stdio: input === undefined ? "inherit" : ["pipe", "inherit", "inherit"], input, shell: WIN });
  if (r.status !== 0) stop(`That step failed (exit code ${r.status ?? r.signal}). Fix the error above, then run \`pnpm run selfhost\` again: it picks up where it left off.`);
}

/** Runs a command and returns what it printed, for the JSON answers of wrangler. Null when it failed. */
function capture(cmd, args, env) {
  const r = spawnSync(cmd, args, { cwd: ROOT, env, encoding: "utf8", shell: WIN });
  if (r.status !== 0) return { ok: false, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
  const text = r.stdout ?? "";
  const start = text.search(/[[{]/);
  try {
    return { ok: true, json: JSON.parse(text.slice(start)) };
  } catch {
    return { ok: false, out: text };
  }
}

/** Runs a command, showing its output as it comes and keeping a copy (to find the workers.dev URL in). */
function tee(cmd, args, env) {
  say(`$ ${[cmd.replace(`${ROOT}/node_modules/.bin/`, ""), ...args].join(" ")}`);
  return new Promise((resolve) => {
    let out = "";
    const child = spawn(cmd, args, { cwd: ROOT, env, stdio: ["inherit", "pipe", "inherit"], shell: WIN });
    child.stdout.on("data", (chunk) => {
      out += chunk;
      process.stdout.write(chunk);
    });
    child.on("close", (code) => resolve({ ok: code === 0, out }));
  });
}

function account(opt, previous) {
  const chosen = opt.account ?? process.env.CLOUDFLARE_ACCOUNT_ID ?? previous?.account_id;
  if (chosen) return chosen;
  const who = capture(bin("wrangler"), ["whoami", "--json"], process.env);
  if (!who.ok || !who.json?.loggedIn) stop("You're not logged in to Cloudflare. Run `npx wrangler login` (or set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID), then run this again.");
  const accounts = who.json.accounts ?? [];
  if (accounts.length === 1) {
    say(`Using the account "${accounts[0].name}" (${accounts[0].id}).`);
    return accounts[0].id;
  }
  if (!accounts.length) stop("This Cloudflare login can't see any accounts. Check the token's permissions, or log in with `npx wrangler login`.");
  stop(`This login has ${accounts.length} Cloudflare accounts. Pick one and run this again with --account <id>:\n${accounts.map((a) => `  ${a.id}  ${a.name}`).join("\n")}`);
}

async function main() {
  const opt = options();
  if (opt.help) return say(USAGE);
  if (!existsSync(bin("wrangler")) || !existsSync(bin("opennextjs-cloudflare"))) stop("Install the dependencies first: pnpm install");

  const hosted = parseJsonc(readFileSync(join(ROOT, "wrangler.jsonc"), "utf8"));
  const previous = existsSync(CONFIG) ? parseJsonc(readFileSync(CONFIG, "utf8")) : null;
  const name = opt.name ?? previous?.name ?? "heatmapseo";
  if (previous && opt.name && opt.name !== previous.name) stop(`${SELFHOST_CONFIG} is for the Worker "${previous.name}". To set up "${opt.name}" instead, delete ${SELFHOST_CONFIG} first. Your existing Worker and database stay on Cloudflare.`);
  const dbName = previous?.d1_databases?.[0]?.database_name ?? name;
  const domain = opt.domain?.trim().toLowerCase();
  let url = domain ? `https://${domain}` : previous?.vars?.BETTER_AUTH_URL;
  const config = (database, accountId) => selfhostConfig(hosted, { name, accountId, database, url, domain, emailFrom: opt["email-from"], previous });

  if (opt["dry-run"]) {
    // Checks the inputs the same way a real run does.
    const draft = config({ name: dbName, id: "<your D1 database id>" }, previous?.account_id ?? "<your account id>");
    say(`Dry run. Nothing is created or changed. A real run would:
  1. find your Cloudflare account
  2. ${previous ? `use the D1 database "${dbName}"` : `create the D1 database "${dbName}" (or reuse one with that name)`}
  3. write ${SELFHOST_CONFIG}:\n\n${formatSelfhostConfig(draft)}
  4. apply the migrations: wrangler d1 migrations apply DB --remote --config ${SELFHOST_CONFIG}
  5. build and deploy the Worker "${name}" to ${url ?? `https://${name}.<your-subdomain>.workers.dev`}
  6. set BETTER_AUTH_SECRET and HEATMAPSEO_SECRET if they aren't set yet${opt.admin ? ", and ADMIN_EMAILS" : ""}`);
    return;
  }

  step(1, "Cloudflare account");
  const accountId = account(opt, previous);
  // Every wrangler command below acts on this account, even before the config file exists.
  const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId };

  step(2, `D1 database "${dbName}"`);
  const findDb = () => {
    const list = capture(bin("wrangler"), ["d1", "list", "--json"], env);
    if (!list.ok) stop(`Couldn't list your D1 databases:\n${list.out}`);
    return list.json.find((d) => d.name === dbName) ?? null;
  };
  let db = findDb();
  if (db) say(`Using the existing database (${db.uuid}).`);
  else {
    // --no-update-config: wrangler must not add this database to wrangler.jsonc, the hosted app's config.
    run(bin("wrangler"), ["d1", "create", dbName, "--no-update-config"], env);
    db = findDb();
    if (!db) stop(`The database "${dbName}" was created but doesn't show up in \`wrangler d1 list\` yet. Run this again in a minute.`);
  }
  const database = { name: dbName, id: db.uuid };

  step(3, `Writing ${SELFHOST_CONFIG}`);
  const write = () => writeFileSync(CONFIG, formatSelfhostConfig(config(database, accountId)));
  write();
  say(`Wrote ${SELFHOST_CONFIG}.`);

  step(4, "Database migrations");
  run(bin("wrangler"), ["d1", "migrations", "apply", "DB", "--remote", "--config", SELFHOST_CONFIG], env);

  step(5, "Build and deploy");
  run(bin("opennextjs-cloudflare"), ["build", "--config", SELFHOST_CONFIG], env);
  const deploy = () => tee(bin("opennextjs-cloudflare"), ["deploy", "--config", SELFHOST_CONFIG], env);
  const first = await deploy();
  if (!first.ok)
    stop(
      "The deploy failed. If wrangler asked for a workers.dev subdomain, open Workers & Pages in the Cloudflare dashboard once to pick one. Then run `pnpm run selfhost` again.",
    );
  const found = workersDevUrl(first.out, name);
  const needsUrl = !url;
  if (needsUrl) {
    if (!found) stop(`Deployed, but the workers.dev address wasn't in wrangler's output. Find it under Workers & Pages → ${name} in the Cloudflare dashboard, add it to "vars" in ${SELFHOST_CONFIG} as "BETTER_AUTH_URL", and run this again.`);
    url = found;
    write();
    say(`\nThe app's address is ${url}. Saved it as BETTER_AUTH_URL.`);
  }

  step(6, "Secrets");
  const listed = capture(bin("wrangler"), ["secret", "list", "--config", SELFHOST_CONFIG], env);
  if (!listed.ok) stop(`Couldn't list the Worker's secrets:\n${listed.out}`);
  const have = new Set(listed.json.map((s) => s.name));
  const secrets = {};
  for (const key of ["BETTER_AUTH_SECRET", "HEATMAPSEO_SECRET"]) if (!have.has(key)) secrets[key] = randomBytes(32).toString("base64");
  if (opt.admin) secrets.ADMIN_EMAILS = opt.admin.split(",").map((e) => e.trim()).filter(Boolean).join(",");
  const keep = ["BETTER_AUTH_SECRET", "HEATMAPSEO_SECRET"].filter((k) => have.has(k));
  if (keep.length) say(`Already set, left as they are: ${keep.join(", ")}.`);
  if (Object.keys(secrets).length) run(bin("wrangler"), ["secret", "bulk", "--config", SELFHOST_CONFIG], env, JSON.stringify(secrets));
  if (!have.has("HEATMAPSEO_SECRET"))
    say("HEATMAPSEO_SECRET seals the provider keys workspaces save. Cloudflare never shows it again, and it must never change, so don't set it by hand later.");

  // The first deploy didn't know its own address yet: deploy again with BETTER_AUTH_URL in place.
  if (needsUrl) {
    say("\nDeploying again with the app's address in place.");
    if (!(await deploy()).ok) stop("The second deploy failed. Run `pnpm run selfhost` again.");
  }

  const emailOn = !!(opt["email-from"] || previous?.send_email?.length);
  const admin = opt.admin || have.has("ADMIN_EMAILS");
  say(`
Done. HeatmapSEO is live at ${url}

Next:
  1. Sign up at ${url}/sign-up.${
    emailOn
      ? ""
      : `
     Email isn't set up, so the confirmation link goes to the Worker's log. Run this in another terminal
     before you sign up, then open the link it prints:
       npx wrangler tail --config ${SELFHOST_CONFIG}`
  }
  2. New workspaces start on the Free plan. Give yours every feature with:
       scripts/set-plan.sh you@example.com lifetime --remote${
         admin
           ? `
     or as an admin at ${url}/admin.`
           : `
     To manage plans in the browser instead, run this again with --admin you@example.com and use ${url}/admin.`
       }
  3. Scans run on demo data until a DataForSEO key is added, either per workspace in Settings or for the
     whole install with:
       npx wrangler secret put DATAFORSEO_LOGIN --config ${SELFHOST_CONFIG}
       npx wrangler secret put DATAFORSEO_PASSWORD --config ${SELFHOST_CONFIG}

To update later: git pull, pnpm install, pnpm run selfhost.`);
}

main().catch((e) => {
  console.error(`\n${e instanceof Stop ? e.message : e?.stack ?? e}`);
  process.exit(1);
});
