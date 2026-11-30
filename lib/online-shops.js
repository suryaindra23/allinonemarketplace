import { AsyncLocalStorage } from "node:async_hooks";
import { config } from "./config.js";
import { createPostgresShopStore } from "./postgres-shop-store.js";

const context = new AsyncLocalStorage();
let storage;

export async function onlineShopStore() {
  if (!config.onlineShopsEnabled) return null;
  if (!storage) storage = (async () => {
    const { Pool } = await import("pg");
    const url = new URL(config.database.url);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) url.searchParams.set("sslmode", "verify-full");
    const pool = new Pool({ connectionString: url.href, max: 3, connectionTimeoutMillis: 8000, idleTimeoutMillis: 10000, allowExitOnIdle: true });
    pool.on("error", () => console.error("Koneksi database toko terputus."));
    return createPostgresShopStore({ pool, partnerId: config.shopee.partnerId, environment: config.shopee.host.includes("test") ? "test" : "live", encryptionKey: config.database.encryptionKey });
  })();
  return storage;
}

export async function withOnlineShops(fn) {
  const store = await onlineShopStore();
  if (!store) return fn();
  return context.run({ shops: await store.list() }, fn);
}

export function onlineShopList() {
  const current = context.getStore();
  if (!current) throw new Error("Daftar toko online memerlukan konteks permintaan.");
  return current.shops;
}

export function rememberOnlineShop(shop) {
  const current = context.getStore();
  if (current) current.shops = [...current.shops.filter((entry) => entry.id !== shop.id), shop];
  return shop;
}
