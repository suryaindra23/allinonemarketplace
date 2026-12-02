import { REGION_CURRENCY } from "./currencies.js";
import { runShopApi, invalidateShopApi, withApiSlot, apiTimeout } from "./api-runtime.js";
import crypto from "node:crypto";
import path from "node:path";
import { config, readJson, writeJson } from "./config.js";
import { buildAuthorizationUrl } from "./shopee-authorization.js";
import { onlineShopStore, onlineShopList, rememberOnlineShop } from "./online-shops.js";

// Klien Shopee Open Platform v2 (https://open.shopee.com/documents).
// Toko & token dibaca dari folder data milik server MCP (shops.json, tokens.json).

const cfg = config.shopee;
const SHOPS_FILE = path.join(config.sharedDataDir, "shops.json");
const TOKENS_FILE = path.join(config.sharedDataDir, "tokens.json");

const now = () => Math.floor(Date.now() / 1000);
const sign = (base) => crypto.createHmac("sha256", cfg.partnerKey).update(base).digest("hex");

/** Semua toko Shopee yang terhubung (format sama dengan mcpshopee). */
export function listShopeeShops() {
  if (config.onlineShopsEnabled) return onlineShopList();
  const saved = readJson(SHOPS_FILE, []).filter((s) => s.platform === "shopee");
  if (cfg.shopId && !saved.some((s) => s.id === "shopee")) {
    saved.push({ id: "shopee", platform: "shopee", name: "Shopee (env)", shopId: cfg.shopId });
  }
  return saved;
}

async function saveShop(shop) {
  const store = await onlineShopStore();
  if (store) return rememberOnlineShop(await store.saveShop(shop));
  const saved = readJson(SHOPS_FILE, []).filter((s) => s.id !== shop.id);
  saved.push(shop);
  writeJson(SHOPS_FILE, saved);
  return shop;
}

export async function renameShop(id, name) {
  if (config.onlineShopsEnabled) {
    const hit = onlineShopList().find((shop) => shop.id === id);
    if (!hit) throw new Error("Toko tidak ditemukan.");
    return saveShop({ ...hit, name });
  }
  const saved = readJson(SHOPS_FILE, []);
  const hit = saved.find((s) => s.id === id);
  if (!hit) throw new Error(`Toko ${id} tidak ditemukan`);
  hit.name = name;
  writeJson(SHOPS_FILE, saved);
  return hit;
}

const loadToken = (key) => readJson(TOKENS_FILE, {})[key] ?? null;
function saveToken(key, token) {
  const all = readJson(TOKENS_FILE, {});
  all[key] = token;
  writeJson(TOKENS_FILE, all);
}

export function authUrl(redirect = cfg.redirectUrl) {
  return buildAuthorizationUrl({ partnerId: cfg.partnerId, apiHost: cfg.host, redirect });
}

async function readResponse(res, p) {
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Shopee ${p}: HTTP ${res.status} ${text.slice(0, 200)}`);
  }
  if (json.error) throw new ShopeeError(p, json.error, json.message);
  return json;
}

export class ShopeeError extends Error {
  constructor(p, code, message) {
    super(`Shopee ${p}: ${code} ${message ?? ""}`.trim());
    this.code = code;
  }
}

async function publicPost(p, body) {
  const ts = now();
  const q = new URLSearchParams({
    partner_id: String(cfg.partnerId),
    timestamp: String(ts),
    sign: sign(`${cfg.partnerId}${p}${ts}`),
  });
  const res = await fetch(`${cfg.host}${p}?${q}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, partner_id: cfg.partnerId }),
    signal: AbortSignal.timeout(15000),
  });
  return readResponse(res, p);
}

function toTokenSet(json) {
  if (typeof json.access_token !== "string" || !json.access_token || typeof json.refresh_token !== "string" || !json.refresh_token || !Number.isFinite(Number(json.expire_in ?? 14400)) || Number(json.expire_in ?? 14400) <= 0) throw new Error("Shopee belum mengembalikan token toko yang valid. Ulangi otorisasi.");
  return { accessToken: json.access_token, refreshToken: json.refresh_token, expiresAt: Date.now() + Number(json.expire_in ?? 14400) * 1000 };
}

