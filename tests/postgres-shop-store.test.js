import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { createTokenCipher, createPostgresShopStore } from "../lib/postgres-shop-store.js";

test("token encryption rejects tampering, swapped shops and different environments", () => {
  const cipher = createTokenCipher("k".repeat(64), "123:live");
  const token = { accessToken: "private-access", refreshToken: "private-refresh", expiresAt: Date.now() + 3600000 };
  const blob = cipher.encrypt(1, token);
  assert.ok(!blob.includes(token.accessToken));
  assert.deepEqual(cipher.decrypt(1, blob), token);
  assert.throws(() => cipher.decrypt(2, blob));
  assert.throws(() => cipher.decrypt(1, blob.replace("v1", "v2")));
  assert.throws(() => createTokenCipher("k".repeat(64), "123:test").decrypt(1, blob));
  assert.throws(() => createTokenCipher("other".repeat(16), "123:live").decrypt(1, blob));
});

test("PostgreSQL persists shops, isolates environments and serializes token refresh", { skip: !process.env.TEST_DATABASE_URL, timeout: 15000 }, async (t) => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const partnerId = Math.floor(Date.now() / 1000);
  const options = { pool, partnerId, environment: "live", encryptionKey: "test-key".repeat(8) };
  const store = createPostgresShopStore(options);
  await store.workspace("initialization", {}, async () => {
    const nested = createPostgresShopStore({ ...options, environment: "nested-test" });
    assert.deepEqual(await nested.list(), []);
  });
  t.after(async () => {
    await pool.query("DELETE FROM marketplace_shopee_connections WHERE partner_id=$1", [partnerId]);
    await pool.query("DELETE FROM marketplace_shopee_sales_cache WHERE partner_id=$1", [partnerId]);
    for (const table of ["marketplace_api_cache", "marketplace_api_health", "marketplace_workspaces"]) await pool.query(`DELETE FROM ${table} WHERE partner_id=$1`, [partnerId]);
    await pool.end();
  });
  const shop = { id: "shopee-42", shopId: 42, platform: "shopee", name: "Test shop" };
  await store.connect(shop, { accessToken: "expired", refreshToken: "single-use-refresh", expiresAt: 0 });
  const secondInstance = createPostgresShopStore(options);
  await store.connectMany([{ ...shop, shopId: 50 }, { ...shop, shopId: 51 }], { accessToken: "access", refreshToken: "refresh", expiresAt: Date.now() + 3600000 });
  await assert.rejects(() => store.connectMany([{ ...shop, shopId: 52 }, { ...shop, shopId: "invalid" }], { accessToken: "access" }));
  assert.equal((await store.list()).length, 3);
  await pool.query("DELETE FROM marketplace_shopee_connections WHERE partner_id=$1 AND shop_id IN (50,51)", [partnerId]);
  assert.deepEqual(await secondInstance.list(), [shop]);
  assert.deepEqual(await createPostgresShopStore({ ...options, environment: "test" }).list(), []);
  let refreshes = 0;
  const refresh = async () => {
    refreshes++;
    await new Promise((resolve) => setTimeout(resolve, 50));
    return { accessToken: "fresh-access", refreshToken: "fresh-refresh", expiresAt: Date.now() + 3600000 };
  };
  assert.deepEqual(await Promise.all([store.accessToken(42, refresh), secondInstance.accessToken(42, refresh)]), ["fresh-access", "fresh-access"]);
  assert.equal(refreshes, 1);
  const row = (await pool.query("SELECT token_blob FROM marketplace_shopee_connections WHERE partner_id=$1", [partnerId])).rows[0];
  assert.ok(!row.token_blob.includes("fresh-access"));
  await secondInstance.saveShop({ ...shop, name: "Renamed" });
  assert.equal((await store.list())[0].name, "Renamed");
  await Promise.all([store.saveSalesDays(42, { "2026-11-01": { gmv: 10 } }), secondInstance.saveSalesDays(42, { "2026-11-02": { gmv: 20 } })]);
  assert.equal(Object.keys((await store.loadSales(42)).days).length, 2);
  await store.invalidateSales(42, ["2026-11-01"]);
  assert.deepEqual((await secondInstance.loadSales(42)).days, { "2026-11-02": { gmv: 20 } });
  await store.cache(42, "test-cache", { count: 1 }, 60000);
  assert.deepEqual(await secondInstance.cached(42, "test-cache"), { count: 1 });
  assert.equal(await secondInstance.cached(43, "test-cache"), null);
  await store.recordHealth(42, "/api/v2/order/get_order_list", "available", "");
  assert.equal((await secondInstance.health())[0].state, "available");
  const increment = async (storage) => { const data = storage.read(); await new Promise((resolve) => setTimeout(resolve, 10)); data.count++; storage.save(data); };
  await Promise.all([store.workspace("counter", { count: 0 }, increment), secondInstance.workspace("counter", { count: 0 }, increment)]);
  assert.equal(await store.workspace("counter", {}, (storage) => storage.read().count), 2);
  await assert.rejects(() => store.workspace("counter", {}, (storage) => { storage.save({ count: 999 }); throw new Error("rollback"); }));
  assert.equal(await store.workspace("counter", {}, (storage) => storage.read().count), 2);
  await store.invalidateApiCache(42);
  assert.equal(await secondInstance.cached(42, "test-cache"), null);
});

