import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Parser .env sederhana (tanpa dependensi). */
function parseEnv(file) {
  const out = {};
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return out;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    if (/^["'].*["']$/.test(v)) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

// .env proyek ini dibaca dulu untuk menemukan folder MCP Shopee.
const local = parseEnv(path.join(ROOT, ".env"));
const MCP_DIR = process.env.MCPSHOPEE_DIR ?? local.MCPSHOPEE_DIR ?? path.join(os.homedir(), "mcpshopee");

// Kredensial Shopee & daftar toko dipakai bersama dengan server MCP (mcpshopee),
// supaya toko yang dihubungkan di salah satunya langsung muncul di yang lain.
// Nilai di .env proyek ini (jika ada) menimpa .env milik MCP.
const env = { ...parseEnv(path.join(MCP_DIR, ".env")), ...local, ...process.env };
const DATA_DIR = env.DASHBOARD_DATA_DIR || path.join(ROOT, "data");
const databaseUrl = env.DATABASE_URL || env.POSTGRES_URL || "";
const encryptionKey = env.SHOPEE_TOKEN_ENCRYPTION_KEY || env.DASHBOARD_SESSION_SECRET || "";

export const config = {
  port: Number(env.DASHBOARD_PORT ?? 5173),
  mcpDir: MCP_DIR,
  sharedDataDir: path.join(MCP_DIR, "data"),
  dataDir: DATA_DIR,
  cacheDir: path.join(DATA_DIR, "cache"),
  timezone: env.DASHBOARD_TZ ?? "Asia/Jakarta",
  serverless: Boolean(env.VERCEL),
  onlineShopsEnabled: Boolean(databaseUrl && encryptionKey.length >= 32 && Number(env.SHOPEE_PARTNER_ID) && env.SHOPEE_PARTNER_KEY),
  database: { url: databaseUrl, encryptionKey },
  // DEMO=true memaksa data contoh. Tanpa kredensial/toko, demo aktif otomatis.
  forceDemo: env.DEMO === "true",
  productBoost: { cronSecret: env.CRON_SECRET || (env.DASHBOARD_SESSION_SECRET?.length >= 32 ? crypto.createHmac("sha256", env.DASHBOARD_SESSION_SECRET).update("product-boost-worker-v1").digest("hex") : "") },
  auth: {
    file: env.DASHBOARD_AUTH_FILE || path.join(DATA_DIR, "auth", "account.json"),
    adminEmail: env.DASHBOARD_ADMIN_EMAIL || "",
    adminPasswordHash: env.DASHBOARD_PASSWORD_HASH || "",
    sessionSecret: env.DASHBOARD_SESSION_SECRET || "",
    hosted: env.NODE_ENV === "production" || Boolean(env.VERCEL),
  },
  shopee: {
    partnerId: Number(env.SHOPEE_PARTNER_ID || 0),
    partnerKey: env.SHOPEE_PARTNER_KEY ?? "",
    shopId: Number(env.SHOPEE_SHOP_ID || 0),
    host: env.SHOPEE_HOST || "https://partner.shopeemobile.com",
    redirectUrl: env.SHOPEE_REDIRECT_URL || "https://example.com/callback",
  },
  integrations: {
    affiliate: { partnerId: Number(env.SHOPEE_AFFILIATE_PARTNER_ID || 2057261), partnerKey: env.SHOPEE_AFFILIATE_PARTNER_KEY || "" },
    ads: { partnerId: Number(env.SHOPEE_ADS_PARTNER_ID || 2057260), partnerKey: env.SHOPEE_ADS_PARTNER_KEY || "" },
    brand: { partnerId: Number(env.SHOPEE_BRAND_PARTNER_ID || 2056721), partnerKey: env.SHOPEE_BRAND_PARTNER_KEY || "" },
  },
};

export const hasCredentials = () => Boolean(config.shopee.partnerId && config.shopee.partnerKey);

// ---- penyimpanan JSON ----

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}