/** Tukar satu kode otorisasi, termasuk akun utama dengan beberapa toko. */
export async function exchangeAuthorization({ code, shopId, mainAccountId, name }) {
  const json = await publicPost("/api/v2/auth/token/get", { code, ...(mainAccountId ? { main_account_id: mainAccountId } : shopId ? { shop_id: shopId } : {}) });
  const returnedIds = json.shop_id_list ?? (shopId && !mainAccountId ? [shopId] : []);
  if (!Array.isArray(returnedIds) || !returnedIds.length || returnedIds.some((id) => !Number.isSafeInteger(Number(id)) || Number(id) <= 0)) throw Object.assign(new Error("Shopee belum mengembalikan daftar toko yang diotorisasi. Pilih toko dan selesaikan Confirm Authorization."), { status: 400 });
  const tokens = toTokenSet(json);
  const known = listShopeeShops();
  const shops = [...new Set(returnedIds.map(Number))].map((shopId) => {
    const existing = known.find((shop) => shop.shopId === shopId);
    return { ...existing, id: !config.onlineShopsEnabled && shopId === cfg.shopId ? "shopee" : `shopee-${shopId}`, platform: "shopee", shopId, name: existing?.name || (returnedIds.length === 1 && name) || `Shopee ${shopId}` };
  });
  const store = await onlineShopStore();
  if (store) { await store.connectMany(shops, tokens); shops.forEach(rememberOnlineShop); }
  else {
    const savedTokens = readJson(TOKENS_FILE, {});
    for (const shop of shops) savedTokens[shop.id] = tokens;
    writeJson(TOKENS_FILE, savedTokens);
    const ids = new Set(shops.map((shop) => shop.id));
    writeJson(SHOPS_FILE, [...readJson(SHOPS_FILE, []).filter((shop) => !ids.has(shop.id)), ...shops]);
  }
  // Token semua toko disimpan dahulu; pengambilan nama dibatasi agar callback serverless selesai.
  await Promise.all(shops.map(invalidateShopApi));
  const pending = shops.filter((shop) => !known.some((old) => old.shopId === shop.shopId) && !(shops.length === 1 && name));
  const deadline = Date.now() + 10000;
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, async () => {
    while (pending.length && Date.now() < deadline) {
      const shop = pending.shift();
      try {
        const info = await call(shop, "GET", "/api/v2/shop/get_shop_info", {}, Infinity);
        if (info.shop_name) { shop.name = info.shop_name;
          if (REGION_CURRENCY[info.region]) { shop.region = info.region; shop.currency = REGION_CURRENCY[info.region]; }
          await saveShop(shop); }
      } catch {}
    }
  }));
  return shops;
}

export async function exchangeCode(code, shopId, name) {
  return (await exchangeAuthorization({ code, shopId, name }))[0];
}

export async function refreshShopMetadata(force = false) {
  const shops = listShopeeShops();
  const pending = shops.filter((shop) => force || !shop.region || !shop.currency);
  const errors = [];
  const deadline = Date.now() + 20000;
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, async () => {
    while (pending.length && Date.now() < deadline) {
      const shop = pending.shift();
      try {
        const info = await call(shop, "GET", "/api/v2/shop/get_shop_info", {}, Infinity);
        if (!REGION_CURRENCY[info.region]) throw new Error("Wilayah toko belum dikembalikan oleh Shopee.");
        await saveShop({ ...shop, region: info.region, currency: REGION_CURRENCY[info.region], ...(/^Shopee \d+$/.test(shop.name) && info.shop_name ? { name: info.shop_name } : {}) });
      } catch (error) { errors.push({ shopId: shop.id, message: error.message }); }
    }
  }));
  errors.push(...pending.map((shop) => ({ shopId: shop.id, message: "Info toko belum diperiksa. Klik Perbarui info toko untuk melanjutkan." })));
  return { errors };
}

// Satu refresh per toko pada satu waktu (refresh token Shopee hanya bisa dipakai sekali).
const refreshing = new Map();

async function accessToken(shop) {
  const store = await onlineShopStore();
  if (store) return store.accessToken(shop.shopId, async (refreshToken) => toTokenSet(await publicPost("/api/v2/auth/access_token/get", { refresh_token: refreshToken, shop_id: shop.shopId })));
  const t = loadToken(shop.id);
  if (!t) throw new Error(`Token untuk toko ${shop.name} belum ada. Hubungkan ulang tokonya.`);
  if (Date.now() < t.expiresAt - 5 * 60_000) return t.accessToken;
  if (!refreshing.has(shop.id)) {
    const job = publicPost("/api/v2/auth/access_token/get", {
      refresh_token: t.refreshToken,
      shop_id: shop.shopId,
    })
      .then((json) => {
        const fresh = toTokenSet(json);
        saveToken(shop.id, fresh);
        return fresh.accessToken;
      })
      .finally(() => refreshing.delete(shop.id));
    refreshing.set(shop.id, job);
  }
  return refreshing.get(shop.id);
}

/** Panggil endpoint shop-level yang ditandatangani. Coba ulang saat kena rate limit. */
export async function call(shop, method, p, params = {}, attempt = 0) {
  return runShopApi(shop, method, p, params, () => fetchShopApi(shop, method, p, params, attempt));
}

async function fetchShopApi(shop, method, p, params, attempt) {
  apiTimeout();
  const token = await accessToken(shop);
  const ts = now();
  const q = new URLSearchParams({
    partner_id: String(cfg.partnerId),
    timestamp: String(ts),
    access_token: token,
    shop_id: String(shop.shopId),
    sign: sign(`${cfg.partnerId}${p}${ts}${token}${shop.shopId}`),
  });
  let body;
  if (method === "GET") {
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null) continue;
      q.set(k, Array.isArray(v) ? v.join(",") : String(v));
    }
  } else {
    body = JSON.stringify(params);
  }
  try {
    const json = await withApiSlot(async () => {
      const res = await fetch(`${cfg.host}${p}?${q}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(apiTimeout()),
    });
      return readResponse(res, p);
    });
    return json.response ?? json;
  } catch (e) {
    apiTimeout();
    const retryable = /rate|too_many|limit|system_busy|timeout/i.test(String(e.code ?? e.message));
    if (retryable && attempt < (config.serverless ? 1 : 4)) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      return fetchShopApi(shop, method, p, params, attempt + 1);
    }
    throw e;
  }
}
