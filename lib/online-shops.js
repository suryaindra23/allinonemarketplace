import fs from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import { config } from "./config.js";
import { createPostgresShopStore } from "./postgres-shop-store.js";

const context = new AsyncLocalStorage();
let poolPromise;
const stores = new Map();

export async function onlineShopStore() {
  return partnerShopStore(config.shopee.partnerId, config.shopee.host.includes("test") ? "test" : "live");
}

export async function onlineDatabasePool() {
  if (!config.onlineShopsEnabled) return null;
  if (!poolPromise) poolPromise = (async () => {
    const { Pool } = await import("pg");
    const url = new URL(config.database.url);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) url.searchParams.set("sslmode", "verify-full");
    let ssl;
    if (url.hostname.endsWith(".supabase.com") || url.hostname.endsWith(".supabase.co")) {
      for (const option of ["sslmode", "sslrootcert", "sslcert", "sslkey"]) url.searchParams.delete(option);
      ssl = { ca: fs.readFileSync(new URL("./certs/supabase-prod-ca-2021.crt", import.meta.url), "utf8"), rejectUnauthorized: true };
    }
    const pool = new Pool({ connectionString: url.href, ...(ssl ? { ssl } : {}), max: 3, connectionTimeoutMillis: 8000, idleTimeoutMillis: 10000, allowExitOnIdle: true });
    pool.on("error", () => console.error("Koneksi database toko terputus."));
    return pool;
  })();
  return poolPromise;
}

export async function partnerShopStore(partnerId, environment = "live") {
  if (!config.onlineShopsEnabled) return null;
  const pool = await onlineDatabasePool();
  const key = `${partnerId}:${environment}`;
  if (!stores.has(key)) stores.set(key, Promise.resolve(createPostgresShopStore({ pool, partnerId, environment, encryptionKey: config.database.encryptionKey })));
  return stores.get(key);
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
