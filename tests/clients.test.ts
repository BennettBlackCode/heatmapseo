import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanBusiness, clientMatches } from "../lib/clients/types";
import { addClient, ClientInputError, deleteClient, getClient, listClients, updateClient } from "../lib/server/clients";
import { memoryDb } from "./d1.mjs";

const plumber = { id: "ChIJplumber", name: "Austin Plumbing Co", address: "2110 S Lamar Blvd, Austin, TX 78704", lat: 30.2489, lng: -97.7705, rating: 4.8, reviews: 312, category: "Plumber", placeId: "ChIJplumber", openNow: true };
const dentist = { id: "cid:123456789", name: "Mile High Dental", address: "1600 Glenarm Pl, Denver, CO", lat: 39.744, lng: -104.99 };

test("a business is cleaned down to the Business fields", () => {
  const b = cleanBusiness({ ...plumber, extra: "x", rating: "4.8" });
  assert.ok(b);
  assert.equal(b.rating, undefined, "a rating that isn't a number is dropped");
  assert.equal((b as unknown as Record<string, unknown>).extra, undefined);
  assert.equal(b.openNow, undefined, "open-now is a moment, not a fact to keep");
  assert.equal(cleanBusiness({ name: "No id", lat: 1, lng: 2 }), null);
  assert.equal(cleanBusiness({ ...plumber, lat: 200 }), null);
  assert.equal(cleanBusiness({ ...plumber, id: "has/slash" }), null);
});

test("clients are added, listed by name, updated and removed", async () => {
  const db = memoryDb();
  const first = await addClient(db, "org-a", { business: plumber, label: " Retainer " });
  assert.equal(first.created, true);
  assert.equal(first.client.label, "Retainer");
  assert.equal(first.client.business.reviews, 312);
  await addClient(db, "org-a", { business: dentist });

  assert.deepEqual((await listClients(db, "org-a")).map((c) => c.id), ["ChIJplumber", "cid:123456789"]);

  // Adding again refreshes the snapshot and keeps the label.
  const again = await addClient(db, "org-a", { business: { ...plumber, reviews: 330 } });
  assert.equal(again.created, false);
  assert.equal(again.client.business.reviews, 330);
  assert.equal(again.client.label, "Retainer");

  const edited = await updateClient(db, "org-a", "ChIJplumber", { note: "Call monthly", label: "" });
  assert.equal(edited?.note, "Call monthly");
  assert.equal(edited?.label, null, "an empty label clears it");
  assert.equal((await getClient(db, "org-a", "ChIJplumber"))?.note, "Call monthly");
  assert.equal(await updateClient(db, "org-a", "nope", { note: "x" }), null);
  await assert.rejects(updateClient(db, "org-a", "ChIJplumber", { business: dentist }), ClientInputError);

  await deleteClient(db, "org-a", "ChIJplumber");
  assert.equal(await getClient(db, "org-a", "ChIJplumber"), null);
  assert.equal((await listClients(db, "org-a")).length, 1);
  assert.equal((await listClients(db, "org-b")).length, 0, "another workspace sees none of them");
  // The same business can be a client of two workspaces, each with its own label.
  await addClient(db, "org-b", { business: dentist, label: "Theirs" });
  assert.equal((await getClient(db, "org-a", dentist.id))?.label, null);
  assert.equal((await getClient(db, "org-b", dentist.id))?.label, "Theirs");
  await deleteClient(db, "org-b", dentist.id);
  assert.ok(await getClient(db, "org-a", dentist.id), "deleting in one workspace leaves the other's");
});

test("a bad business is refused", async () => {
  await assert.rejects(addClient(memoryDb(), "org-a", { business: { name: "x" } }), ClientInputError);
});

test("picker filtering matches name, address and label", () => {
  const c = { business: cleanBusiness(plumber)!, label: "Retainer" };
  assert.ok(clientMatches(c, "austin"));
  assert.ok(clientMatches(c, "lamar"));
  assert.ok(clientMatches(c, "retain"));
  assert.ok(clientMatches(c, ""));
  assert.ok(!clientMatches(c, "dental"));
});
