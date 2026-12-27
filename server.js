import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config, hasCredentials, ROOT } from "./lib/config.js";
import { authUrl, exchangeAuthorization, renameShop, refreshShopMetadata } from "./lib/shopee.js";
import { invalidateRecent } from "./lib/sales.js";
import { getPromotions } from "./lib/promotions.js";
import { demoPromotions } from "./lib/demo.js";
import { allShops, shopCampaigns, shopDaily, sumAds } from "./lib/sources.js";
import { deleteImport, importFile, listImports, renameImportShop } from "./lib/imports.js";
import { buildReport, reportXlsx } from "./lib/report.js";
import { addDays, today } from "./lib/time.js";
import { createAuth } from "./lib/auth.js";
import { createAffiliateStore } from "./lib/affiliates.js";
import { createAdsReviewService } from "./lib/ads-review.js";
import { shopCurrency, assertSingleCurrency } from "./lib/currencies.js";
import { apiHealth, invalidateShopApi, withApiBudget } from "./lib/api-runtime.js";
import { onlineShopStore, onlineDatabasePool, withOnlineShops } from "./lib/online-shops.js";
import { integrations } from "./lib/integration-store.js";
import { SELLER_APP, affiliateShopCatalog } from "./lib/app-categories.js";
import crypto from "node:crypto";
import { createProductClient } from "./lib/products.js";
import { createFileBoostWorkspace, createProductBoostService } from "./lib/product-boost.js";
import { installProductScheduler } from "./lib/product-scheduler.js";

const auth = createAuth(config.auth);
const localBoostWorkspace = createFileBoostWorkspace(path.join(config.dataDir, "product-boost", "workspace.json"), !config.serverless);
async function boostWorkspace(fn) {
  const store = await onlineShopStore();
  return store ? store.workspace("product-boost", { rules: {}, lastTickAt: null }, fn) : localBoostWorkspace(fn);
}
function boostScheduler() {
  if (!config.serverless) return { ready: true, mode: "local", message: "Berjalan selama server lokal tetap menyala. Pemeriksaan setiap menit." };
  const ready = config.onlineShopsEnabled && config.productBoost.cronSecret.length >= 32;
  return { ready, mode: ready ? "external" : "unavailable", message: ready ? "Worker online memeriksa jadwal sekitar setiap 15 menit. Eksekusi paling cepat 4 jam sejak proses sebelumnya, dapat terlambat mengikuti antrean worker." : "Worker online belum siap. Siapkan database dan secret worker." };
}
const productBoost = createProductBoostService({ workspace: boostWorkspace, client: createProductClient(), getShops: () => allShops().shops, scheduler: boostScheduler });
async function productSettings(shopId) {
  const result = await productBoost.settings(shopId);
  const worker = await boostWorkspace((storage) => { const data = storage.read(); return { lastTickAt: data.lastTickAt || null, source: data.lastTickSource || null, installation: data.schedulerInstallation || null }; });
  const { lastTickAt } = worker;
  if (worker.source === "supabase") result.scheduler = { ...result.scheduler, mode: "supabase", message: "Supabase memeriksa jadwal setiap menit, termasuk ketika dashboard ditutup. Jeda minimal 4 jam dan cooldown Shopee tetap berlaku." };
  if (config.serverless && (!lastTickAt || Date.now() - lastTickAt > 45 * 60000)) result.scheduler = { ...result.scheduler, ready: false,
    message: "Worker tidak aktif: belum ada pemeriksaan dalam 45 menit terakhir. Gunakan Perbaiki jadwal online untuk memasang pemicu Supabase." };
  return { ...result, lastTickAt, schedulerInstallation: worker.installation };
}
const adsReview = createAdsReviewService({ file: path.join(config.dataDir, "ads-review", "workspace.json"), getShops: () => allShops().shops,
  getDaily: (shop, from, to) => shopDaily(shop, from, to, { wantSales: false }), today, addDays, writable: !config.serverless });

