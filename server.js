import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { config, hasCredentials, ROOT } from "./lib/config.js";
import { authUrl, exchangeCode, renameShop } from "./lib/shopee.js";
import { invalidateRecent } from "./lib/sales.js";
import { getPromotions } from "./lib/promotions.js";
import { demoPromotions } from "./lib/demo.js";
import { allShops, shopCampaigns, shopDaily, sumAds } from "./lib/sources.js";
import { deleteImport, importFile, listImports, renameImportShop } from "./lib/imports.js";
import { buildReport, reportXlsx } from "./lib/report.js";
import { addDays, today } from "./lib/time.js";

const PUBLIC = path.join(ROOT, "public");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

const pickShops = (shops, q) => {
  const ids = q.get("shops");
  if (!ids || ids === "all") return shops;
  const set = new Set(ids.split(","));
  return shops.filter((s) => set.has(s.id));
};

const label = (s) => ({ id: s.id, name: s.name, shopId: s.shopId, username: s.username, source: s.source });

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
  "GET /api/status": async () => {
    const { demo, shops } = allShops();
    return {
      demo,
      hasCredentials: hasCredentials(),
      shops: shops.map(label),
      timezone: config.timezone,
      today: today(),
      redirectUrl: config.shopee.redirectUrl,
      localCallback: `http://localhost:${config.port}/auth/callback`,
      mcpDir: config.mcpDir,
    };
  },

  "GET /api/sales": async (q) => {
    const { shops } = allShops();
    const daysBack = Math.min(400, Math.max(1, Number(q.get("days") ?? 365)));
    const to = today();
    const from = addDays(to, -(daysBack - 1));
    const results = await Promise.all(
      pickShops(shops, q).map(async (s) => {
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

  "POST /api/sales/refresh": async () => {
    const { shops } = allShops();
    shops.filter((s) => s.source === "api").forEach((s) => invalidateRecent(s, 2));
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
      pickShops(shops, q).map(async (s) => {
        const d = await cached(`ads:${s.id}:${from}:${to}`, s.source === "api" ? 10 * 60_000 : 0, () => shopDaily(s, from, to, { wantSales: false })).catch((e) => ({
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
    return buildReport(pickShops(shops, q), reportParams(q));
  },

  // ---- koneksi API ----

  "GET /api/auth/url": async (q) => {
    if (!hasCredentials()) throw httpError(400, `Isi SHOPEE_PARTNER_ID dan SHOPEE_PARTNER_KEY di ${config.mcpDir}/.env dulu.`);
    return { url: authUrl(q.get("redirect") || config.shopee.redirectUrl) };
  },

  "POST /api/auth/connect": async (_q, body) => {
    if (!hasCredentials()) throw httpError(400, "Partner ID / Key belum diisi.");
    let { code, shop_id, name, redirect_url } = body;
    if (redirect_url) {
      const u = new URL(redirect_url);
      code ??= u.searchParams.get("code");
      shop_id ??= u.searchParams.get("shop_id");
    }
    if (!code || !shop_id) throw httpError(400, "URL redirect harus berisi code dan shop_id.");
    const shop = await exchangeCode(code, Number(shop_id), name?.trim() || undefined);
    return { shop: label(shop) };
  },

  "POST /api/shops/rename": async (_q, body) => {
    if (!body.id || !body.name?.trim()) throw httpError(400, "id dan name wajib diisi");
    const imp = renameImportShop(body.id, body.name.trim());
    return { shop: label(imp ?? renameShop(body.id, body.name.trim())) };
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
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw httpError(413, `File terlalu besar (maks ${Math.round(limit / 1e6)} MB)`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    // Redirect otorisasi Shopee (jika SHOPEE_REDIRECT_URL diarahkan ke dashboard ini).
    if (url.pathname === "/auth/callback") {
      const code = url.searchParams.get("code");
      const shopId = Number(url.searchParams.get("shop_id"));
      if (!code || !shopId) return send(res, 400, "code / shop_id tidak ada di URL", "text/plain; charset=utf-8");
      await exchangeCode(code, shopId);
      res.writeHead(302, { Location: "/?connected=1" });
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
      const rep = await buildReport(pickShops(shops, url.searchParams), p);
      const name = `Rekap_Omset_Iklan_Shopee_${rep.shops.length}_Toko_${rep.monthLabels[0].replace(" ", "")}${rep.months.length > 1 ? `-${rep.monthLabels.at(-1).replace(" ", "")}` : ""}.xlsx`;
      return send(res, 200, reportXlsx(rep), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", {
        "Content-Disposition": `attachment; filename="${name}"`,
      });
    }

    const handler = routes[`${req.method} ${url.pathname}`];
    if (handler) {
      const raw = req.method === "POST" ? await readRaw(req, 100_000) : null;
      const body = raw?.length ? JSON.parse(raw.toString("utf8")) : {};
      return send(res, 200, await handler(url.searchParams, body));
    }

    if (req.method === "GET") {
      const file = path.join(PUBLIC, url.pathname === "/" ? "index.html" : url.pathname);
      if (file.startsWith(PUBLIC) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        return send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] ?? "application/octet-stream");
      }
    }
    send(res, 404, { error: "Tidak ditemukan" });
  } catch (e) {
    if (!e.status) console.error(e);
    send(res, e.status ?? 400, { error: e.message });
  }
});

// Hanya bisa diakses dari komputer ini (data toko & token tidak terbuka ke jaringan).
server.listen(config.port, "127.0.0.1", () => {
  const { demo, shops } = allShops();
  console.log(`Dashboard Shopee: http://localhost:${config.port}`);
  console.log(demo ? "Mode DEMO (belum ada toko dari API maupun laporan upload)" : `${shops.length} toko`);
});
