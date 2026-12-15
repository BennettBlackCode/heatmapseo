import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createdDatabaseId, formatSelfhostConfig, freshWorkerName, parseJsonc, reclaimable, selfhostConfig, WORKER_NAME, workerMissing, workersDevAddress, workersDevNote, workersDevUrl } from "../scripts/selfhost-config.mjs";

const hosted = parseJsonc(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
const database = { name: "heatmapseo", id: "11111111-2222-3333-4444-555555555555" };

test("wrangler.jsonc parses, comments and all", () => {
  assert.equal(hosted.name, "heatmapseo");
  assert.equal(hosted.d1_databases[0].binding, "DB");
  assert.deepEqual(parseJsonc('{ "url": "https://x.dev", // a comment\n /* more */ "list": [1, 2,], }'), { url: "https://x.dev", list: [1, 2] });
});

test("a self-host gets the hosted app's build settings and none of its accounts, domains or vars", () => {
  const c = selfhostConfig(hosted, { name: "my-seo", accountId: "acc", database });
  assert.equal(c.name, "my-seo");
  assert.equal(c.account_id, "acc");
  assert.equal(c.main, hosted.main);
  assert.equal(c.compatibility_date, hosted.compatibility_date);
  assert.deepEqual(c.compatibility_flags, hosted.compatibility_flags);
  assert.deepEqual(c.triggers, hosted.triggers);
  assert.deepEqual(c.d1_databases, [{ binding: "DB", database_name: "heatmapseo", database_id: database.id, migrations_dir: "migrations" }]);
  assert.deepEqual(c.services, [{ binding: "WORKER_SELF_REFERENCE", service: "my-seo" }]);
  assert.equal(c.workers_dev, true);
  assert.equal(c.routes, undefined, "no custom routes by default");
  assert.equal(c.send_email, undefined, "no email binding: links go to the log");
  assert.deepEqual(c.vars, {});
  assert.equal(hosted.vars.HEATMAPSEO_HOSTED, "true", "the hosted app is marked, so its plans fail closed");

  const written = parseJsonc(formatSelfhostConfig(selfhostConfig(hosted, { name: "my-seo", accountId: "acc", database, url: "https://my-seo.acme.workers.dev" })));
  const values = JSON.stringify(written);
  for (const theirs of ["heatmapseo.com", "boldslate", "price_", hosted.d1_databases[0].database_id, hosted.vars.CF_SAAS_ZONE_ID, hosted.vars.CHATWOOT_WEBSITE_TOKEN, hosted.vars.GOOGLE_ANALYTICS_ID]) assert.ok(!values.includes(theirs), theirs);
  assert.deepEqual(written.vars, { BETTER_AUTH_URL: "https://my-seo.acme.workers.dev" });
});

test("a self-host's own domain, sender and earlier settings are kept", () => {
  const c = selfhostConfig(hosted, { name: "heatmapseo", database, url: "https://seo.agency.com/", domain: "seo.agency.com", emailFrom: "SEO <seo@agency.com>" });
  assert.deepEqual(c.routes, [{ pattern: "seo.agency.com", custom_domain: true }]);
  assert.equal(c.vars.BETTER_AUTH_URL, "https://seo.agency.com");
  assert.equal(c.vars.EMAIL_FROM, "SEO <seo@agency.com>");
  assert.deepEqual(c.send_email, hosted.send_email);

  // A second run without the flags keeps what the first one wrote, plus vars added by hand.
  const again = selfhostConfig(hosted, { name: "heatmapseo", database, previous: { ...c, vars: { ...c.vars, EMAIL_BRAND: "Agency" } } });
  assert.deepEqual(again.routes, c.routes);
  assert.deepEqual(again.send_email, c.send_email);
  assert.deepEqual(again.vars, { BETTER_AUTH_URL: "https://seo.agency.com", EMAIL_FROM: "SEO <seo@agency.com>", EMAIL_BRAND: "Agency" });
});

test("a self-host config never says it is the hosted app, even when the marker was added by hand", () => {
  const first = selfhostConfig(hosted, { name: "my-seo", database, url: "https://my-seo.acme.workers.dev" });
  assert.ok(!("HEATMAPSEO_HOSTED" in first.vars));
  const again = selfhostConfig(hosted, { name: "my-seo", database, previous: { ...first, vars: { ...first.vars, HEATMAPSEO_HOSTED: "true" } } });
  assert.ok(!("HEATMAPSEO_HOSTED" in again.vars));
  assert.ok(!formatSelfhostConfig(again).includes("HEATMAPSEO_HOSTED"));
});

test("the self-host config refuses bad input and anything in wrangler.jsonc it can't make its own", () => {
  assert.throws(() => selfhostConfig(hosted, { name: "My_SEO", database }), /Worker name/);
  assert.throws(() => selfhostConfig(hosted, { name: "seo", database, domain: "https://seo.agency.com" }), /hostname/);
  assert.throws(() => selfhostConfig(hosted, { name: "seo", database, emailFrom: "nobody" }), /sender/);
  assert.throws(() => selfhostConfig({ ...hosted, kv_namespaces: [{ binding: "KV", id: "theirs" }] }, { name: "seo", database }), /kv_namespaces/);
  assert.throws(() => selfhostConfig({ ...hosted, services: [{ binding: "OTHER", service: "x" }] }, { name: "seo", database }), /OTHER/);
});

test("the workers.dev address is read from wrangler's output", () => {
  const out = "Uploaded my-seo (3.2 sec)\nDeployed my-seo triggers (0.8 sec)\n  \x1b[36mhttps://my-seo.acme-co.workers.dev\x1b[39m\n  schedule: */2 * * * *";
  assert.equal(workersDevUrl(out, "my-seo"), "https://my-seo.acme-co.workers.dev");
  assert.equal(workersDevUrl("https://other.acme.workers.dev", "my-seo"), null);
  assert.equal(workersDevUrl("no address here", "my-seo"), null);
});

test("the last words of a deploy say a new workers.dev address can 404 for a minute, and nothing for a custom domain", () => {
  assert.match(workersDevNote("https://heatmapseo-ab12.acme-co.workers.dev"), /404 for about a minute.*wait a minute and reload\.$/);
  assert.match(workersDevNote("https://heatmapseo-ab12.acme-co.workers.dev/"), /404/);
  assert.equal(workersDevNote("https://seo.example.com"), "");
  assert.equal(workersDevNote(undefined), "");
});

test("a first install gets a random name, never the hosted app's", () => {
  const name = freshWorkerName(new Uint8Array([0, 35, 36, 200]));
  assert.equal(name, "heatmapseo-a9au");
  assert.ok(WORKER_NAME.test(name));
  assert.notEqual(freshWorkerName(new Uint8Array([1, 2, 3, 4])), freshWorkerName(new Uint8Array([5, 6, 7, 8])));
  assert.equal(workersDevAddress("my-seo", "acme-co"), "https://my-seo.acme-co.workers.dev", "the same address the deploy prints");
});

test("wrangler's answers are read: a free Worker name, and a new database's id", () => {
  assert.ok(workerMissing("\x1b[31m✘ [ERROR]\x1b[0m A request to the Cloudflare API failed. This Worker does not exist on your account. [code: 10007]"));
  assert.ok(!workerMissing("Authentication error [code: 10000]"), "any other failure is not a free name");
  const snippet = `✅ Successfully created DB 'my-seo'\n{\n  "d1_databases": [\n    {\n      "binding": "my_seo",\n      "database_name": "my-seo",\n      "database_id": "8A1B2C3D-0000-4000-8000-123456789ABC"\n    }\n  ]\n}`;
  assert.equal(createdDatabaseId(snippet), "8a1b2c3d-0000-4000-8000-123456789abc");
  assert.equal(createdDatabaseId('database_id = "8a1b2c3d-0000-4000-8000-123456789abc"'), "8a1b2c3d-0000-4000-8000-123456789abc");
  assert.equal(createdDatabaseId("no snippet"), null);
});

/* The script itself, with stand-in wrangler commands: nothing here reaches Cloudflare. */

const ROOT = fileURLToPath(new URL("..", import.meta.url));

// FAKE_CF=ok: Cloudflare answers every step. FAKE_FAIL="d1 create" (or another command): that one times out, and a
// create that times out has still made the database, as Cloudflare's can. FAKE_DB=exists: another app's database,
// made long ago, already has the name.
const FAKE_WRANGLER = `#!/bin/sh
echo "$*" >> "$FAKE_LOG"
if [ "$1 $2" = "$FAKE_FAIL" ]; then
  if [ "$1 $2" = "d1 create" ]; then date -u +%Y-%m-%dT%H:%M:%SZ > "$FAKE_DIR/made-db"; fi
  echo "A request to the Cloudflare API failed. [code: 524]" >&2; exit 1
fi
case "$1 $2" in
  "deployments list")
    if [ "$FAKE_WORKER" = exists ]; then echo '[{"id":"1"}]'; exit 0; fi
    if [ "$FAKE_WORKER" = error ]; then echo "Authentication error [code: 10000]" >&2; exit 1; fi
    echo "This Worker does not exist on your account. [code: 10007]" >&2; exit 1;;
  "d1 list")
    if [ "$FAKE_DB" = exists ]; then echo "[{\\"uuid\\":\\"u-1\\",\\"name\\":\\"$FAKE_NAME\\",\\"created_at\\":\\"2025-03-01T00:00:00.000000Z\\"}]"
    elif [ -f "$FAKE_DIR/made-db" ]; then echo "[{\\"uuid\\":\\"u-1\\",\\"name\\":\\"$FAKE_NAME\\",\\"created_at\\":\\"$(cat "$FAKE_DIR/made-db")\\"}]"
    else echo "[]"; fi; exit 0;;
  "d1 create")
    if [ "$FAKE_CF" = ok ]; then date -u +%Y-%m-%dT%H:%M:%SZ > "$FAKE_DIR/made-db"; echo 'database_id = "8a1b2c3d-0000-4000-8000-123456789abc"'; exit 0; fi;;
  "d1 migrations")
    if [ "$FAKE_CF" = ok ]; then exit 0; fi;;
  "secret list")
    if [ "$FAKE_CF" = ok ]; then echo "[]"; exit 0; fi;;
  "secret bulk")
    if [ "$FAKE_CF" = ok ]; then cat > "$FAKE_DIR/secrets.json"; exit 0; fi;;
esac
echo "not part of this test: $*" >&2
exit 1
`;

const FAKE_OPENNEXT = `#!/bin/sh
if [ "$FAKE_CF" != ok ]; then exit 1; fi
if [ "$1" = deploy ]; then echo "Deployed $FAKE_NAME"; echo "  https://$FAKE_NAME.acme.workers.dev"; fi
exit 0
`;

/** A scratch checkout for the script: a copy of wrangler.jsonc and the stand-in commands. The script writes its files here. */
function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "selfhost-"));
  copyFileSync(join(ROOT, "wrangler.jsonc"), join(dir, "wrangler.jsonc"));
  mkdirSync(join(dir, "bin"));
  for (const [cmd, body] of [["wrangler", FAKE_WRANGLER], ["opennextjs-cloudflare", FAKE_OPENNEXT]]) {
    writeFileSync(join(dir, "bin", cmd), body);
    chmodSync(join(dir, "bin", cmd), 0o755);
  }
  return dir;
}