async function withWorkspace(name, fn) {
  const shops = name === "affiliates" ? affiliateShopCatalog(allShops().shops, await integrations.affiliateShops()) : allShops().shops;
  const store = await onlineShopStore();
  if (!store) return fn(name === "ads-review" ? adsReview : createAffiliateStore({ file: path.join(config.dataDir, "affiliates", "workspace.json"), getShops: () => shops, today, writable: !config.serverless }));
  const initial = name === "ads-review" ? { rules: {}, reports: {}, decisions: {} } : { shops: {} };
  return store.workspace(name, initial, async (storage) => {
    const common = { file: "", storage, writable: true, getShops: () => shops, today };
    const service = name === "ads-review" ? createAdsReviewService({ ...common, addDays, getDaily: (shop, from, to) => shopDaily(shop, from, to, { wantSales: false }) }) : createAffiliateStore(common);
    return fn(service);
  });
}
async function listAdsReview(shopId) {
  return withWorkspace("ads-review", async (service) => {
    let result = service.list(shopId);
    if (config.serverless && result.configured && result.rules.enabled && (!result.report || Date.now() - Date.parse(result.report.evaluatedAt) >= 3600000)) {
      await service.run(result.selectedShopId);
      result = service.list(result.selectedShopId);
    }
    return { ...result, scheduleMode: config.serverless ? "on_open" : "hourly" };
  });
}

const PUBLIC = path.join(ROOT, "public");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

const pickShops = (shops, q) => {
  const ids = q.get("shops");
  if (!ids || ids === "all") return shops;
  const set = new Set(ids.split(","));
  return shops.filter((s) => set.has(s.id));
};

function financialShops(shops, query) {
  const selected = pickShops(shops, query);
  assertSingleCurrency(selected);
  return selected;
}
const label = (s) => ({ id: s.id, name: s.name, shopId: s.shopId, username: s.username, source: s.source, region: s.region, currency: shopCurrency(s) });

// Promosi & iklan berubah jarang; simpan di memori sebentar agar pindah tab terasa cepat.
const memo = new Map();
async function cached(key, ttlMs, fn) {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = await fn();
  memo.set(key, { at: Date.now(), value });
  return value;
}

const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? "");

function reportParams(q) {
  const t = today();
  const end = /^\d{4}-\d{2}$/.test(q.get("end") ?? "") ? q.get("end") : t.slice(0, 7);
  const count = Math.min(12, Math.max(1, Number(q.get("count") ?? 3) || 3));
  const threshold = Math.min(100, Math.max(1, Number(q.get("threshold") ?? 25) || 25)) / 100;
  return { end, count, threshold };
}

