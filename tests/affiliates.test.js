import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAffiliateStore } from "../lib/affiliates.js";

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "marketplace-affiliate-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  let day = "2026-11-29";
  const options = { file: path.join(temp, "affiliate.json"), getShops: () => [{ id: "one", name: "One", source: "import" }, { id: "two", name: "Two", source: "api" }], today: () => day };
  return { store: createAffiliateStore(options), options, nextDay: () => { day = "2026-11-30"; } };
}
const settings = (shopId, overrides = {}) => ({ shopId, dailyLimit: 1000, productIds: ["123456"], commission: 10, message: "Rencana undangan dari pengelola", ...overrides });

test("daily target is capped at 1000 per shop, queues are persistent and candidates are not repeated", (t) => {
  const { store, options, nextDay } = fixture(t);
  const usernames = Array.from({ length: 1005 }, (_, i) => `creator_${i}`).join("\n");
  assert.deepEqual(store.add({ shopId: "one", usernames: usernames + "\n@CREATOR_1" }), { added: 1005, duplicates: 1 });
  assert.throws(() => store.prepare({ shopId: "one" }), { status: 400 });
  assert.throws(() => store.configure(settings("one", { dailyLimit: 1001 })), { status: 400 });
  store.configure(settings("one"));
  assert.equal(store.prepare({ shopId: "one" }).prepared, 1000);
  assert.throws(() => store.configure(settings("one", { dailyLimit: 999 })), { status: 409 });
  assert.equal(store.prepare({ shopId: "one" }).prepared, 0);
  const recreated = createAffiliateStore(options);
  assert.equal(recreated.list("one").queue.length, 1000);
  assert.equal(recreated.list("one").sendingEnabled, false);
  assert.equal(recreated.list("one").quotaVerified, false);
  store.add({ shopId: "two", usernames });
  store.configure(settings("two"));
  assert.equal(store.prepare({ shopId: "two" }).prepared, 1000);
  nextDay();
  assert.equal(store.prepare({ shopId: "one" }).prepared, 5);
  assert.equal(store.list("one").summary.reservedToday, 5);
  assert.equal(new Set(store.list("one").queue.map((entry) => entry.username)).size, 1005);
});

test("exclusions, cancellation, campaign snapshots and CSV exports do not claim delivery", (t) => {
  const { store } = fixture(t);
  store.add({ shopId: "one", usernames: "first_user\nsecond_user" });
  const excluded = store.list("one").candidates[0];
  store.candidate({ shopId: "one", id: excluded.id, status: "excluded" });
  store.configure(settings("one", { message: "=CSV formula must remain text" }));
  assert.equal(store.prepare({ shopId: "one" }).prepared, 1);
  const queued = store.list("one").queue[0];
  store.configure(settings("one", { commission: 20 }));
  assert.equal(store.list("one").queue[0].campaign.commission, 10);
  const csv = store.csv("one");
  assert.match(csv, /Antrean lokal belum dikirim/);
  assert.match(csv, /'=CSV formula/);
  assert.throws(() => store.candidate({ shopId: "one", id: queued.candidateId, status: "excluded" }), { status: 409 });
  store.cancel({ shopId: "one", id: queued.id });
  assert.equal(store.list("one").summary.pending, 0);
  assert.equal(store.list("one").summary.available, 1);
  assert.equal(store.list("two").candidates.length, 0);
  assert.throws(() => store.cancel({ shopId: "two", id: queued.id }), { status: 404 });
});

test("invalid imports are atomic and serverless storage remains closed", (t) => {
  const { store, options } = fixture(t);
  assert.throws(() => store.add({ shopId: "one", usernames: "valid_name\nhttps://bad.example/profile" }), { status: 400 });
  assert.equal(store.list("one").candidates.length, 0);
  assert.throws(() => store.add({ shopId: "missing", usernames: "valid_name" }), { status: 400 });
  const readonly = createAffiliateStore({ ...options, writable: false });
  assert.throws(() => readonly.add({ shopId: "one", usernames: "valid_name" }), { status: 503 });
  assert.equal(readonly.list("one").candidates.length, 0);
});