type Fake = { worker?: "exists" | "missing" | "error"; db?: "exists" | "missing"; cf?: "ok"; fail?: string; name?: string };

/** Runs the script in `dir` (a new scratch checkout when none is given, deleted after). */
function selfhost(args: string[], fake: Fake = {}, dir?: string) {
  const own = !dir;
  const root = dir ?? scratch();
  try {
    const log = join(root, "calls.log");
    writeFileSync(log, "");
    // The account comes from the options and the files here, never from the shell this test runs in.
    const shell = { ...process.env };
    delete shell.CLOUDFLARE_ACCOUNT_ID;
    const r = spawnSync(process.execPath, [join(ROOT, "scripts/selfhost.mjs"), ...args], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...shell,
        HEATMAPSEO_SELFHOST_ROOT: root,
        HEATMAPSEO_SELFHOST_BIN: join(root, "bin"),
        FAKE_DIR: root,
        FAKE_LOG: log,
        FAKE_WORKER: fake.worker ?? "missing",
        FAKE_DB: fake.db ?? "missing",
        FAKE_CF: fake.cf ?? "",
        FAKE_FAIL: fake.fail ?? "",
        FAKE_NAME: fake.name ?? "my-seo",
      },
    });
    return { status: r.status, out: `${r.stdout}${r.stderr}`, calls: readFileSync(log, "utf8").trim().split("\n").filter(Boolean) };
  } finally {
    if (own) rmSync(root, { recursive: true, force: true });
  }
}

