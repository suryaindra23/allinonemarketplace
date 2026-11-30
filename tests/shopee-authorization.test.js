import test from "node:test";
import assert from "node:assert/strict";
import { buildAuthorizationUrl } from "../lib/shopee-authorization.js";

test("Live authorization explicitly selects seller and preserves the callback state", () => {
  const state = "a".repeat(48);
  const url = new URL(buildAuthorizationUrl({ partnerId: 123, apiHost: "https://partner.shopeemobile.com", redirect: `https://dashboard.example.test/auth/callback?context=shop&state=${state}` }));
  assert.equal(url.origin + url.pathname, "https://open.shopee.com/auth");
  assert.equal(url.searchParams.get("auth_type"), "seller");
  assert.equal(url.searchParams.get("partner_id"), "123");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("state"), state);
  const redirect = new URL(url.searchParams.get("redirect_uri"));
  assert.equal(redirect.searchParams.get("context"), "shop");
  assert.equal(redirect.searchParams.has("state"), false);
  assert.equal(url.searchParams.has("sign"), false);
  assert.equal(url.searchParams.has("partner_key"), false);
});

test("sandbox and legacy Test hosts generate authorization links for their matching environments", () => {
  for (const [apiHost, expected] of [
    ["https://openplatform.sandbox.test-stable.shopee.sg", "open.sandbox.test-stable.shopee.com"],
    ["https://partner.test-stable.shopeemobile.com", "open.test-stable.shopee.com"],
  ]) {
    const url = new URL(buildAuthorizationUrl({ partnerId: 123, apiHost, redirect: "https://dashboard.example.test/auth/callback" }));
    assert.equal(url.host, expected);
    assert.equal(url.searchParams.get("auth_type"), "seller");
    assert.equal(url.searchParams.has("state"), false);
  }
});
