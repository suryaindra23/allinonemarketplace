export function buildAuthorizationUrl({ partnerId, apiHost, redirect }) {
  const callback = new URL(redirect);
  const state = callback.searchParams.get("state");
  callback.searchParams.delete("state");
  const host = new URL(apiHost).hostname;
  const authorization = new URL(host.includes("sandbox") ? "https://open.sandbox.test-stable.shopee.com/auth"
    : host.includes("test-stable") ? "https://open.test-stable.shopee.com/auth"
      : "https://open.shopee.com/auth");
  authorization.search = new URLSearchParams({
    partner_id: String(partnerId),
    auth_type: "seller",
    redirect_uri: callback.href,
    response_type: "code",
    ...(state ? { state } : {}),
  });
  return authorization.href;
}