test("a first install never deploys over a Worker that is already there", () => {
  const r = selfhost(["--name", "my-seo", "--account", "acc"], { worker: "exists" });
  assert.equal(r.status, 1);
  assert.match(r.out, /already has a Worker named "my-seo"/);
  assert.deepEqual(r.calls, ["deployments list --name my-seo --json"], "it stops before touching anything");
});

test("a first install stops when it can't tell whether the Worker exists", () => {
  const r = selfhost(["--name", "my-seo", "--account", "acc"], { worker: "error" });
  assert.equal(r.status, 1);
  assert.match(r.out, /Couldn't check whether a Worker named "my-seo" already exists/);
  assert.equal(r.calls.length, 1);
});

test("a first install never takes over another app's database", () => {
  const r = selfhost(["--name", "my-seo", "--account", "acc"], { db: "exists" });
  assert.equal(r.status, 1);
  assert.match(r.out, /already has a D1 database named "my-seo"/);
  assert.ok(!r.calls.some((c) => c.startsWith("d1 create")), r.calls.join("; "));
});

test("a first install with a free name goes on to create its database, under a random name by default", () => {
  const named = selfhost(["--name", "my-seo", "--account", "acc"]);
  assert.ok(named.calls.includes("d1 create my-seo --no-update-config"), named.calls.join("; "));
  const unnamed = selfhost(["--account", "acc"]);
  const checked = /^deployments list --name (\S+) --json$/.exec(unnamed.calls[0] ?? "")?.[1];
  assert.match(checked ?? "", /^heatmapseo-[a-z0-9]{4}$/);
});

test("the dry run shows the account it was given", () => {
  const r = selfhost(["--dry-run", "--account", "0123abcd"]);
  assert.equal(r.status, 0);
  assert.match(r.out, /"account_id": "0123abcd"/);
  assert.match(r.out, /is a random name: a real run picks a new one/);
  assert.deepEqual(r.calls, [], "a dry run calls nothing");
});

test("a run that stops partway keeps its options, so running it again (even plainly) carries on", () => {
  const dir = scratch();
  try {
    // Cloudflare times out on the create after making the database.
    const first = selfhost(["--name", "my-seo", "--account", "acc", "--admin", "owner@agency.com"], { cf: "ok", fail: "d1 create" }, dir);
    assert.equal(first.status, 1);
    assert.match(first.out, /Creating the database failed\. Fix the error above, then run the same command again\./);
    assert.ok(!existsSync(join(dir, "wrangler.selfhost.jsonc")));

    const preview = selfhost(["--dry-run"], {}, dir);
    assert.match(preview.out, /carries on with its options: --name my-seo --admin owner@agency\.com/);
    assert.match(preview.out, /"account_id": "acc"/);
    assert.match(preview.out, /HEATMAPSEO_SECRET if they aren't set yet, and ADMIN_EMAILS/);
    assert.deepEqual(preview.calls, []);

    const again = selfhost([], { cf: "ok" }, dir);
    assert.equal(again.status, 0, again.out);
    assert.match(again.out, /Using the existing database \(u-1\)/, "the database the last run made is this install's own");
    assert.ok(!again.calls.some((c) => c.startsWith("d1 create")), again.calls.join("; "));
    const config = parseJsonc(readFileSync(join(dir, "wrangler.selfhost.jsonc"), "utf8"));
    assert.deepEqual([config.name, config.account_id, config.d1_databases[0].database_id, config.vars.BETTER_AUTH_URL], ["my-seo", "acc", "u-1", "https://my-seo.acme.workers.dev"]);
    assert.equal(JSON.parse(readFileSync(join(dir, "secrets.json"), "utf8")).ADMIN_EMAILS, "owner@agency.com", "--admin wasn't lost");
    assert.match(again.out, /Done\. HeatmapSEO is live at https:\/\/my-seo\.acme\.workers\.dev/);
    assert.ok(!existsSync(join(dir, ".selfhost-run.json")), "a finished run leaves nothing to carry on with");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the database a stopped run was creating is only taken back in the same account", () => {
  const dir = scratch();
  try {
    selfhost(["--name", "my-seo", "--account", "acc"], { cf: "ok", fail: "d1 create" }, dir);
    const elsewhere = selfhost(["--account", "other"], { cf: "ok" }, dir);
    assert.equal(elsewhere.status, 1);
    assert.match(elsewhere.out, /already has a D1 database named "my-seo"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every failed step says to run the same command again", () => {
  for (const fail of ["d1 list", "d1 migrations", "secret list"]) {
    const r = selfhost(["--name", "my-seo", "--account", "acc"], { cf: "ok", fail });
    assert.equal(r.status, 1, fail);
    assert.match(r.out, /run the same command again\. It picks up where it left off, with the same options\./, fail);
    assert.doesNotMatch(r.out, /run `pnpm run selfhost` again/, fail);
  }
});

test("only the database a stopped run issued the create for, made after that run started, is taken back", () => {
  const creating = { account: "acc", database: "my-seo", runStartedAt: "2026-12-14T10:00:00.000Z" };
  const db = (created_at?: string, name = "my-seo") => ({ uuid: "u-1", name, created_at });
  assert.ok(reclaimable(creating, db("2026-12-14T10:00:20.442097Z"), "acc"));
  assert.ok(reclaimable(creating, db("2026-12-14T09:59:30Z"), "acc"), "this computer's clock can be a little ahead");
  assert.ok(!reclaimable(creating, db("2025-03-01T00:00:00Z"), "acc"), "made before the run started: another app's");
  assert.ok(!reclaimable(creating, db("2026-12-14T12:00:00Z"), "acc"), "made long after: not by that create");
  assert.ok(!reclaimable(creating, db(undefined), "acc"), "no creation time, no taking back");
  assert.ok(!reclaimable(creating, db("2026-12-14T10:00:20Z"), "other"), "another account");
  assert.ok(!reclaimable(creating, db("2026-12-14T10:00:20Z", "openlocal"), "acc"), "another name");
  assert.ok(!reclaimable(undefined, db("2026-12-14T10:00:20Z"), "acc"), "no create was issued");
  assert.ok(!reclaimable({ account: "acc", database: "my-seo" }, db("2026-12-14T10:00:20Z"), "acc"), "no start time recorded");
});

test("a first run refused on an existing database name never takes that database on a re-run", () => {
  const dir = scratch();
  const fake = { cf: "ok" as const, db: "exists" as const, name: "openlocal" };
  try {
    const first = selfhost(["--name", "openlocal", "--account", "acc"], fake, dir);
    assert.equal(first.status, 1);
    assert.match(first.out, /already has a D1 database named "openlocal"/);
    assert.ok(!("creating" in JSON.parse(readFileSync(join(dir, ".selfhost-run.json"), "utf8"))), "refused before any create, so none is recorded");

    const again = selfhost([], fake, dir);
    assert.equal(again.status, 1);
    assert.match(again.out, /carries on with its options: --name openlocal/);
    assert.match(again.out, /already has a D1 database named "openlocal"/);

    // Even a run file that says a create was issued doesn't take a database made before that run started.
    writeFileSync(join(dir, ".selfhost-run.json"), JSON.stringify({ name: "openlocal", account: "acc", creating: { account: "acc", database: "openlocal", runStartedAt: new Date().toISOString() } }));
    const claimed = selfhost([], fake, dir);
    assert.equal(claimed.status, 1);
    assert.match(claimed.out, /already has a D1 database named "openlocal"/);

    for (const r of [first, again, claimed]) assert.ok(!r.calls.some((c) => /^d1 (create|migrations)/.test(c)), r.calls.join("; "));
    assert.ok(!existsSync(join(dir, "wrangler.selfhost.jsonc")), "nothing was set up on that database");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