const routes = {
  "POST /api/products/scheduler/repair": async () => {
    if (!config.serverless || !config.onlineShopsEnabled) throw httpError(503, "Perbaikan ini memerlukan database Supabase pada aplikasi online.");
    const installation = await installProductScheduler(await onlineDatabasePool(), { partnerId: config.shopee.partnerId,
      environment: config.shopee.host.includes("test") ? "test" : "live", secret: config.productBoost.cronSecret, origin: new URL(config.shopee.redirectUrl).origin });
    await boostWorkspace((storage) => { const data=storage.read(); data.schedulerInstallation=installation; storage.save(data); });
    return { installation, message: installation.requiresAdmin ? "Kunci worker sudah disiapkan terenkripsi di Vault. Admin database perlu menjalankan SQL pemasangan di bawah; izin akun aplikasi tetap dibatasi." : "Jadwal Supabase dipasang. Tunggu pemeriksaan otomatis pertama dalam sekitar satu menit." };
  },
  "GET /api/products/settings": async (q) => productSettings(q.get("shopId")),
  "GET /api/products": async (q) => productBoost.list(q.get("shopId"), Number(q.get("offset") || 0), q.get("status") || "NORMAL"),
  "GET /api/products/selected": async (q) => ({ items: await productBoost.selected(q.get("shopId")) }),
  "POST /api/products/settings": async (_q, body) => {
    if (body.enabled && !(await productSettings(body.shopId)).scheduler.ready) throw httpError(409, "Worker belum aktif. Periksa status worker sebelum mengaktifkan jadwal.");
    await productBoost.configure(body); return productSettings(body.shopId);
  },
  "POST /api/products/boost": async (_q, body) => productBoost.run(body.shopId, true),
  "GET /api/applications": async () => ({ applications: [{ ...SELLER_APP, partnerId: config.shopee.partnerId, configured: hasCredentials(),
    environment: config.shopee.host.includes("test") ? "Test" : "Live", shops: allShops().shops.filter((shop) => shop.source === "api").map(label), endpoints: await apiHealth(),
    callbackConfigured: !config.shopee.redirectUrl.includes("example.com"), authorizationSupported: true, writable: !config.serverless || config.onlineShopsEnabled,
    limitation: "Akses aktual ditentukan oleh izin aplikasi dan otorisasi setiap toko." }, ...await integrations.list()] }),
  "GET /api/integrations": async () => ({ integrations: await integrations.list() }),
  "POST /api/integrations/credentials": async (_q, body) => { const result = await integrations.save(body); memo.clear(); return result; },
  "GET /api/integrations/auth": async (q, _body, session) => ({ url: await integrations.authUrl(q.get("kind"), session.csrf) }),
  "GET /api/ads/review": async (q) => listAdsReview(q.get("shopId")),
  "POST /api/ads/review/settings": async (_q, body) => withWorkspace("ads-review", (service) => service.configure(body)),
  "POST /api/ads/review/run": async (_q, body) => withWorkspace("ads-review", async (service) => ({ report: await service.run(body.shopId) })),
  "POST /api/ads/review/decision": async (_q, body, session) => withWorkspace("ads-review", (service) => service.decide(body, session.email)),
  "GET /api/affiliates": async (q) => withWorkspace("affiliates", (service) => service.list(q.get("shopId"))),
  "POST /api/affiliates/candidates": async (_q, body) => withWorkspace("affiliates", (service) => service.add(body)),
  "POST /api/affiliates/settings": async (_q, body) => withWorkspace("affiliates", (service) => service.configure(body)),
  "POST /api/affiliates/prepare": async (_q, body) => withWorkspace("affiliates", (service) => service.prepare(body)),
  "POST /api/affiliates/candidate": async (_q, body) => withWorkspace("affiliates", (service) => service.candidate(body)),
  "POST /api/affiliates/cancel": async (_q, body) => withWorkspace("affiliates", (service) => service.cancel(body)),
  "POST /api/affiliates/send": async () => { throw httpError(409, "Auto invite belum aktif. Endpoint dan izin API undangan AMS belum terverifikasi."); },
  "GET /api/shops/metadata": async () => { const result = await refreshShopMetadata(); return { ...result, shops: allShops().shops.map(label) }; },
  "POST /api/shops/metadata": async () => { const result = await refreshShopMetadata(true); return { ...result, shops: allShops().shops.map(label) }; },
  "GET /api/api-health": async () => ({ endpoints: await apiHealth(), appCategory: "Seller In House System", buyerPiiUsed: false, affiliateSendingEnabled: false, adsExecutionEnabled: false }),
  "GET /api/status": async () => {
    const { demo, shops } = allShops();
    return {
      demo,
      hasCredentials: hasCredentials(),
      shops: shops.map(label),
      timezone: config.timezone,
      today: today(),
      environment: config.shopee.host.includes("test") ? "Test" : "Live",
      callbackConfigured: Boolean(config.shopee.redirectUrl && !config.shopee.redirectUrl.includes("example.com")),
      storageWritable: !config.serverless,
      shopConnectionsWritable: !config.serverless || config.onlineShopsEnabled,
      onlineShopsEnabled: config.onlineShopsEnabled,
      workspaceWritable: !config.serverless || config.onlineShopsEnabled,
      missingConnectionSettings: config.serverless ? [
        ...(!config.database.url ? ["DATABASE_URL atau POSTGRES_URL"] : []),
        ...(config.database.encryptionKey.length < 32 ? ["DASHBOARD_SESSION_SECRET atau SHOPEE_TOKEN_ENCRYPTION_KEY (minimal 32 karakter)"] : []),
        ...(!config.shopee.partnerId ? ["SHOPEE_PARTNER_ID"] : []),
        ...(!config.shopee.partnerKey ? ["SHOPEE_PARTNER_KEY"] : []),
        ...(config.shopee.redirectUrl.includes("example.com") ? ["SHOPEE_REDIRECT_URL"] : []),
      ] : [],
    };
  },

  "GET /api/sales": async (q) => {
    const { shops } = allShops();
    const daysBack = Math.min(400, Math.max(1, Number(q.get("days") ?? 365)));
    const to = today();
    const from = addDays(to, -(daysBack - 1));
    const results = await Promise.all(
      financialShops(shops, q).map(async (s) => {
        const d = await shopDaily(s, from, to, { wantAds: false }).catch((e) => ({ days: {}, error: e.message }));
        return {
          ...label(s),
          days: Object.fromEntries(Object.entries(d.days).map(([k, v]) => [k, v.sales])),
          syncing: d.syncing ?? false,
          progress: d.progress ?? null,
          error: d.error ?? null,
        };
      }),
    );
    return { shops: results };
  },

  "POST /api/sales/refresh": async (_q, body) => {
    const { shops } = allShops();
    const ids = Array.isArray(body.shops) ? new Set(body.shops) : null;
    await Promise.all(shops.filter((s) => s.source === "api" && (!ids || ids.has(s.id))).map(async (s) => { await invalidateRecent(s, 2); await invalidateShopApi(s); }));
    memo.clear();
    return { ok: true };
  },

  "GET /api/promotions": async (q) => {
    const { shops } = allShops();
    const results = await Promise.all(
      pickShops(shops, q).map(async (s) => {
        if (s.source === "demo") return { ...label(s), ...demoPromotions(s) };
        if (s.source === "import")
          return { ...label(s), items: [], errors: [], unavailable: "Promosi tidak ada di file ekspor. Hubungkan toko lewat API Shopee untuk melihat promosi." };
        const p = await cached(`promo:${s.id}`, 5 * 60_000, () => getPromotions(s)).catch((e) => ({ items: [], errors: [{ source: "semua", message: e.message }] }));
        return { ...label(s), ...p };
      }),
    );
    return { shops: results };
  },

  "GET /api/ads": async (q) => {
    const { shops } = allShops();
    const to = isDay(q.get("to")) ? q.get("to") : today();
    const from = isDay(q.get("from")) ? q.get("from") : addDays(to, -6);
    if (from > to) throw httpError(400, "Tanggal mulai harus sebelum tanggal akhir");
    const results = await Promise.all(
      financialShops(shops, q).map(async (s) => {
        const d = await cached(`ads:${s.id}:${from}:${to}`, s.source === "api" ? 5 * 60_000 : 0, () => shopDaily(s, from, to, { wantSales: false })).catch((e) => ({
          days: {},
          adErrors: [{ source: "semua", message: e.message }],
        }));
        const days = {};
        for (const [k, v] of Object.entries(d.days)) if (v.ads) days[k] = { ...sumAds(v.ads), byCh: Object.fromEntries(Object.entries(v.ads).map(([ch, a]) => [ch, a.expense])) };
        return {
          ...label(s),
          days,
          campaigns: shopCampaigns(s, from, to) ?? d.campaigns ?? [],
          balance: d.balance ?? null,
          adsSource: d.adsSource ?? (s.source === "import" ? "Upload laporan" : null),
          errors: d.adErrors ?? [],
        };
      }),
    );
    return { from, to, shops: results };
  },

  // ---- laporan upload ----

  "GET /api/imports": async () => listImports(),

  "POST /api/imports/delete": async (_q, body) => {
    if (!body.id) throw httpError(400, "id wajib diisi");
    memo.clear();
    return deleteImport(body.id);
  },

  // ---- rekap ----

  "GET /api/report": async (q) => {
    const { shops } = allShops();
    return buildReport(financialShops(shops, q), reportParams(q));
  },

  // ---- koneksi API ----

  "GET /api/auth/url": async (_q, _body, session) => {
    if (!hasCredentials()) throw httpError(400, `Isi SHOPEE_PARTNER_ID dan SHOPEE_PARTNER_KEY di ${config.mcpDir}/.env dulu.`);
    if (config.shopee.redirectUrl.includes("example.com")) throw httpError(400, "Minta pengelola mengatur callback aplikasi Shopee terlebih dahulu.");
    const redirect = new URL(config.shopee.redirectUrl);
    redirect.searchParams.set("state", session.csrf);
    return { url: authUrl(redirect.href) };
  },

  "POST /api/auth/connect": async (_q, body) => {
    if (!hasCredentials()) throw httpError(400, "Partner ID / Key belum diisi.");
    let { code, shop_id, main_account_id, name, redirect_url } = body;
    if (redirect_url) {
      const u = new URL(redirect_url);
      code ??= u.searchParams.get("code");
      shop_id ??= u.searchParams.get("shop_id");
      main_account_id ??= u.searchParams.get("main_account_id");
    }
    const shopId = shop_id ? Number(shop_id) : undefined;
    const mainAccountId = main_account_id ? Number(main_account_id) : undefined;
    if (typeof code !== "string" || !code.trim() || code.length > 2048 || [shopId, mainAccountId].some((id) => id !== undefined && (!Number.isSafeInteger(id) || id <= 0))) throw httpError(400, "Kode otorisasi atau identitas toko/akun utama tidak valid.");
    const shops = await exchangeAuthorization({ code, shopId, mainAccountId, name: name?.trim() || undefined });
    memo.clear();
    return { shop: label(shops[0]), shops: shops.map(label) };
  },

  "POST /api/shops/rename": async (_q, body) => {
    if (!body.id || !body.name?.trim()) throw httpError(400, "id dan name wajib diisi");
    const imp = renameImportShop(body.id, body.name.trim());
    return { shop: label(imp ?? await renameShop(body.id, body.name.trim())) };
  },
};

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function send(res, status, data, type = "application/json; charset=utf-8", headers = {}) {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", ...headers });
  res.end(type.startsWith("application/json") ? JSON.stringify(data) : data);
}

