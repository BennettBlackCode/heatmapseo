import assert from "node:assert/strict";
import { test } from "node:test";
import { isTarget } from "../tools/geogrid/scan";

const business = { id: "you", name: "مطعم الشام", address: "Dubai", lat: 25.2, lng: 55.27 };
const listing = (name: string) => ({ key: "other", name, lat: 25.2, lng: 55.27 });

test("name fallback tells non-Latin names apart", () => {
  assert.equal(isTarget(listing("مقهى النور"), business), false);
  assert.equal(isTarget(listing("東京寿司"), { ...business, name: "大阪ラーメン" }), false);
  assert.equal(isTarget(listing("مطعم الشام"), business), true);
});

test("names with no letters or digits never match", () => {
  assert.equal(isTarget(listing("★★★"), { ...business, name: "♥" }), false);
});
