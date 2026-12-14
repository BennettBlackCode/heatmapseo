#!/usr/bin/env node
/**
 * Deploy HeatmapSEO to your own Cloudflare account:  pnpm run selfhost [options]
 *
 * wrangler.jsonc is the hosted app's config (app.heatmapseo.com) and this script never touches it. It writes
 * your own config, wrangler.selfhost.jsonc (git-ignored), and every step uses that file:
 *
 *   1. Finds your Cloudflare account (`npx wrangler login`, or CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID).
 *      On a first install (no wrangler.selfhost.jsonc yet) it stops if the account already has a Worker or a
 *      D1 database with the chosen name, so it can never deploy over another app, like the hosted one.
 *   2. Creates the D1 database, or finds the one it created before.
 *   3. Writes wrangler.selfhost.jsonc: your Worker name, your database, workers.dev and no custom routes
 *      (unless you pass --domain), and none of the hosted app's settings.
 *   4. Applies the database migrations.
 *   5. Builds and deploys the Worker. On workers.dev it works out the address first, from the account's
 *      workers.dev subdomain, so it deploys once.
 *   6. Sets BETTER_AUTH_SECRET and HEATMAPSEO_SECRET to new random values when they aren't set yet, and
 *      ADMIN_EMAILS when you pass --admin. Secrets that are already set are never changed.
 *
 * Run it again any time, for example after `git pull`. It keeps your database, secrets and settings,
 * applies new migrations and redeploys. If a run stops partway (Cloudflare's API can time out), run the same
 * command again: it picks up where it left off. Until a run finishes, its options are kept in .selfhost-run.json,
 * so a plain `pnpm run selfhost` keeps them too.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createdDatabaseId, formatSelfhostConfig, freshWorkerName, parseJsonc, reclaimable, SELFHOST_CONFIG, SELFHOST_RUN, selfhostConfig, workerMissing, workersDevAddress, workersDevNote, workersDevUrl } from "./selfhost-config.mjs";

const USAGE = `Deploy HeatmapSEO to your own Cloudflare account.

  pnpm run selfhost [options]

Options:
  --name <worker>       Worker and database name. Default on a first install: heatmapseo- and 4 random
                        letters and digits. A first install stops if the account already has a Worker
                        or D1 database with that name. Later runs use the name in ${SELFHOST_CONFIG}.
  --account <id>        Cloudflare account id, when your login has more than one account.
  --admin <emails>      Comma-separated emails that may open /admin (ADMIN_EMAILS).
  --domain <host>       Also serve the app on your own domain, on a zone in the same Cloudflare account.
  --email-from <from>   Send email with Cloudflare Email Service from this sender, like
                        "SEO Reports <reports@youragency.com>". Onboard the domain to Email Service first.
                        Without it, email links are written to the Worker's log.
  --dry-run             Show what would happen and the config it would write. Changes nothing.
  -h, --help            Show this help.

If a run stops partway, run the same command again: it picks up where it left off. Until a run
finishes, its options are kept in ${SELFHOST_RUN}, so plain \`pnpm run selfhost\` keeps them too.

Log in first with: npx wrangler login`;

// HEATMAPSEO_SELFHOST_ROOT is for tests only: a scratch folder with a copy of wrangler.jsonc, to write the files in.
const ROOT = process.env.HEATMAPSEO_SELFHOST_ROOT || join(dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG = join(ROOT, SELFHOST_CONFIG);
const RUN = join(ROOT, SELFHOST_RUN);
const WIN = process.platform === "win32";
// HEATMAPSEO_SELFHOST_BIN is for tests only: a folder of stand-in wrangler and opennextjs-cloudflare commands.
const bin = (name) => join(process.env.HEATMAPSEO_SELFHOST_BIN || join(ROOT, "node_modules", ".bin"), WIN ? `${name}.cmd` : name);

class Stop extends Error {}
const stop = (message) => {
  throw new Stop(message);
};
const say = (line = "") => console.log(line);
/** How a message about a failed step ends. */
const AGAIN = "then run the same command again. It picks up where it left off, with the same options.";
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
  if (r.status !== 0) stop(`That step failed (exit code ${r.status ?? r.signal}). Fix the error above, ${AGAIN}`);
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

/**
 * The app's address on workers.dev, worked out before the first deploy from the account's workers.dev subdomain
 * (Cloudflare's API, with wrangler's own login). Null when it can't be read: then the deploy reports it.
 */
