import test from "node:test";
import assert from "node:assert/strict";
import { runShopApi, classifyApiError } from "../lib/api-runtime.js";
import { assertSingleCurrency, shopCurrency } from "../lib/currencies.js";

test("API reads coalesce concurrent requests and cache results without sharing mutable objects", async () => {
  const shop = { shopId: 98765432101 };
  let calls = 0;
  const read = async () => { calls++; await new Promise((resolve) => setTimeout(resolve, 10)); return { rows: [1] }; };
  const [a, b] = await Promise.all([runShopApi(shop, "GET", "/api/v2/ads/get_total_balance", {}, read), runShopApi(shop, "GET", "/api/v2/ads/get_total_balance", {}, read)]);
  assert.equal(calls, 1); a.rows.push(2); assert.deepEqual(b.rows, [1]);
  assert.deepEqual(await runShopApi(shop, "GET", "/api/v2/ads/get_total_balance", {}, read), { rows: [1] });
  await runShopApi({ shopId: 98765432102 }, "GET", "/api/v2/ads/get_total_balance", {}, read);
  assert.equal(calls, 2);
});

test("permission failures are classified and cooled down; writes and orders are not cached", async () => {
  let failures = 0;
  const denied = async () => { failures++; throw Object.assign(new Error("App does not have permission"), { code: "error_api_permission" }); };
  const shop = { shopId: 98765432103 };
  await assert.rejects(() => runShopApi(shop, "GET", "/api/v2/ads/get_total_balance", {}, denied));
  await assert.rejects(() => runShopApi(shop, "GET", "/api/v2/ads/get_total_balance", {}, denied));
  assert.equal(failures, 1);
  assert.equal(classifyApiError("error_api_permission"), "denied");
  assert.equal(classifyApiError("invalid_access_token"), "authorization");
  let reads = 0;
  for (let i = 0; i < 2; i++) await runShopApi(shop, "GET", "/api/v2/order/get_order_detail", {}, async () => ++reads);
  assert.equal(reads, 2);
  for (let i = 0; i < 2; i++) await runShopApi(shop, "POST", "/api/v2/ads/edit_manual_product_ads", {}, async () => ++reads);
  assert.equal(reads, 4);
});

test("financial totals reject mixed or unknown currencies and retain imported IDR conventions", () => {
  assert.equal(shopCurrency({ source: "api", region: "MY" }), "MYR");
  assert.equal(shopCurrency({ source: "import", platform: "shopee" }), "IDR");
  assert.equal(assertSingleCurrency([{ source: "api", region: "ID" }, { source: "import" }]), "IDR");
  assert.throws(() => assertSingleCurrency([{ source: "api", region: "ID" }, { source: "api", region: "SG" }]), { status: 400 });
  assert.throws(() => assertSingleCurrency([{ source: "api" }]), { status: 409 });
});

test("API concurrency is bounded without dropping queued work", async () => {
  const { withApiSlot } = await import("../lib/api-runtime.js");
  let active = 0, peak = 0;
  const results = await Promise.all(Array.from({ length: 18 }, (_, index) => withApiSlot(async () => {
    active++; peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--; return index;
  })));
  assert.equal(peak, 6); assert.equal(results.length, 18);
});

test("reports and Excel retain the chosen currency and reject mixed-currency totals", async () => {
  const { buildReport, reportXlsx } = await import("../lib/report.js");
  const { readXlsx } = await import("../lib/xlsx.js");
  const shop = { id: "demo-qa", source: "demo", name: "Currency QA", currency: "MYR" };
  const report = await buildReport([shop], { end: "2026-11", count: 1 });
  assert.equal(report.currency, "MYR");
  assert.ok(report.insights.every((line) => !line.includes("Rp")));
  assert.match(JSON.stringify(readXlsx(reportXlsx(report))), /MYR/);
  await assert.rejects(() => buildReport([shop, { ...shop, id: "demo-us", currency: "SGD" }], { end: "2026-11" }), { status: 400 });
});

test("expired request budgets reject queued work without affecting other requests", async () => {
  const { withApiBudget, apiTimeout, withApiSlot } = await import("../lib/api-runtime.js");
  let executed = false;
  await assert.rejects(() => withApiBudget(-1, () => withApiSlot(async () => { executed = true; })), { code: "sync_deferred" });
  assert.equal(executed, false);
  assert.equal(apiTimeout(), 15000);
  await Promise.all([
    withApiBudget(-1, async () => assert.throws(apiTimeout, { code: "sync_deferred" })),
    withApiBudget(10000, async () => assert.ok(apiTimeout() > 0 && apiTimeout() <= 10000)),
  ]);
});
