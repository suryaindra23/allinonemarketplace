import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { evaluateAds, validateAdsRules, createAdsReviewService } from "../lib/ads-review.js";

const addDays = (day, n) => new Date(Date.parse(day + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const today = () => "2026-11-29";
const keys = Array.from({ length: 7 }, (_, i) => addDays(today(), i - 7));
const rules = { enabled: true, targetRoas: 9, dailyBudget: null, minSpend: 0, days: 7 };
const apiShop = { id: "api-shop", name: "QA API shop", source: "api" };
function performance(overrides = {}) {
  const days = Object.fromEntries([...keys, today()].map((day) => [day, { ads: { shopee_ads: { expense: 100, gmv: 500 }, meta: { expense: 999999, gmv: 99999999 } } }]));
  return { days, adErrors: [], campaigns: [{ id: 123, name: "QA campaign", status: "ongoing", expense: 700, gmv: 3500 }], ...overrides };
}
function storeFixture(t, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "marketplace-ads-review-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return createAdsReviewService({ file: path.join(directory, "rules.json"), getShops: () => [apiShop], getDaily: async () => performance(), today, addDays, ...options });
}

test("evaluation isolates Shopee Ads and respects no daily limit and no minimum spend", () => {
  assert.deepEqual(validateAdsRules({ ...rules, dailyBudget: "", minSpend: "" }), rules);
  const result = evaluateAds({ shop: apiShop, rules, ...performance(), dayKeys: keys, todayKey: today() });
  assert.equal(result.expense, 700);
  assert.equal(result.revenue, 3500);
  assert.equal(result.roas, 5);
  assert.ok(result.checks.some((check) => check.code === "roas_below_target"));
  assert.ok(result.checks.some((check) => check.code === "no_daily_limit"));
  assert.ok(!result.checks.some((check) => check.code === "daily_limit"));
  assert.equal(result.executionEnabled, false);
  const capped = evaluateAds({ shop: apiShop, rules: { ...rules, dailyBudget: 50 }, ...performance(), dayKeys: keys, todayKey: today() });
  assert.ok(capped.checks.some((check) => check.code === "daily_limit"));
});

test("estimated, missing, incomplete metrics and API errors hold ROAS recommendations", () => {
  for (const alter of [
    (days) => { days[keys[0]].ads.shopee_ads.est = true; },
    (days) => { delete days[keys[0]]; },
    (days) => { days[keys[0]].ads.shopee_ads.has = ["expense"]; },
  ]) {
    const data = performance(); alter(data.days);
    const result = evaluateAds({ shop: apiShop, rules, ...data, dayKeys: keys, todayKey: today() });
    assert.equal(result.roas, null);
    assert.ok(result.checks.some((check) => check.code === "data_incomplete"));
    assert.ok(!result.checks.some((check) => check.code === "roas_below_target"));
  }
  const failed = evaluateAds({ shop: apiShop, rules, ...performance(), errors: [{ source: "Performa harian" }], dayKeys: keys, todayKey: today() });
  assert.equal(failed.complete, false);
});

test("automatic evaluation runs hourly and approvals only record unapplied plans", async (t) => {
  let calls = 0;
  let time = Date.parse("2026-11-29T10:00:00Z");
  const service = storeFixture(t, { getDaily: async (_shop, from, to) => { calls++; assert.equal(from, "2026-11-22"); assert.equal(to, "2026-11-28"); return performance(); }, now: () => time });
  service.configure({ shopId: apiShop.id, ...rules });
  await service.runDue();
  assert.equal(calls, 1);
  await service.runDue();
  assert.equal(calls, 1);
  const proposal = service.list(apiShop.id).report.proposals[0];
  assert.equal(proposal.after, "paused");
  assert.deepEqual(service.decide({ shopId: apiShop.id, proposalId: proposal.id, decision: "approved" }, "QA"), { ok: true, applied: false });
  assert.equal(service.list(apiShop.id).report.proposals[0].decision.applied, false);
  assert.throws(() => service.decide({ shopId: apiShop.id, proposalId: proposal.id, decision: "rejected" }, "QA"), { status: 409 });
  time += 60 * 60_000;
  await service.runDue();
  assert.equal(calls, 2);
  service.configure({ shopId: apiShop.id, ...rules, enabled: false });
  time += 60 * 60_000;
  await service.runDue();
  assert.equal(calls, 2);
});

test("imported campaigns never produce change plans and stale plans cannot be approved", async (t) => {
  const imports = storeFixture(t, { getShops: () => [{ ...apiShop, source: "import" }] });
  imports.configure({ shopId: apiShop.id, ...rules });
  await imports.run(apiShop.id);
  assert.equal(imports.list(apiShop.id).report.proposals.length, 0);
  let time = Date.now();
  const service = storeFixture(t, { now: () => time });
  service.configure({ shopId: apiShop.id, ...rules });
  await service.run(apiShop.id);
  const proposal = service.list(apiShop.id).report.proposals[0];
  time += 60 * 60_000;
  assert.throws(() => service.decide({ shopId: apiShop.id, proposalId: proposal.id, decision: "approved" }, "QA"), { status: 409 });
  service.configure({ shopId: apiShop.id, ...rules, targetRoas: 10 });
  assert.equal(service.list(apiShop.id).report, null);
});
