import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { cleanAddress } from "../lib/analytics";
import { analyticsId, isInvite } from "../lib/server/analytics";

afterEach(() => {
  delete process.env.GOOGLE_ANALYTICS_ID;
});

test("analytics is off until a real measurement ID is set", () => {
  assert.equal(analyticsId(), undefined);
  process.env.GOOGLE_ANALYTICS_ID = "');alert(1)//";
  assert.equal(analyticsId(), undefined);
  process.env.GOOGLE_ANALYTICS_ID = "G-ABC123DEF4";
  assert.equal(analyticsId(), "G-ABC123DEF4");
});

test("an address loses everything but its path and campaign tags before Google sees it", () => {
  const at = "https://app.heatmapseo.com/sign-up";
  assert.equal(cleanAddress(`${at}?email=jo%40acme.com&next=%2Faccept-invite%2Fabc#x`), at);
  assert.equal(cleanAddress(`${at}?utm_source=ph&email=jo%40acme.com&utm_medium=launch`), `${at}?utm_source=ph&utm_medium=launch`);
  assert.equal(cleanAddress(""), "", "no referrer");
});

test("invitations aren't counted", () => {
  assert.equal(isInvite("/accept-invite/abc", undefined), true);
  assert.equal(isInvite(undefined, "jo@acme.com"), true);
  assert.equal(isInvite("/tools/geogrid", undefined), false);
  assert.equal(isInvite(undefined), false);
});

test("only the sign-up pages load the tag, never a workspace, a client portal or a share link", () => {
  const root = new URL("../", import.meta.url);
  const users = ["app", "components", "lib", "tools"]
    .flatMap((dir) => readdirSync(new URL(`${dir}/`, root), { recursive: true }).map((f) => `${dir}/${String(f)}`))
    .filter((f) => /\.tsx?$/.test(f) && /from "(?:@\/lib|\.{1,2}(?:\/lib)?)\/analytics"|googletagmanager|google-analytics/.test(readFileSync(new URL(f, root), "utf8")));
  assert.deepEqual(users.sort(), ["components/account/sign-up-done.tsx", "components/account/sign-up.tsx", "lib/analytics.ts"]);
});
