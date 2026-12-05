import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createIntegrationService } from "../lib/integrations.js";
import { affiliateShopCatalog } from "../lib/app-categories.js";

function fixture() {
  let data = { profiles: {} };
  const stores = new Map(), calls = [];
  const key = "shpk" + "a1".repeat(32);
  const service = createIntegrationService({
    defaults: { affiliate: { partnerId: 101, partnerKey: "" }, ads: { partnerId: 102, partnerKey: "" }, brand: { partnerId: 103, partnerKey: "" } },
    secret: "s".repeat(64), namespace: "999:live", primaryPartnerId: 999, writable: true, redirectUrl: "https://dashboard.example.test/auth/callback",
    settings: { read: async () => structuredClone(data), update: async (fn) => fn(data) },
    connections: async (profile) => {
      if (!stores.has(profile.partnerId)) {
        let shops = [], tokens;
        const cache = new Map(), endpoints = [];
        stores.set(profile.partnerId, {
          list: async () => structuredClone(shops),
          connectMany: async (value, token) => { shops = value; tokens = token; },
          accessToken: async () => tokens.accessToken,
          invalidateApiCache: async () => cache.clear(),
          cached: async (_id, hash) => cache.get(hash),
          cache: async (_id, hash, value) => cache.set(hash, structuredClone(value)),
          health: async () => structuredClone(endpoints),
          recordHealth: async (shop_id, endpoint, state, code) => endpoints.push({ shop_id, endpoint, state, code }),
        });
      }
      return stores.get(profile.partnerId);
    },
    fetcher: async (url, options) => {
      const parsed = new URL(url); calls.push({ parsed, options });
      if (parsed.pathname === "/api/v2/auth/token/get") {
        const body = JSON.parse(options.body);
        return Response.json({ access_token: `token-${body.partner_id}`, refresh_token: "private-refresh", expire_in: 14400, shop_id_list: [42] });
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
      return Response.json({ response: { total_balance: 123 } });
    },
  });
  return { service, key, calls, stores, data: () => data };
}

test("integration credentials are encrypted, never returned and cannot replace the primary app", async () => {
  const f = fixture();
  await f.service.save({ kind: "affiliate", partnerId: 101, partnerKey: f.key });
  assert.ok(!JSON.stringify(f.data()).includes(f.key));
  assert.ok(f.data().profiles.affiliate.keyBlob.startsWith("v1."));
  const result = await f.service.list();
  assert.equal(result[0].configured, true); assert.equal(result[1].configured, false);
  assert.ok(!JSON.stringify(result).includes(f.key));
  assert.equal(result[0].shops.length, 0);
  await assert.rejects(() => f.service.save({ kind: "ads", partnerId: 999, partnerKey: f.key }), { status: 400 });
  await assert.rejects(() => f.service.save({ kind: "main", partnerId: 101, partnerKey: f.key }), { status: 400 });
  await assert.rejects(() => f.service.save({ kind: "ads", partnerId: 102, partnerKey: "invalid" }), { status: 400 });
  await assert.rejects(() => f.service.save({ kind: "ads", partnerId: 101, partnerKey: f.key }), { status: 400 });
  f.data().profiles.ads = { partnerId: 102, keyBlob: f.data().profiles.affiliate.keyBlob };
  await assert.rejects(() => f.service.list(), { status: 503 });
});

test("Brand Portal never falls through to seller authorization or token exchange", async () => {
  const f = fixture();
  await f.service.save({ kind: "brand", partnerId: 103, partnerKey: f.key });
  const brand = (await f.service.list()).find((app) => app.kind === "brand");
  assert.equal(brand.category, "Brand Portal Service"); assert.equal(brand.configured, true);
  assert.equal(brand.authorizationSupported, false); assert.equal(brand.shops.length, 0);
  await assert.rejects(() => f.service.authUrl("brand", "csrf"), { status: 409 });
  await assert.rejects(() => f.service.exchange("brand", { code: "code", shopId: 42, state: "csrf.brand" }, "csrf"), { status: 409 });
  assert.equal(f.calls.length, 0);
});

test("AMS shop catalog includes authorized child shops and preserves manual planning stores", () => {
  const shops = affiliateShopCatalog([{ id: "shopee-42", shopId: 42, name: "Primary", source: "api" }, { id: "import-1", name: "Import", source: "import" }, { id: "demo", source: "demo" }], [{ shopId: 42, name: "Authorized" }, { shopId: 46, name: "Child" }]);
  assert.equal(shops.length, 3);
  assert.equal(shops.find((shop) => shop.shopId === 42).name, "Primary");
  assert.equal(shops.find((shop) => shop.shopId === 42).amsAuthorized, true);
  assert.equal(shops.find((shop) => shop.id === "shopee-46").amsAuthorized, true);
  assert.equal(shops.find((shop) => shop.id === "import-1").amsAuthorized, false);
});

test("each authorization binds partner, callback integration and session state", async () => {
  const f = fixture();
  for (const [kind, partnerId] of [["affiliate", 101], ["ads", 102]]) {
    await f.service.save({ kind, partnerId, partnerKey: f.key });
    const url = new URL(await f.service.authUrl(kind, "session-csrf"));
    assert.equal(url.searchParams.get("partner_id"), String(partnerId));
    assert.equal(url.searchParams.get("state"), `session-csrf.${kind}`);
    const redirect = new URL(url.searchParams.get("redirect_uri"));
    assert.equal(redirect.pathname, "/auth/callback"); assert.equal(redirect.searchParams.get("integration"), kind);
    assert.ok(!url.href.includes(f.key));
  }
  await assert.rejects(() => f.service.exchange("ads", { code: "valid", state: "session-csrf.affiliate" }, "session-csrf"), { status: 403 });
  assert.equal(f.calls.length, 0);
  await f.service.exchange("affiliate", { code: "affiliate-code", mainAccountId: 77, state: "session-csrf.affiliate" }, "session-csrf", [{ shopId: 42, name: "Known shop" }]);
  let list = await f.service.list();
  assert.equal(list[0].shops[0].name, "Known shop"); assert.equal(list[1].shops.length, 0);
  const body = JSON.parse(f.calls[0].options.body);
  assert.equal(body.partner_id, 101); assert.equal(body.main_account_id, 77);
  assert.equal(await f.service.adsClient({ shopId: 42 }), null);
});

test("Ads Monitoring signs reads with its own token and isolates cached data", async () => {
  const f = fixture();
  await f.service.save({ kind: "ads", partnerId: 102, partnerKey: f.key });
  await f.service.exchange("ads", { code: "ads-code", state: "csrf.ads" }, "csrf");
  const shop = { shopId: 42 };
  const client = await f.service.adsClient(shop);
  const endpoint = "/api/v2/ads/get_total_balance";
  const result = await Promise.all([client(shop, "GET", endpoint), client(shop, "GET", endpoint)]);
  assert.equal(result[0].total_balance, 123); assert.equal(f.calls.length, 2);
  const url = f.calls[1].parsed;
  assert.equal(url.searchParams.get("partner_id"), "102");
  assert.equal(url.searchParams.get("access_token"), "token-102");
  assert.equal(url.searchParams.get("sign"), crypto.createHmac("sha256", f.key).update(`102${endpoint}${url.searchParams.get("timestamp")}token-10242`).digest("hex"));
  await client(shop, "GET", endpoint); assert.equal(f.calls.length, 2);
  const list = await f.service.list(); assert.equal(list[1].endpoints[0].state, "available");
  await assert.rejects(() => client(shop, "POST", "/api/v2/ads/edit_manual_product_ads"), { status: 403 });
  await assert.rejects(() => client(shop, "GET", "/api/v2/order/get_order_list"), { status: 403 });
  assert.equal(await f.service.adsClient({ shopId: 43 }), null);
  assert.ok(!JSON.stringify(list).includes("token-102"));
});