test("hosted callback connects a real shop through the PostgreSQL adapter", { skip: !process.env.TEST_DATABASE_URL, timeout: 15000 }, async (t) => {
  const { passwordHash } = await import("../lib/auth.js");
  const fs = await import("node:fs");
  const temp = fs.mkdtempSync("/tmp/marketplace-online-test-");
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  Object.assign(process.env, { VERCEL: "1", NODE_ENV: "production", DATABASE_URL: process.env.TEST_DATABASE_URL,
    DASHBOARD_DATA_DIR: temp, DEMO: "false", MCPSHOPEE_DIR: "/tmp/marketplace-empty-mcp", SHOPEE_PARTNER_ID: "7654321", SHOPEE_PARTNER_KEY: "test-only-key", SHOPEE_ADS_PARTNER_ID: "7654300", SHOPEE_AFFILIATE_PARTNER_KEY: "",
    SHOPEE_REDIRECT_URL: "https://dashboard.example.test/auth/callback", DASHBOARD_ADMIN_EMAIL: "test@example.test",
    DASHBOARD_PASSWORD_HASH: await passwordHash("Test hosted passphrase"), DASHBOARD_SESSION_SECRET: "s".repeat(64) });
  const actualFetch = globalThis.fetch;
  let orderReads = 0;
  globalThis.fetch = async (url, options) => {
    const endpoint = new URL(url);
    if (endpoint.hostname.includes("shopee")) {
      if (endpoint.pathname === "/api/v2/auth/token/get") {
        const body = JSON.parse(options.body);
        if (body.code === "main-test") { assert.equal(body.main_account_id, 77); assert.equal(body.shop_id, undefined); }
        if (body.code === "code-only") { assert.equal(body.shop_id, undefined); assert.equal(body.main_account_id, undefined); }
        return Response.json({ access_token: "private-access", refresh_token: "private-refresh", expire_in: 14400,
          ...(body.code === "main-test" ? { shop_id_list: [43, 44, 43] } : body.code === "code-only" ? { shop_id_list: [45] } : {}) });
      }
      if (endpoint.pathname === "/api/v2/shop/get_shop_info") return Response.json({ response: { shop_name: "Connected online", region: "ID" } });
      if (endpoint.pathname === "/api/v2/order/get_order_list") {
        orderReads++;
        if (orderReads === 2) throw Object.assign(new Error("Resume next request"), { code: "sync_deferred" });
        assert.equal(Number(endpoint.searchParams.get("time_to")) - Number(endpoint.searchParams.get("time_from")), 86399);
        return Response.json({ response: { order_list: [], more: false } });
      }
      if (endpoint.pathname === "/api/v2/ads/get_total_balance") return Response.json({ response: { total_balance: 1000 } });
      if (endpoint.pathname === "/api/v2/ads/get_product_level_campaign_id_list") return Response.json({ response: { campaign_list: [] } });
      if (endpoint.pathname === "/api/v2/ads/get_all_cpc_ads_daily_performance") {
        const parse = (value) => value.split("-").reverse().join("-");
        const rows = [];
        for (let day = Date.parse(parse(endpoint.searchParams.get("start_date"))); day <= Date.parse(parse(endpoint.searchParams.get("end_date"))); day += 86400000) rows.push({ date: new Date(day).toISOString().slice(0,10).split("-").reverse().join("-"), expense: 100, broad_gmv: 500 });
        return Response.json({ response: { data_list: rows } });
      }
      throw new Error("Unexpected Shopee request");
    }
    return actualFetch(url, options);
  };
  const { default: handler } = await import("../api/index.js");
  const { createServer } = await import("node:http");
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://localhost:" + server.address().port;
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  t.after(async () => {
    globalThis.fetch = actualFetch;
    await new Promise((resolve) => server.close(resolve));
    await pool.query("DELETE FROM marketplace_shopee_connections WHERE partner_id IN (7654321,7654300)");
    for (const table of ["marketplace_api_cache", "marketplace_api_health", "marketplace_workspaces", "marketplace_shopee_sales_cache"]) await pool.query(`DELETE FROM ${table} WHERE partner_id IN (7654321,7654300)`);
    await pool.end();
  });
  let cookie = "", csrf = "";
  const request = (route, options = {}) => actualFetch(base + route, { redirect: "manual", ...options, headers: { Cookie: cookie, Origin: base.replace("http:", "https:"), "Content-Type": "application/json", "X-CSRF-Token": csrf } });
  const login = await request("/api/login", { method: "POST", body: JSON.stringify({ email: "test@example.test", password: "Test hosted passphrase" }) });
  assert.equal(login.status, 200);
  cookie = login.headers.get("set-cookie").split(";")[0]; csrf = (await login.json()).csrf;
  let status = await (await request("/api/status")).json();
  assert.equal(status.shopConnectionsWritable, true); assert.equal(status.demo, false); assert.equal(status.shops.length, 0);
  assert.equal((await request("/auth/callback?code=test&shop_id=42&state=wrong")).status, 403);
  const auth = await (await request("/api/auth/url")).json();
  assert.ok(auth.url.includes("state="));
  assert.equal((await request("/auth/callback?code=test&shop_id=42&state=" + csrf)).status, 302);
  status = await (await request("/api/status")).json();
  assert.equal(status.shops.length, 1); assert.equal(status.shops[0].name, "Connected online");
  assert.ok(!JSON.stringify(status).includes("private-access"));
  assert.equal((await request("/auth/callback?code=main-test&main_account_id=77&state=" + csrf)).status, 302);
  status = await (await request("/api/status")).json();
  assert.equal(status.shops.length, 3);
  assert.equal((await request("/auth/callback?code=code-only&state=" + csrf)).status, 302);
  status = await (await request("/api/status")).json();
  assert.equal(status.shops.length, 4);
  const { getDailySales } = await import("../lib/sales.js");
  const { withApiBudget } = await import("../lib/api-runtime.js");
  const shop = { id: "shopee-42", shopId: 42, name: "Connected online" };
  const deferred = await withApiBudget(-1, () => getDailySales(shop, 7));
  assert.equal(deferred.syncing, true); assert.equal(deferred.error, null); assert.equal(orderReads, 0);
  const partial = await getDailySales(shop, 7);
  assert.equal(partial.syncing, true); assert.equal(partial.error, null);
  assert.equal(Object.values(partial.days).filter(Boolean).length, 1);
  const resumed = await getDailySales(shop, 7);
  assert.equal(Object.values(resumed.days).filter(Boolean).length, 4);
  assert.equal((await request("/auth/callback?auth_code=not-an-api-code&state=" + csrf)).status, 400);
  assert.equal((await request("/auth/callback?code=test&main_account_id=-1&state=" + csrf)).status, 400);
  assert.equal((await request("/auth/callback?code=test&main_account_id=77&state=wrong")).status, 403);
  const settings = await request("/api/ads/review/settings", { method: "POST", body: JSON.stringify({ shopId: "shopee-42", enabled: true, targetRoas: 9, dailyBudget: null, minSpend: 0, days: 7 }) });
  assert.equal(settings.status, 200);
  const review = await (await request("/api/ads/review?shopId=shopee-42")).json();
  assert.equal(review.writable, true); assert.equal(review.scheduleMode, "on_open"); assert.equal(review.report.roas, 5); assert.equal(review.report.complete, true);
  const again = await (await request("/api/ads/review?shopId=shopee-42")).json();
  assert.equal(again.report.evaluatedAt, review.report.evaluatedAt);
  const candidates = await request("/api/affiliates/candidates", { method: "POST", body: JSON.stringify({ shopId: "shopee-42", usernames: "candidate_test" }) });
  assert.equal(candidates.status, 200);
  const affiliate = await (await request("/api/affiliates?shopId=shopee-42")).json();
  assert.equal(affiliate.writable, true); assert.equal(affiliate.candidates.length, 1); assert.equal(affiliate.sendingEnabled, false);
  const health = await (await request("/api/api-health")).json();
  assert.ok(health.endpoints.some((row) => row.endpoint.includes("ads/get_total_balance") && row.state === "available"));
  const integrationKey = "shpk" + "b2".repeat(32);
  const saved = await request("/api/integrations/credentials", { method: "POST", body: JSON.stringify({ kind: "ads", partnerId: 7654300, partnerKey: integrationKey }) });
  assert.equal(saved.status, 200); assert.ok(!(await saved.text()).includes(integrationKey));
  const integrationAuth = await (await request("/api/integrations/auth?kind=ads")).json();
  assert.equal(new URL(integrationAuth.url).searchParams.get("partner_id"), "7654300");
  assert.equal((await request("/auth/callback?integration=ads&code=ads-test&shop_id=42&state=" + csrf + ".affiliate")).status, 403);
  assert.equal((await request("/auth/callback?integration=ads&code=ads-test&shop_id=42&state=" + csrf + ".ads")).status, 302);
  const connectedIntegrations = await (await request("/api/integrations")).json();
  assert.equal(connectedIntegrations.integrations.find((p) => p.kind === "ads").shops.length, 1);
  assert.equal((await (await request("/api/status")).json()).shops.length, 4);
  const storedCredentials = await pool.query("SELECT data FROM marketplace_workspaces WHERE partner_id=7654321 AND name='integrations'");
  assert.ok(!JSON.stringify(storedCredentials.rows).includes(integrationKey));
  const applications = (await (await request("/api/applications")).json()).applications;
  assert.equal(applications.length, 4);
  assert.equal(applications.find((app) => app.kind === "seller").shops.length, 4);
  assert.equal(applications.find((app) => app.kind === "ads").shops.length, 1);
  assert.equal(applications.find((app) => app.kind === "brand").authorizationSupported, false);
  assert.ok(!JSON.stringify(applications).includes(integrationKey));
  assert.equal((await request("/api/integrations/auth?kind=brand")).status, 409);
  assert.equal((await request("/api/imports/upload", { method: "POST", body: "{}" })).status, 503);
});
