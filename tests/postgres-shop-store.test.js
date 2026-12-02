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

test("PostgreSQL persists shops, isolates environments and serializes token refresh", { skip: !process.env.TEST_DATABASE_URL }, async (t) => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const partnerId = Math.floor(Date.now() / 1000);
  const options = { pool, partnerId, environment: "live", encryptionKey: "test-key".repeat(8) };
  const store = createPostgresShopStore(options);
  t.after(async () => {
    await pool.query("DELETE FROM marketplace_shopee_connections WHERE partner_id=$1", [partnerId]);
    await pool.query("DELETE FROM marketplace_shopee_sales_cache WHERE partner_id=$1", [partnerId]);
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
});

test("hosted callback connects a real shop through the PostgreSQL adapter", { skip: !process.env.TEST_DATABASE_URL }, async (t) => {
  const { passwordHash } = await import("../lib/auth.js");
  const fs = await import("node:fs");
  const temp = fs.mkdtempSync("/tmp/marketplace-online-test-");
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  Object.assign(process.env, { VERCEL: "1", NODE_ENV: "production", DATABASE_URL: process.env.TEST_DATABASE_URL,
    DASHBOARD_DATA_DIR: temp, DEMO: "false", MCPSHOPEE_DIR: "/tmp/marketplace-empty-mcp", SHOPEE_PARTNER_ID: "7654321", SHOPEE_PARTNER_KEY: "test-only-key",
    SHOPEE_REDIRECT_URL: "https://dashboard.example.test/auth/callback", DASHBOARD_ADMIN_EMAIL: "test@example.test",
    DASHBOARD_PASSWORD_HASH: await passwordHash("Test hosted passphrase"), DASHBOARD_SESSION_SECRET: "s".repeat(64) });
  const actualFetch = globalThis.fetch;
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
      if (endpoint.pathname === "/api/v2/shop/get_shop_info") return Response.json({ response: { shop_name: "Connected online" } });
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
    await pool.query("DELETE FROM marketplace_shopee_connections WHERE partner_id=7654321");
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
  assert.equal((await request("/auth/callback?auth_code=not-an-api-code&state=" + csrf)).status, 400);
  assert.equal((await request("/auth/callback?code=test&main_account_id=-1&state=" + csrf)).status, 400);
  assert.equal((await request("/auth/callback?code=test&main_account_id=77&state=wrong")).status, 403);
  assert.equal((await request("/api/imports/upload", { method: "POST", body: "{}" })).status, 503);
});
