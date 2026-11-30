import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config, readJson, writeJson } from "./config.js";
import { onlineShopStore, onlineShopList, rememberOnlineShop } from "./online-shops.js";
import { createTokenCipher } from "./postgres-shop-store.js";
import { buildAuthorizationUrl } from "./shopee-authorization.js";
import { addDays, today } from "./time.js";

const fail = (status, message) => Object.assign(new Error(message), { status });
const environment = config.shopee.host.includes("test") ? "test" : "live";
const file = path.join(config.dataDir, "brandportal", `${config.shopee.partnerId}-${environment}.json`);
const refreshing = new Map();
const cipher = () => createTokenCipher(config.database.encryptionKey, `${config.shopee.partnerId}:${environment}:principal`);
const local = () => readJson(file, { principals: [], tokens: {} });
function saveLocal(data) { writeJson(file, data); fs.chmodSync(file, 0o600); }

export function listPrincipals() {
  return config.onlineShopsEnabled ? onlineShopList().filter((entry) => entry.principalId) : local().principals;
}

export function principalAuthorizationUrl(state) {
  if (!config.shopee.partnerId || !config.shopee.partnerKey || config.shopee.redirectUrl.includes("example.com") || config.database.encryptionKey.length < 32 || config.serverless && !config.onlineShopsEnabled) throw fail(503, "Lengkapi kredensial Brand Portal, callback, dan penyimpanan token terlebih dahulu.");
  const redirect = new URL(config.shopee.redirectUrl);
  redirect.searchParams.set("state", state);
  return buildAuthorizationUrl({ partnerId: config.shopee.partnerId, apiHost: config.shopee.host,
    redirect: redirect.href, authType: "principal" });
}

export function tokenSet(json) {
  const expires = Number(json.expire_in);
  if (!json.access_token || typeof json.access_token !== "string" || !json.refresh_token || typeof json.refresh_token !== "string" || !Number.isFinite(expires) || expires <= 0) throw fail(502, "Shopee tidak mengembalikan token Brand Portal yang valid. Ulangi otorisasi.");
  return { accessToken: json.access_token, refreshToken: json.refresh_token, expiresAt: Date.now() + expires * 1000 };
}

