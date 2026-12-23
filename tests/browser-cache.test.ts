import test from "node:test";
import assert from "node:assert/strict";
import { optionalCache } from "../src/browser-cache";

test("unavailable browser storage does not reject server loading", async () => {
  assert.equal(await optionalCache(() => Promise.reject(new Error("denied"))), undefined);
  assert.equal(await optionalCache(() => { throw new Error("disabled"); }), undefined);
});

test("blocked browser storage finishes without waiting for IndexedDB", async () => {
  assert.equal(await optionalCache(() => new Promise<never>(() => {}), 10), undefined);
});

test("working browser storage preserves the saved snapshot", async () => {
  const snapshot = { invoices: ["invoice"] };
  assert.equal(await optionalCache(async () => snapshot), snapshot);
});
