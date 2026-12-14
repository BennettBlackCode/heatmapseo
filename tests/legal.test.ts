import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { hostedOnly } from "../app/(legal)/hosted-only";

const STRIPE = ["STRIPE_SECRET_KEY", "STRIPE_PRICE_PRO"] as const;
afterEach(() => {
  for (const k of STRIPE) delete process.env[k];
});

test("the hosted app's policies are a 404 wherever billing isn't set up", () => {
  for (const k of STRIPE) delete process.env[k];
  assert.throws(() => hostedOnly(), (e: unknown) => String((e as { digest?: string }).digest ?? e).includes("404"));
  process.env.STRIPE_SECRET_KEY = "placeholder";
  process.env.STRIPE_PRICE_PRO = "price_placeholder";
  assert.doesNotThrow(() => hostedOnly());
});

test("every legal page checks for itself, so its text is never streamed with the 404", () => {
  // A layout's notFound() doesn't stop the page under it from rendering: the page must call hostedOnly() first.
  const dir = new URL("../app/(legal)/", import.meta.url);
  const pages = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.deepEqual(pages.sort(), ["privacy", "terms"]);
  for (const page of pages) {
    const source = readFileSync(new URL(`${page}/page.tsx`, dir), "utf8");
    assert.match(source, /export default function \w+\(\) \{\n {2}hostedOnly\(\);\n/, `${page}/page.tsx calls hostedOnly() first`);
  }
});