export function createPrincipalClient({ partnerId, partnerKey, host, fetcher = fetch, now = () => Math.floor(Date.now() / 1000) }) {
  return async function request(endpoint, body, auth) {
    const timestamp = now();
    const base = `${partnerId}${endpoint}${timestamp}${auth ? auth.accessToken + auth.principalId : ""}`;
    const query = new URLSearchParams({ partner_id: String(partnerId), timestamp: String(timestamp), sign: crypto.createHmac("sha256", partnerKey).update(base).digest("hex") });
    if (auth) { query.set("access_token", auth.accessToken); query.set("principal_id", String(auth.principalId)); }
    let response;
    try { response = await fetcher(`${host}${endpoint}?${query}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) }); }
    catch { throw fail(502, "Shopee Brand Portal tidak dapat dihubungi. Coba muat ulang data."); }
    let json;
    try { json = await response.json(); } catch { throw fail(502, `Shopee mengembalikan respons yang tidak valid (HTTP ${response.status}).`); }
    if (!response.ok || json.error) throw fail(502, `Shopee Brand Portal: ${String(json.error || response.status)} ${String(json.message || json.msg || "Permintaan ditolak")}`);
    return json;
  };
}
const request = createPrincipalClient(config.shopee);

export async function connectPrincipal(code) {
  if (config.serverless && !config.onlineShopsEnabled) throw fail(503, "Koneksi database Brand Portal belum diaktifkan.");
  if (typeof code !== "string" || !code.trim() || code.length > 2048) throw fail(400, "Kode otorisasi Brand Portal tidak valid.");
  if (config.database.encryptionKey.length < 32) throw fail(503, "Atur SHOPEE_TOKEN_ENCRYPTION_KEY minimal 32 karakter sebelum menghubungkan brand.");
  const json = await request("/api/v2/auth/token/get", { code: code.trim(), partner_id: config.shopee.partnerId });
  const ids = json.principal_id_list;
  if (!Array.isArray(ids) || !ids.length || ids.some((id) => !Number.isSafeInteger(Number(id)) || Number(id) <= 0)) throw fail(502, "Otorisasi tidak mengembalikan principal_id. Gunakan akun administrator Brand Portal.");
  const tokens = tokenSet(json);
  const store = await onlineShopStore();
  const principals = [...new Set(ids.map(Number))].map((principalId) => ({ id: `principal-${principalId}`, principalId, shopId: principalId, platform: "shopee-brand", name: `Principal ${principalId}` }));
  if (store) {
    await store.connectMany(principals, tokens);
    principals.forEach(rememberOnlineShop);
  } else {
    const data = local();
    for (const principal of principals) {
      data.principals = [...data.principals.filter((entry) => entry.id !== principal.id), principal];
      data.tokens[principal.principalId] = cipher().encrypt(principal.principalId, tokens);
    }
    saveLocal(data);
  }
  return principals;
}

async function accessToken(principalId) {
  const refresh = async (refreshToken) => tokenSet(await request("/api/v2/auth/access_token/get", { partner_id: config.shopee.partnerId, principal_id: principalId, refresh_token: refreshToken }));
  const store = await onlineShopStore();
  if (store) return store.accessToken(principalId, refresh);
  if (!refreshing.has(principalId)) {
    const job = (async () => {
      const data = local();
      if (!data.tokens[principalId]) throw fail(409, "Hubungkan akun Brand Portal terlebih dahulu.");
      let tokens = cipher().decrypt(principalId, data.tokens[principalId]);
      if (Date.now() >= tokens.expiresAt - 300000) {
        tokens = await refresh(tokens.refreshToken);
        const latest = local(); latest.tokens[principalId] = cipher().encrypt(principalId, tokens); saveLocal(latest);
      }
      return tokens.accessToken;
    })().finally(() => refreshing.delete(principalId));
    refreshing.set(principalId, job);
  }
  return refreshing.get(principalId);
}

export function salesPeriod(query) {
  const days = Number(query.get("days") || 7);
  if (![7, 30, 90].includes(days)) throw fail(400, "Pilih periode 7, 30, atau 90 hari.");
  const region = query.get("region") || "ID";
  if (!["ID", "SG", "MY", "TH", "TW", "PH", "VN", "BR"].includes(region)) throw fail(400, "Wilayah tidak valid.");
  const currency = query.get("currency") || "LOCAL";
  if (!["LOCAL", "USD"].includes(currency)) throw fail(400, "Mata uang tidak valid.");
  const to = addDays(today(), -1), from = addDays(to, 1 - days);
  return { days, region, currency, from, to, previousFrom: addDays(from, -days), previousTo: addDays(from, -1) };
}

export async function brandSales(query) {
  const principals = listPrincipals();
  const period = salesPeriod(query);
  const selected = query.get("principalId");
  const principal = selected ? principals.find((entry) => String(entry.principalId) === selected) : principals[0];
  if (!principal) {
    if (selected) throw fail(404, "Principal tidak ditemukan dalam akun ini.");
    return { connected: false, period, current: null, previous: null };
  }
  const token = await accessToken(principal.principalId);
  const body = { timezone: "GMT+7", granularity: "customize", region_list: [{ region: period.region, currency: period.currency }] };
  const auth = { accessToken: token, principalId: principal.principalId };
  const endpoint = "/api/v2/principal/get_principal_sales_performance_detail";
  const [current, previous] = await Promise.all([
    request(endpoint, { ...body, start_date: period.from, end_date: period.to }, auth),
    request(endpoint, { ...body, start_date: period.previousFrom, end_date: period.previousTo }, auth),
  ]);
  return { connected: true, principal, period, current: current.response, previous: previous.response, fetchedAt: new Date().toISOString() };
}
