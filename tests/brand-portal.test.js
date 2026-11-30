import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createPrincipalClient, salesPeriod, tokenSet } from "../lib/brand-portal.js";
import { buildAuthorizationUrl } from "../lib/shopee-authorization.js";

test("Brand Portal authorization uses principal and does not require shop_id", () => {
  const url = new URL(buildAuthorizationUrl({ partnerId: 2056721, apiHost: "https://partner.shopeemobile.com", redirect: "https://dashboard.example.test/auth/callback?state=csrf", authType: "principal" }));
  assert.equal(url.searchParams.get("auth_type"), "principal");
  assert.equal(url.searchParams.get("state"), "csrf");
  assert.equal(url.searchParams.has("shop_id"), false);
});

test("principal API signatures bind the principal ID and tokens; exchange sends code without shop_id", async () => {
  const calls = [];
  const request = createPrincipalClient({ partnerId: 123, partnerKey: "test-only-key", host: "https://example.test", now: () => 1000,
    fetcher: async (url, options) => { calls.push({ url: new URL(url), body: JSON.parse(options.body) }); return Response.json({ response: {} }); } });
  const endpoint = "/api/v2/principal/get_principal_sales_performance_detail";
  await request(endpoint, { timezone: "GMT+7" }, { principalId: 42, accessToken: "token" });
  assert.equal(calls[0].url.searchParams.get("principal_id"), "42");
  assert.equal(calls[0].url.searchParams.get("sign"), crypto.createHmac("sha256", "test-only-key").update(`123${endpoint}1000token42`).digest("hex"));
  assert.equal(calls[0].url.searchParams.has("shop_id"), false);
  await request("/api/v2/auth/token/get", { code: "single-use-code", partner_id: 123 });
  assert.deepEqual(calls[1].body, { code: "single-use-code", partner_id: 123 });
  assert.equal(calls[1].url.searchParams.has("principal_id"), false);
});

test("brand periods end yesterday, match comparison duration and reject invalid filters", () => {
  const p = salesPeriod(new URLSearchParams({ days: "7", region: "ID", currency: "LOCAL" }));
  assert.equal((Date.parse(p.to) - Date.parse(p.from)) / 86400000, 6);
  assert.equal((Date.parse(p.previousTo) - Date.parse(p.previousFrom)) / 86400000, 6);
  assert.equal((Date.parse(p.from) - Date.parse(p.previousTo)) / 86400000, 1);
  assert.throws(() => salesPeriod(new URLSearchParams({ days: "365" })));
  assert.throws(() => salesPeriod(new URLSearchParams({ region: "invalid" })));
  assert.throws(() => tokenSet({ access_token: "token", refresh_token: "refresh", expire_in: 0 }));
});

test("Shopee failures do not expose signed URLs or access tokens", async () => {
  const request = createPrincipalClient({ partnerId: 1, partnerKey: "private-key", host: "https://example.test", fetcher: async () => { throw new Error("private signed URL"); } });
  await assert.rejects(() => request("/api/v2/principal/test", {}, { principalId: 1, accessToken: "private-token" }), (error) => !error.message.includes("private") && error.status === 502);
});