async function readRaw(req, limit) {
  if (req.body !== undefined) {
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === "string" ? req.body : JSON.stringify(req.body));
    if (buffer.length > limit) throw httpError(413, "Isi permintaan terlalu besar.");
    return buffer;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw httpError(413, `File terlalu besar (maks ${Math.round(limit / 1e6)} MB)`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  try {
    if (url.pathname === "/api/cron/product-boost") {
      const expected = config.productBoost.cronSecret;
      const supplied = String(req.headers.authorization || "");
      const valid = expected.length >= 32 && Buffer.byteLength(supplied) === Buffer.byteLength(`Bearer ${expected}`) && crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(`Bearer ${expected}`));
      if (!valid) return send(res, 401, { error: "Worker tidak diotorisasi." });
      if (req.method !== "POST") return send(res, 405, { error: "Gunakan POST." });
      return await withOnlineShops(() => withApiBudget(40000, async () => {
        if (!boostScheduler().ready) throw httpError(503, "Worker produk belum dikonfigurasi.");
        await boostWorkspace((storage) => {
          const data = storage.read(); data.lastTickAt = Date.now(); data.lastTickSource = req.headers["x-product-scheduler"] === "supabase" ? "supabase" : "external";
          if (data.lastTickSource === "supabase" && data.schedulerInstallation?.requiresAdmin) data.schedulerInstallation = { provider: "supabase", schedule: "* * * * *", activatedAt: Date.now(), requiresAdmin: false };
          storage.save(data);
        });
        return send(res, 200, await productBoost.runDue({ limit: 2, deadline: Date.now() + 35000 }));
      }));
    }
    if (config.serverless && !config.onlineShopsEnabled && req.method === "GET" && url.pathname === "/auth/callback") {
      res.setHeader("Referrer-Policy", "no-referrer");
      return send(res, 200, fs.readFileSync(path.join(PUBLIC, "callback.html")), MIME[".html"]);
    }
    const current = auth.session(req);
    if (req.method === "GET" && url.pathname === "/api/session") return send(res, 200, auth.status(req));
    if (req.method === "POST") {
      auth.sameOrigin(req);
      if (["/api/login", "/api/setup"].includes(url.pathname)) {
        const raw = await readRaw(req, 4096);
        let body;
        try { body = JSON.parse(raw.toString("utf8")); } catch { throw httpError(400, "Format permintaan tidak valid."); }
        return send(res, 200, url.pathname === "/api/setup" ? await auth.setup(req, res, body) : await auth.login(req, res, body));
      }
    }
    const publicFiles = ["/login", "/login.html", "/login.js", "/callback.js", "/styles.css", "/theme.js", "/favicon.svg"];
    if (!current && !publicFiles.includes(url.pathname)) {
      if (url.pathname.startsWith("/api/")) return send(res, 401, { error: "Silakan masuk untuk membuka data toko." });
      res.writeHead(302, { Location: "/login" });
      return res.end();
    }
    if (req.method === "POST" && current?.csrf !== req.headers["x-csrf-token"]) throw httpError(403, "Sesi formulir tidak valid. Muat ulang halaman.");
    if (req.method === "POST" && url.pathname === "/api/logout") return send(res, 200, auth.logout(req, res));
    if (req.method === "GET" && ["/login", "/login.html"].includes(url.pathname)) {
      if (current) { res.writeHead(302, { Location: "/" }); return res.end(); }
      return send(res, 200, fs.readFileSync(path.join(PUBLIC, "login.html")), MIME[".html"]);
    }
    const inDataContext = (fn) => url.pathname.startsWith("/api/") || url.pathname === "/auth/callback"
      ? withOnlineShops(() => config.serverless ? withApiBudget(35000, fn) : fn()) : fn();
    return await inDataContext(async () => {
    const storedWrites = ["/api/imports/upload", "/api/imports/delete", ...(!config.onlineShopsEnabled ? ["/api/shops/rename", "/api/auth/connect", "/api/auth/url", "/auth/callback"] : [])];
    if (config.serverless && storedWrites.includes(url.pathname)) throw httpError(503, "Penyimpanan permanen belum diaktifkan pada versi online. Gunakan dashboard lokal untuk laporan dan koneksi toko.");
    // Redirect otorisasi Shopee (jika SHOPEE_REDIRECT_URL diarahkan ke dashboard ini).
    if (url.pathname === "/auth/callback") {
      if (url.searchParams.has("integration")) {
        await integrations.exchange(url.searchParams.get("integration"), {
          code: url.searchParams.get("code"), state: url.searchParams.get("state"),
          shopId: url.searchParams.has("shop_id") ? url.searchParams.get("shop_id") : undefined,
          mainAccountId: url.searchParams.has("main_account_id") ? url.searchParams.get("main_account_id") : undefined,
        }, current.csrf, allShops().shops);
        memo.clear(); res.writeHead(302, { Location: "/?connected=1#toko" }); return res.end();
      }
      if (url.searchParams.get("state") !== current.csrf) throw httpError(403, "Otorisasi tidak sesuai sesi. Buka ulang otorisasi dari Koneksi API.");
      const code = url.searchParams.get("code");
      const shopId = url.searchParams.has("shop_id") ? Number(url.searchParams.get("shop_id")) : undefined;
      const mainAccountId = url.searchParams.has("main_account_id") ? Number(url.searchParams.get("main_account_id")) : undefined;
      if (typeof code !== "string" || !code.trim() || code.length > 2048 || [shopId, mainAccountId].some((id) => id !== undefined && (!Number.isSafeInteger(id) || id <= 0))) return send(res, 400, "Otorisasi belum lengkap. Mulai dari Koneksi API, pilih toko di Shopee, lalu tekan Confirm Authorization.", "text/plain; charset=utf-8");
      await exchangeAuthorization({ code, shopId, mainAccountId });
      memo.clear();
      res.writeHead(302, { Location: "/?connected=1#toko" });
      return res.end();
    }

    // Upload file laporan: body = isi file mentah.
    if (req.method === "POST" && url.pathname === "/api/imports/upload") {
      const buf = await readRaw(req, 80e6);
      if (!buf.length) throw httpError(400, "File kosong");
      const filename = url.searchParams.get("filename") || "laporan";
      const result = importFile(buf, filename, { shopId: url.searchParams.get("shopId") || undefined, name: url.searchParams.get("shopName") || undefined });
      memo.clear();
      return send(res, 200, result);
    }

    if (req.method === "GET" && url.pathname === "/api/report.xlsx") {
      const { shops } = allShops();
      const p = reportParams(url.searchParams);
      const rep = await buildReport(financialShops(shops, url.searchParams), p);
      const name = `Rekap_Omset_Iklan_Shopee_${rep.shops.length}_Toko_${rep.monthLabels[0].replace(" ", "")}${rep.months.length > 1 ? `-${rep.monthLabels.at(-1).replace(" ", "")}` : ""}.xlsx`;
      return send(res, 200, reportXlsx(rep), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", {
        "Content-Disposition": `attachment; filename="${name}"`,
      });
    }
    if (req.method === "GET" && url.pathname === "/api/affiliates/export") {
      if (!url.searchParams.get("shopId")) throw httpError(400, "Pilih toko sebelum mengekspor antrean.");
      return send(res, 200, await withWorkspace("affiliates", (service) => service.csv(url.searchParams.get("shopId"))), "text/csv; charset=utf-8", { "Content-Disposition": 'attachment; filename="Antrean_Affiliate_AMS.csv"' });
    }

    const handler = routes[`${req.method} ${url.pathname}`];
    if (handler) {
      const raw = req.method === "POST" ? await readRaw(req, 100_000) : null;
      const body = raw?.length ? JSON.parse(raw.toString("utf8")) : {};
      return send(res, 200, await handler(url.searchParams, body, current));
    }

    if (req.method === "GET") {
      const file = path.join(PUBLIC, url.pathname === "/" ? "index.html" : url.pathname);
      if (file.startsWith(PUBLIC + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        return send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] ?? "application/octet-stream");
      }
    }
    send(res, 404, { error: "Tidak ditemukan" });
    });
  } catch (e) {
    if (!e.status) console.error(e);
    send(res, e.status ?? 400, { error: e.message });
  }
}

// Hanya bisa diakses dari komputer ini (data toko & token tidak terbuka ke jaringan).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = http.createServer(handleRequest);
  server.listen(config.port, "127.0.0.1", () => {
    console.log(`Dashboard Shopee: http://localhost:${server.address().port}`);
    withOnlineShops(() => { const { demo, shops } = allShops(); console.log(demo ? "Mode DEMO (belum ada toko dari API maupun laporan upload)" : `${shops.length} toko`); }).catch((error) => console.error(error.message));
  });
  if (!config.serverless) {
    const boostTimer = setInterval(() => withOnlineShops(async () => {
      await boostWorkspace((storage) => { const data = storage.read(); data.lastTickAt = Date.now(); storage.save(data); });
      await productBoost.runDue();
    }).catch((error) => console.error("Naikkan produk:", error.message)), 60000);
    boostTimer.unref();
    const timer = setInterval(() => withOnlineShops(() => adsReview.runDue()).catch((error) => console.error("Evaluasi iklan:", error.message)), 60_000);
    timer.unref();
    withOnlineShops(() => adsReview.runDue()).catch((error) => console.error("Evaluasi iklan:", error.message));
  }
}
