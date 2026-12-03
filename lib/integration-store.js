import fs from "node:fs";
import path from "node:path";
import { config, readJson, writeJson } from "./config.js";
import { onlineShopStore, partnerShopStore } from "./online-shops.js";
import { createTokenCipher } from "./postgres-shop-store.js";
import { createIntegrationService } from "./integrations.js";

const file = path.join(config.dataDir, "integrations", "credentials.json");
const localStores = new Map();
function writePrivate(target, value) { writeJson(target, value); fs.chmodSync(target, 0o600); }
function localStore(profile) {
  const key = `${profile.kind}:${profile.partnerId}`;
  if (localStores.has(key)) return localStores.get(key);
  const target = path.join(config.dataDir, "integrations", profile.kind, `${profile.partnerId}.json`);
  const cipher = createTokenCipher(config.database.encryptionKey, `${profile.partnerId}:live`);
  const read = () => readJson(target, { shops: [], tokens: {}, endpoints: {} });
  const refreshing = new Map();
  const store = {
    async list() { return read().shops; },
    async connectMany(shops, tokens) {
      const data = read();
      for (const shop of shops) data.tokens[shop.shopId] = cipher.encrypt(shop.shopId, tokens);
      data.shops = [...data.shops.filter((old) => !shops.some((shop) => old.shopId === shop.shopId)), ...shops];
      writePrivate(target, data);
    },
    async accessToken(shopId, refresh) {
      const blob = read().tokens[shopId];
      if (!blob) throw Object.assign(new Error("Hubungkan toko ke integrasi ini terlebih dahulu."), { status: 409 });
      const token = cipher.decrypt(shopId, blob);
      if (Date.now() < token.expiresAt - 300000) return token.accessToken;
      if (!refreshing.has(shopId)) refreshing.set(shopId, refresh(token.refreshToken).then((fresh) => {
        const data = read(); data.tokens[shopId] = cipher.encrypt(shopId, fresh); writePrivate(target, data); return fresh.accessToken;
      }).finally(() => refreshing.delete(shopId)));
      return refreshing.get(shopId);
    },
    async health() { return Object.values(read().endpoints || {}); },
    async recordHealth(shopId, endpoint, state, code) {
      const data = read(); data.endpoints ??= {};
      data.endpoints[`${shopId}:${endpoint}`] = { shop_id: shopId, endpoint, state, code, checked_at: new Date().toISOString() };
      writePrivate(target, data);
    },
  };
  localStores.set(key, store);
  return store;
}

export const integrations = createIntegrationService({
  defaults: config.integrations,
  secret: config.database.encryptionKey,
  namespace: `${config.shopee.partnerId}:${config.shopee.host}`,
  primaryPartnerId: config.shopee.partnerId,
  redirectUrl: config.shopee.redirectUrl,
  writable: config.database.encryptionKey.length >= 32 && (!config.serverless || config.onlineShopsEnabled),
  settings: {
    async read() {
      const store = await onlineShopStore();
      return store ? store.workspace("integrations", { profiles: {} }, (storage) => storage.read()) : readJson(file, { profiles: {} });
    },
    async update(fn) {
      const store = await onlineShopStore();
      if (store) return store.workspace("integrations", { profiles: {} }, (storage) => { const data = storage.read(); fn(data); storage.save(data); });
      const data = readJson(file, { profiles: {} }); fn(data); writePrivate(file, data);
    },
  },
  connections: async (profile) => (await partnerShopStore(profile.partnerId)) || (!config.serverless && config.database.encryptionKey.length >= 32 ? localStore(profile) : null),
});