async function predictedAddress(env, accountId, name) {
  const auth = capture(bin("wrangler"), ["auth", "token", "--json"], env);
  if (!auth.ok || typeof auth.json?.token !== "string") return null;
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/subdomain`, { headers: { Authorization: `Bearer ${auth.json.token}` }, signal: AbortSignal.timeout(15_000) });
    const body = await res.json();
    return body?.success && typeof body.result?.subdomain === "string" && body.result.subdomain ? workersDevAddress(name, body.result.subdomain) : null;
  } catch {
    return null;
  }
}

/** Options a run keeps for the next one until it finishes, so running the same command again, or a plain one, carries on. */
const KEPT = ["name", "admin", "domain", "email-from"];

/** What an unfinished run left in .selfhost-run.json, or null. One left by an install that has since been replaced isn't this one's. */
function unfinishedRun(previous) {
  if (!existsSync(RUN)) return null;
  try {
    const saved = JSON.parse(readFileSync(RUN, "utf8"));
    return saved && typeof saved === "object" && !(previous && saved.name !== previous.name) ? saved : null;
  } catch {
    return null;
  }
}

function account(opt, previous, saved) {
  const chosen = opt.account ?? process.env.CLOUDFLARE_ACCOUNT_ID ?? previous?.account_id ?? saved?.account;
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
  const runStartedAt = new Date().toISOString();
  const given = options();
  if (given.help) return say(USAGE);
  if (!existsSync(bin("wrangler")) || !existsSync(bin("opennextjs-cloudflare"))) stop("Install the dependencies first: pnpm install");

  const hosted = parseJsonc(readFileSync(join(ROOT, "wrangler.jsonc"), "utf8"));
  const previous = existsSync(CONFIG) ? parseJsonc(readFileSync(CONFIG, "utf8")) : null;
  // A run that stopped partway left its options behind. Options given now win, and the config already holds the name.
  const saved = unfinishedRun(previous);
  const carried = Object.fromEntries(KEPT.filter((k) => typeof saved?.[k] === "string" && given[k] === undefined && !(k === "name" && previous)).map((k) => [k, saved[k]]));
  const opt = { ...given, ...carried };
  if (Object.keys(carried).length)
    say(
      `The last run stopped before it finished, so this one carries on with its options: ${Object.entries(carried)
        .map(([k, v]) => `--${k} ${/[\s"'<>]/.test(v) ? JSON.stringify(v) : v}`)
        .join(" ")}\nPass an option to change one, or delete ${SELFHOST_RUN} to start over.`,
    );
  // A first install gets a name of its own, never one another app (like the hosted "heatmapseo") already has.
  const name = opt.name ?? previous?.name ?? freshWorkerName(randomBytes(4));
  if (previous && opt.name && opt.name !== previous.name) stop(`${SELFHOST_CONFIG} is for the Worker "${previous.name}". To set up "${opt.name}" instead, delete ${SELFHOST_CONFIG} first. Your existing Worker and database stay on Cloudflare.`);
  const dbName = previous?.d1_databases?.[0]?.database_name ?? name;
  const domain = opt.domain?.trim().toLowerCase();
  let url = domain ? `https://${domain}` : previous?.vars?.BETTER_AUTH_URL;
  const config = (database, accountId) => selfhostConfig(hosted, { name, accountId, database, url, domain, emailFrom: opt["email-from"], previous });
  // Kept in .selfhost-run.json until this run finishes: the options, the account and the database it is creating.
  const unfinished = { ...saved, ...Object.fromEntries(KEPT.filter((k) => typeof opt[k] === "string").map((k) => [k, opt[k]])), name };
  const save = () => writeFileSync(RUN, `${JSON.stringify(unfinished, null, 2)}\n`);

  if (opt["dry-run"]) {
    // Checks the inputs the same way a real run does.
    const draft = config({ name: dbName, id: "<your D1 database id>" }, opt.account ?? process.env.CLOUDFLARE_ACCOUNT_ID ?? previous?.account_id ?? saved?.account ?? "<your account id>");
    say(`Dry run. Nothing is created or changed. A real run would:
  1. find your Cloudflare account${previous ? "" : `, and stop if it already has a Worker or D1 database named "${name}"`}
  2. ${previous ? `use the D1 database "${dbName}"` : `create the D1 database "${dbName}"`}
  3. write ${SELFHOST_CONFIG}:\n\n${formatSelfhostConfig(draft)}
  4. apply the migrations: wrangler d1 migrations apply DB --remote --config ${SELFHOST_CONFIG}
  5. build and deploy the Worker "${name}" to ${url ?? `https://${name}.<your-subdomain>.workers.dev`}
  6. set BETTER_AUTH_SECRET and HEATMAPSEO_SECRET if they aren't set yet${opt.admin ? ", and ADMIN_EMAILS" : ""}${
    previous || opt.name
      ? ""
      : `

"${name}" is a random name: a real run picks a new one. Pass --name to choose it yourself.`
  }`);
    return;
  }

  save();
  step(1, "Cloudflare account");
  const accountId = account(opt, previous, saved);
  unfinished.account = accountId;
  save();
  // Every wrangler command below acts on this account, even before the config file exists.
  const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId };
  if (!previous) {
    // A first install must never land on a Worker that is already there: the deploy would replace it.
    const worker = capture(bin("wrangler"), ["deployments", "list", "--name", name, "--json"], env);
    if (worker.ok)
      stop(
        `This Cloudflare account already has a Worker named "${name}", and deploying would replace it. Run this again with --name <a new name>.\nIf that Worker is your own earlier self-host, run this where its ${SELFHOST_CONFIG} is, or copy that file here first.`,
      );
    if (!workerMissing(worker.out)) stop(`Couldn't check whether a Worker named "${name}" already exists, so nothing was changed. Fix the error below, ${AGAIN}\n${worker.out}`);
  }

  step(2, `D1 database "${dbName}"`);
  const findDb = () => {
    const list = capture(bin("wrangler"), ["d1", "list", "--json"], env);
    if (!list.ok) stop(`Couldn't list your D1 databases. Fix the error below, ${AGAIN}\n${list.out}`);
    return list.json.find((d) => d.name === dbName) ?? null;
  };
  const found = findDb();
  // Another app's database must never become this one's: a first install makes its own. The one exception is the
  // database this install's last run was creating when it stopped (the create can time out after Cloudflare made it):
  // that run issued the create for this name in this account, and the database was made after that run started.
  const ours = reclaimable(saved?.creating, found, accountId);
  if (found && !previous && !ours) stop(`This Cloudflare account already has a D1 database named "${dbName}". A new install makes its own database, so run this again with --name <a new name>. Nothing was changed.`);
  let dbId = found?.uuid;
  if (dbId) say(`Using the existing database (${dbId}).`);
  else {
    // Recorded only here: past the check above (no database had this name), as the create is issued.
    unfinished.creating = { account: accountId, database: dbName, runStartedAt };
    save();
    // --no-update-config: wrangler must not add this database to wrangler.jsonc, the hosted app's config.
    const created = await tee(bin("wrangler"), ["d1", "create", dbName, "--no-update-config"], env);
    if (!created.ok) stop(`Creating the database failed. Fix the error above, ${AGAIN}`);
    dbId = createdDatabaseId(created.out) ?? findDb()?.uuid;
    if (!dbId) stop(`The database "${dbName}" was created, but its id wasn't in wrangler's output. Find it with \`npx wrangler d1 list\`, then ask for help in the repo's Discussions.`);
  }
  const database = { name: dbName, id: dbId };

  // On workers.dev the address is <name>.<the account's subdomain>.workers.dev. Knowing it now means one deploy.
  let guessed = false;
  if (!url) {
    url = await predictedAddress(env, accountId, name);
    guessed = !!url;
    if (url) say(`The app's address will be ${url}.`);
  }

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
      `The deploy failed. If wrangler asked for a workers.dev subdomain, open Workers & Pages in the Cloudflare dashboard once to pick one. For any other error, fix it, ${AGAIN}`,
    );
  const deployed = workersDevUrl(first.out, name);
  // Deployed without its address, or wrangler reports a different one than worked out: save the real one and
  // deploy again once the secrets are in.
  const needsUrl = !url || (guessed && deployed !== null && deployed !== url);
  if (needsUrl) {
    if (!deployed) stop(`Deployed, but the workers.dev address wasn't in wrangler's output. Find it under Workers & Pages → ${name} in the Cloudflare dashboard, add it to "vars" in ${SELFHOST_CONFIG} as "BETTER_AUTH_URL", and run this again.`);
    url = deployed;
    write();
    say(`\nThe app's address is ${url}. Saved it as BETTER_AUTH_URL.`);
  }

  step(6, "Secrets");
  const listed = capture(bin("wrangler"), ["secret", "list", "--config", SELFHOST_CONFIG], env);
  if (!listed.ok) stop(`Couldn't list the Worker's secrets. Fix the error below, ${AGAIN}\n${listed.out}`);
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
    if (!(await deploy()).ok) stop(`The second deploy failed. Fix the error above, ${AGAIN}`);
  }

  // Finished: the next run starts from the config alone.
  rmSync(RUN, { force: true });

  const emailOn = !!(opt["email-from"] || previous?.send_email?.length);
  say(`
Done. HeatmapSEO is live at ${url}${workersDevNote(url) && `\n${workersDevNote(url)}`}

Next:
  1. Sign up at ${url}/sign-up.${
    emailOn
      ? ""
      : `
     Email isn't set up, so the confirmation link goes to the Worker's log. Run this in another terminal
     before you sign up, then open the link it prints:
       npx wrangler tail --config ${SELFHOST_CONFIG}`
  }
  2. Scans run on demo data until a DataForSEO key is added, either per workspace in Settings or for the
     whole install with:
       npx wrangler secret put DATAFORSEO_LOGIN --config ${SELFHOST_CONFIG}
       npx wrangler secret put DATAFORSEO_PASSWORD --config ${SELFHOST_CONFIG}

To update later: git pull, pnpm install, pnpm run selfhost.`);
}

main().catch((e) => {
  console.error(`\n${e instanceof Stop ? e.message : e?.stack ?? e}`);
  process.exit(1);
});
