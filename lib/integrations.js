import crypto from "node:crypto";
import { createTokenCipher } from "./postgres-shop-store.js";
import { buildAuthorizationUrl } from "./shopee-authorization.js";
import { apiTimeout, withApiSlot, classifyApiError } from "./api-runtime.js";
import { ADDITIONAL_APPS } from "./app-categories.js";

export const INTEGRATIONS = ADDITIONAL_APPS;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const validId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const host = "https://partner.shopeemobile.com";

export function createIntegrationService({ defaults, secret, namespace, primaryPartnerId, settings, connections, redirectUrl, writable, fetcher = fetch }) {
  const pending = new Map();
  const pendingLists = new Map();
  let readingSettings;
  const soft = async (work) => { try { return await work; } catch { return null; } };
  async function listConnections(p, store) {
    if (!pendingLists.has(p.partnerId)) pendingLists.set(p.partnerId, store.list().finally(() => pendingLists.delete(p.partnerId)));
    return pendingLists.get(p.partnerId);
  }
  const cipher = () => {
    if (secret.length < 32) throw fail("Penyimpanan kredensial terenkripsi belum siap.", 503);
    return createTokenCipher(secret, `integration-credentials:${namespace}`);
  };
  const checkKind = (kind) => { if (!Object.hasOwn(INTEGRATIONS, kind)) throw fail("Jenis integrasi tidak valid."); };
  async function profile(kind) {
    checkKind(kind);
    if (!readingSettings) readingSettings = settings.read().finally(() => { readingSettings = null; });
    const saved = (await readingSettings).profiles?.[kind];
    if (!saved) return { kind, ...defaults[kind] };
    return { kind, partnerId: saved.partnerId, partnerKey: cipher().decrypt(`${kind}:${saved.partnerId}`, saved.keyBlob).key };
  }
  async function post(p, endpoint, body) {
    const ts = Math.floor(Date.now() / 1000);
    const signature = crypto.createHmac("sha256", p.partnerKey).update(`${p.partnerId}${endpoint}${ts}`).digest("hex");
    return request(endpoint, new URLSearchParams({ partner_id: String(p.partnerId), timestamp: String(ts), sign: signature }), { method: "POST", body: JSON.stringify({ ...body, partner_id: p.partnerId }) });
  }
  async function request(endpoint, query, options = {}) {
    return withApiSlot(async () => {
      const response = await fetcher(`${host}${endpoint}?${query}`, { ...options, headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(apiTimeout()) });
      let json;
      try { json = await response.json(); } catch { throw fail("Respons Shopee tidak dapat dibaca. Coba lagi.", 502); }
      if (!response.ok || json.error) {
        const code = /^[a-zA-Z0-9_.-]{1,80}$/.test(json.error || "") ? json.error : `http_${response.status}`;
        throw Object.assign(fail(`Shopee menolak permintaan (${code}). Periksa izin aplikasi dan otorisasi toko.`, 502), { code });
      }
      return json.response ?? json;
    });
  }
  function tokenSet(json) {
    if (!json.access_token || !json.refresh_token || !(Number(json.expire_in) > 0)) throw fail("Token otorisasi Shopee belum lengkap.", 502);
    return { accessToken: json.access_token, refreshToken: json.refresh_token, expiresAt: Date.now() + Number(json.expire_in) * 1000 };
  }
  async function publicProfile(kind) {
    const p = await profile(kind);
    const configured = validId(p.partnerId) && Boolean(p.partnerKey);
    const store = configured && INTEGRATIONS[kind].authorizationSupported ? await connections(p) : null;
    const shops = store ? await listConnections(p, store) : [];
    const endpoints = store?.health ? await store.health() : [];
    return { kind, ...INTEGRATIONS[kind], partnerId: p.partnerId, environment: "Live", configured,
      writable, callbackConfigured: !redirectUrl.includes("example.com"),
      shops: shops.map(({ shopId, name }) => ({ shopId, name })), endpoints };
  }
  return {
    async list() { return Promise.all(Object.keys(INTEGRATIONS).map(publicProfile)); },
    async save({ kind, partnerId, partnerKey }) {
      checkKind(kind);
      if (!writable) throw fail("Penyimpanan integrasi belum aktif.", 503);
      if (!validId(partnerId) || typeof partnerKey !== "string" || !/^shpk[a-fA-F0-9]{32,256}$/.test(partnerKey)) throw fail("Isi Live Partner ID dan Partner Key Shopee yang valid.");
      if (Number(partnerId) === primaryPartnerId) throw fail("Gunakan Partner ID aplikasi tambahan, bukan aplikasi toko utama.");
      if (validId(defaults[kind]?.partnerId) && Number(partnerId) !== Number(defaults[kind].partnerId)) throw fail(`Partner ID tidak sesuai kategori ${INTEGRATIONS[kind].category}. Gunakan ${defaults[kind].partnerId}.`);
      const keyBlob = cipher().encrypt(`${kind}:${Number(partnerId)}`, { key: partnerKey });
      await settings.update((data) => { data.profiles ??= {}; data.profiles[kind] = { partnerId: Number(partnerId), keyBlob }; });
      return publicProfile(kind);
    },
    async authUrl(kind, csrf) {
      const p = await profile(kind);
      if (!INTEGRATIONS[kind].authorizationSupported) throw fail(INTEGRATIONS[kind].limitation, 409);
      if (!p.partnerKey || !validId(p.partnerId)) throw fail("Simpan kredensial integrasi terlebih dahulu.");
      if (!writable || redirectUrl.includes("example.com")) throw fail("Penyimpanan atau callback integrasi belum siap.", 503);
      const redirect = new URL(redirectUrl);
      redirect.searchParams.set("integration", kind);
      redirect.searchParams.set("state", `${csrf}.${kind}`);
      return buildAuthorizationUrl({ partnerId: p.partnerId, apiHost: host, redirect: redirect.href });
    },
    async exchange(kind, { code, shopId, mainAccountId, state }, csrf, known = []) {
      checkKind(kind);
      if (!INTEGRATIONS[kind].authorizationSupported) throw fail(INTEGRATIONS[kind].limitation, 409);
      if (state !== `${csrf}.${kind}`) throw fail("Otorisasi integrasi tidak sesuai sesi. Mulai lagi dari Kelola toko.", 403);
      if (typeof code !== "string" || !code.trim() || code.length > 2048 || [shopId, mainAccountId].some((id) => id !== undefined && !validId(id))) throw fail("Kode atau identitas otorisasi tidak valid.");
      const p = await profile(kind);
      if (!writable || !p.partnerKey) throw fail("Integrasi belum siap diotorisasi.", 503);
      const json = await post(p, "/api/v2/auth/token/get", { code, ...(shopId ? { shop_id: Number(shopId) } : {}), ...(mainAccountId ? { main_account_id: Number(mainAccountId) } : {}) });
      const tokens = tokenSet(json);
      const ids = [...new Set([...(json.shop_id_list || []), ...(json.shop_id ? [json.shop_id] : []), ...(shopId ? [shopId] : [])].map(Number))];
      if (!ids.length || ids.some((id) => !validId(id))) throw fail("Shopee belum mengembalikan toko untuk integrasi ini.", 502);
      const store = await connections(p);
      if (!store) throw fail("Penyimpanan token integrasi belum siap.", 503);
      const existing = await store.list();
      const shops = ids.map((id) => ({ ...known.find((s) => Number(s.shopId) === id), ...existing.find((s) => Number(s.shopId) === id), id: `shopee-${id}`, shopId: id, platform: "shopee", name: existing.find((s) => Number(s.shopId) === id)?.name || known.find((s) => Number(s.shopId) === id)?.name || `Shopee ${id}` }));
      await store.connectMany(shops, tokens);
      await Promise.all(shops.map((s) => store.invalidateApiCache?.(s.shopId)));
      return shops.map(({ shopId, name }) => ({ shopId, name }));
    },
    async affiliateShops() {
      const p = await profile("affiliate");
      if (!p.partnerKey) return [];
      const store = await connections(p);
      return store ? listConnections(p, store) : [];
    },
    async adsClient(shop) {
      const p = await profile("ads");
      if (!p.partnerKey) return null;
      const store = await connections(p);
      if (!store || !(await listConnections(p, store)).some((s) => Number(s.shopId) === Number(shop.shopId))) return null;
      return async (_shop, method, endpoint, params = {}) => {
        if (method !== "GET" || !endpoint.startsWith("/api/v2/ads/get_")) throw fail("Integrasi Ads Monitoring hanya mendukung pembacaan iklan.", 403);
        const hash = crypto.createHash("sha256").update(JSON.stringify([endpoint, Object.entries(params).sort(([a], [b]) => a.localeCompare(b))])).digest("hex");
        const key = `${p.partnerId}:${shop.shopId}:${hash}`;
        if (pending.has(key)) return structuredClone(await pending.get(key));
        const work = (async () => {
          const cached = await soft(store.cached?.(shop.shopId, hash));
          if (cached?.error) throw Object.assign(new Error(cached.error.message), { code: cached.error.code });
          if (cached?.value) return cached.value;
          try {
            const token = await store.accessToken(shop.shopId, async (refreshToken) => tokenSet(await post(p, "/api/v2/auth/access_token/get", { refresh_token: refreshToken, shop_id: shop.shopId })));
            const ts = Math.floor(Date.now() / 1000);
            const signature = crypto.createHmac("sha256", p.partnerKey).update(`${p.partnerId}${endpoint}${ts}${token}${shop.shopId}`).digest("hex");
            const query = new URLSearchParams({ partner_id: String(p.partnerId), timestamp: String(ts), access_token: token, shop_id: String(shop.shopId), sign: signature });
            for (const [name, value] of Object.entries(params)) if (value != null) query.set(name, Array.isArray(value) ? value.join(",") : String(value));
            const value = await request(endpoint, query);
            await soft(store.recordHealth?.(shop.shopId, endpoint, "available", ""));
            await soft(store.cache?.(shop.shopId, hash, { value }, 300000));
            return value;
          } catch (error) {
            if (error.code === "sync_deferred") throw error;
            const code = /^[a-zA-Z0-9_.-]{1,80}$/.test(error.code || "") ? error.code : "request_failed";
            const state = classifyApiError(code);
            await soft(store.recordHealth?.(shop.shopId, endpoint, state, code));
            if (state === "denied") await soft(store.cache?.(shop.shopId, hash, { error: { code, message: error.message } }, 300000));
            throw error;
          }
        })().finally(() => pending.delete(key));
        pending.set(key, work);
        return structuredClone(await work);
      };
    },
  };
}
