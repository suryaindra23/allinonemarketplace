import crypto from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { config } from "./config.js";
import { onlineShopStore } from "./online-shops.js";

const pending = new Map(), memory = new Map(), observations = new Map();
const budget = new AsyncLocalStorage();
export const withApiBudget = (milliseconds, fn) => budget.run(Date.now() + milliseconds, fn);
export function apiTimeout() {
  const remaining = (budget.getStore() ?? Infinity) - Date.now();
  if (remaining <= 0) throw Object.assign(new Error("Sinkronisasi dilanjutkan pada pemeriksaan berikutnya."), { code: "sync_deferred" });
  return Math.max(1, Math.min(15000, Math.floor(remaining)));
}
const ttlFor = (endpoint) => endpoint.startsWith('/api/v2/ads/') ? 300000 : /\/(discount|voucher|bundle_deal|add_on_deal|shop_flash_sale)\//.test(endpoint) ? 300000 : endpoint === '/api/v2/shop/get_shop_info' ? 3600000 : 0;
export const classifyApiError = (code) => /permission|restricted|forbidden|no_access/i.test(code) ? "denied" : /invalid.*token|token.*expired|invalid_shop_id|invalid_refresh/i.test(code) ? "authorization" : "error";
const safeCode = (error) => /^[a-zA-Z0-9_.-]{1,80}$/.test(error?.code ?? "") ? error.code : "request_failed";
async function observe(shop, endpoint, error) {
  const code = error ? safeCode(error) : "";
  const state = error ? classifyApiError(`${code} ${error.message || ""}`) : "available";
  const key = `${shop.shopId}:${endpoint}`;
  const prior = observations.get(key);
  if (prior?.state === state && prior.code === code && Date.now() - prior.at < 60000) return;
  observations.set(key, { shop_id: shop.shopId, endpoint, state, code, at: Date.now(), checked_at: new Date().toISOString() });
  const store = await onlineShopStore();
  if (store) await store.recordHealth(shop.shopId, endpoint, state, code).catch(() => {});
}
export async function apiHealth() {
  const store = await onlineShopStore();
  return store ? store.health() : [...observations.values()];
}
export async function runShopApi(shop, method, endpoint, params, fetchResponse) {
  const ttl = method === "GET" ? ttlFor(endpoint) : 0;
  const hash = crypto.createHash("sha256").update(JSON.stringify([endpoint, Object.entries(params).sort(([a], [b]) => a.localeCompare(b))])).digest("hex");
  const key = `${config.shopee.partnerId}:${shop.shopId}:${method}:${hash}`;
  if (pending.has(key)) return structuredClone(await pending.get(key));
  const work = (async () => {
    const store = ttl ? await onlineShopStore() : null;
    let hit = memory.get(key);
    if (!hit || hit.expiresAt <= Date.now()) hit = store ? await store.cached(shop.shopId, hash).catch(() => null) : null;
    if (ttl && hit?.expiresAt > Date.now()) {
      if (hit.error) throw Object.assign(new Error(hit.error.message), { code: hit.error.code });
      return structuredClone(hit.value);
    }
    try {
      const result = await fetchResponse();
      await observe(shop, endpoint);
      if (ttl) {
        const entry = { value: result, expiresAt: Date.now() + ttl };
        if (memory.size >= 500) memory.delete(memory.keys().next().value);
        memory.set(key, entry);
        if (store) await store.cache(shop.shopId, hash, entry, ttl).catch(() => {});
      }
      return result;
    } catch (error) {
      if (error.code !== "sync_deferred") await observe(shop, endpoint, error);
      if (ttl && classifyApiError(`${safeCode(error)} ${error.message || ""}`) === "denied") {
        const entry = { error: { message: `Shopee ${endpoint}: izin API belum tersedia (${safeCode(error)}).`, code: safeCode(error) }, expiresAt: Date.now() + ttl };
        memory.set(key, entry);
        if (store) await store.cache(shop.shopId, hash, entry, ttl).catch(() => {});
      }
      throw error;
    }
  })().finally(() => pending.delete(key));
  pending.set(key, work);
  return structuredClone(await work);
}
export async function invalidateShopApi(shop) {
  const prefix = `${config.shopee.partnerId}:${shop.shopId}:`;
  for (const key of memory.keys()) if (key.startsWith(prefix)) memory.delete(key);
  const store = await onlineShopStore();
  if (store) await store.invalidateApiCache(shop.shopId);
}

let active = 0;
const waiters = [];
export async function withApiSlot(fn) {
  if (active >= 6) await new Promise((resolve) => waiters.push(resolve));
  else active++;
  try { apiTimeout(); return await fn(); }
  finally { const next = waiters.shift(); if (next) next(); else active--; }
}
