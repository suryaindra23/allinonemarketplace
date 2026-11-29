import crypto from "node:crypto";
import path from "node:path";
import { config, readJson, writeJson } from "./config.js";

// Klien Shopee Open Platform v2 (https://open.shopee.com/documents).
// Toko & token dibaca dari folder data milik server MCP (shops.json, tokens.json).

const cfg = config.shopee;
const SHOPS_FILE = path.join(config.sharedDataDir, "shops.json");
const TOKENS_FILE = path.join(config.sharedDataDir, "tokens.json");

const now = () => Math.floor(Date.now() / 1000);
const sign = (base) => crypto.createHmac("sha256", cfg.partnerKey).update(base).digest("hex");

/** Semua toko Shopee yang terhubung (format sama dengan mcpshopee). */
export function listShopeeShops() {
  const saved = readJson(SHOPS_FILE, []).filter((s) => s.platform === "shopee");
  if (cfg.shopId && !saved.some((s) => s.id === "shopee")) {
    saved.push({ id: "shopee", platform: "shopee", name: "Shopee (env)", shopId: cfg.shopId });
  }
  return saved;
}

function saveShop(shop) {
  const saved = readJson(SHOPS_FILE, []).filter((s) => s.id !== shop.id);
  saved.push(shop);
  writeJson(SHOPS_FILE, saved);
  return shop;
}

export function renameShop(id, name) {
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
  const p = "/api/v2/shop/auth_partner";
  const ts = now();
  const q = new URLSearchParams({
    partner_id: String(cfg.partnerId),
    timestamp: String(ts),
    sign: sign(`${cfg.partnerId}${p}${ts}`),
    redirect,
  });
  return `${cfg.host}${p}?${q}`;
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
  });
  return readResponse(res, p);
}

const toTokenSet = (json) => ({
  accessToken: json.access_token,
  refreshToken: json.refresh_token,
  expiresAt: Date.now() + (json.expire_in ?? 14400) * 1000,
});

/** Tukar `code` dari URL redirect menjadi token, lalu daftarkan tokonya. */
export async function exchangeCode(code, shopId, name) {
  const json = await publicPost("/api/v2/auth/token/get", { code, shop_id: shopId });
  const id = shopId === cfg.shopId ? "shopee" : `shopee-${shopId}`;
  saveToken(id, toTokenSet(json));
  const shop = saveShop({ id, platform: "shopee", name: name || `Shopee ${shopId}`, shopId });
  // Ambil nama toko asli jika nama tidak diisi.
  if (!name) {
    try {
      const info = await call(shop, "GET", "/api/v2/shop/get_shop_info");
      if (info.shop_name) return saveShop({ ...shop, name: info.shop_name });
    } catch {}
  }
  return shop;
}

// Satu refresh per toko pada satu waktu (refresh token Shopee hanya bisa dipakai sekali).
const refreshing = new Map();

async function accessToken(shop) {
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
    const res = await fetch(`${cfg.host}${p}?${q}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body,
    });
    const json = await readResponse(res, p);
    return json.response ?? json;
  } catch (e) {
    const retryable = /rate|too_many|limit|system_busy|timeout/i.test(String(e.code ?? e.message));
    if (retryable && attempt < 4) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      return call(shop, method, p, params, attempt + 1);
    }
    throw e;
  }
}
