import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config, readJson, writeJson } from "./config.js";
import { readCsv, readXlsx } from "./xlsx.js";
import { addDays, dayRange } from "./time.js";

// Data dari file laporan yang di-upload (tanpa API Shopee).
// Setiap file diubah menjadi "fakta": { shop, ch, m, from, to, v }
//   ch = toko | shopee_ads | meta,  m = metrik,  from/to = periode (inklusif).
// Fakta multi-hari (mis. rekap bulanan) dibagi rata per hari saat ditampilkan harian.
// File yang lebih baru menggantikan fakta lama yang periodenya tumpang tindih.

const DIR = path.join(config.dataDir, "imports");
const INDEX = path.join(DIR, "index.json");
const FACTS = path.join(DIR, "facts.json");
const campFile = (fileId) => path.join(DIR, "campaigns", `${fileId}.json`);

export const CHANNELS = { toko: "Toko", shopee_ads: "Iklan Shopee", meta: "Meta Ads (CPAS)" };
const KIND_LABEL = { orders: "Pesanan Shopee", shopee_ads: "Iklan Shopee", meta: "Meta Ads (CPAS)", rekap: "Rekap per toko" };

const loadIndex = () => readJson(INDEX, { shops: [], files: [] });
const loadFacts = () => readJson(FACTS, []);

// ---------- parsing helpers ----------

export const norm = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

export function parseNum(v) {
  if (typeof v === "number") return v;
  let s = String(v ?? "").trim();
  if (!s || s === "-" || s === "--") return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/rp|idr|%|\s| /gi, "");
  if (s.startsWith("-")) {
    neg = !neg;
    s = s.slice(1);
  }
  if (!/^[\d.,]+$/.test(s)) return null;
  const hasDot = s.includes(".");
  const hasComma = s.includes(",");
  if (hasDot && hasComma) {
    s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (hasDot) {
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  } else if (hasComma) {
    s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

const MONTHS = { jan: 1, januari: 1, january: 1, feb: 2, februari: 2, february: 2, mar: 3, maret: 3, march: 3, apr: 4, april: 4, mei: 5, may: 5, jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7, agu: 8, ags: 8, agt: 8, agus: 8, agustus: 8, aug: 8, august: 8, sep: 9, sept: 9, september: 9, okt: 10, oct: 10, oktober: 10, october: 10, nov: 11, nop: 11, november: 11, des: 12, dec: 12, desember: 12, december: 12 };
const p2 = (n) => String(n).padStart(2, "0");
const validDay = (y, m, d) => y > 2000 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31;

/** Tanggal dalam berbagai format → "YYYY-MM-DD" (atau null). */
export function parseDate(v) {
  const s = String(v ?? "").trim();
  let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return validDay(+m[1], +m[2], +m[3]) ? `${m[1]}-${p2(m[2])}-${p2(m[3])}` : null;
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/))) return validDay(+m[3], +m[2], +m[1]) ? `${m[3]}-${p2(m[2])}-${p2(m[1])}` : null;
  if ((m = s.match(/^(\d{1,2})[\s-]+([a-z]+)[\s-]+(\d{4})/i)) && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${p2(MONTHS[m[2].toLowerCase()])}-${p2(m[1])}`;
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const d = new Date(Math.round((Number(s) - 25569) * 86_400_000));
    return d.toISOString().slice(0, 10);
  }
  return null;
}

/** Bulan → "YYYY-MM" (mis. "Agu 2026", "2026-08", "08/2026", "Agustus 2026"). */
export function parseMonth(v) {
  const s = String(v ?? "").trim();
  let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})$/))) return `${m[1]}-${p2(m[2])}`;
  if ((m = s.match(/^(\d{1,2})[-/.](\d{4})$/))) return `${m[2]}-${p2(m[1])}`;
  if ((m = s.match(/^([a-z]+)[\s\-'.]*(\d{4}|\d{2})$/i)) && MONTHS[m[1].toLowerCase()]) {
    const y = m[2].length === 2 ? `20${m[2]}` : m[2];
    return `${y}-${p2(MONTHS[m[1].toLowerCase()])}`;
  }
  const d = parseDate(s);
  return d ? d.slice(0, 7) : null;
}

/** Semua tanggal yang ditemukan di teks (nama file, baris "Periode"). */
export function datesInText(text) {
  const s = String(text ?? "");
  const out = [];
  const push = (y, mo, d) => validDay(+y, +mo, +d) && out.push(`${y}-${p2(mo)}-${p2(d)}`);
  for (const m of s.matchAll(/(\d{4})[-_/.](\d{2})[-_/.](\d{2})/g)) push(m[1], m[2], m[3]);
  for (const m of s.matchAll(/(?<!\d)(\d{2})[-_/.](\d{2})[-_/.](\d{4})(?!\d)/g)) push(m[3], m[2], m[1]);
  for (const m of s.matchAll(/(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)/g)) push(m[1], m[2], m[3]);
  for (const m of s.matchAll(/(?<!\d)(\d{1,2})[\s\-_+]+([A-Za-z]{3,9})[\s\-_+]+(\d{4})/g)) {
    const mo = MONTHS[m[2].toLowerCase()];
    if (mo) push(m[3], mo, m[1]);
  }
  return [...new Set(out)].sort();
}

function monthBounds(ym) {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${ym}-01`, `${ym}-${p2(last)}`];
}

/** Indeks kolom berdasarkan alias (sama persis dulu, lalu awalan). */
function finder(header) {
  const h = header.map(norm);
  return (aliases, { prefix = false, exclude = [] } = {}) => {
    for (const a of aliases) {
      const i = h.indexOf(a);
      if (i >= 0 && !exclude.includes(h[i])) return i;
    }
    if (prefix)
      for (const a of aliases) {
        const i = h.findIndex((x) => x.startsWith(a) && !exclude.includes(x));
        if (i >= 0) return i;
      }
    return -1;
  };
}

function findHeader(rows, test) {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const set = new Set((rows[i] ?? []).map(norm));
    if (test(set, rows[i] ?? [])) return i;
  }
  return -1;
}
const hasAny = (set, list) => list.some((x) => set.has(x));
const hasPrefix = (set, list) => [...set].some((x) => list.some((p) => x.startsWith(p)));

// ---------- jenis file ----------

const DETECTORS = [
  {
    kind: "orders",
    test: (s) => hasAny(s, ["nopesanan", "orderid", "ordersn", "nomorpesanan"]) && hasAny(s, ["waktupesanandibuat", "ordercreationdate", "waktupesanan", "tanggalpesanan", "ordercreatetime"]),
  },
  {
    kind: "meta",
    test: (s) => hasAny(s, ["awalpelaporan", "reportingstarts"]) && hasPrefix(s, ["jumlahyangdibelanjakan", "amountspent"]),
  },
  {
    kind: "rekap",
    test: (s) =>
      hasAny(s, ["namatoko", "toko", "shop", "shopname", "username", "namapengguna"]) &&
      hasAny(s, ["bulan", "month", "periode", "period", "tanggal", "date"]) &&
      hasAny(s, ["omset", "omzet", "omsettoko", "totalomset", "penjualan", "gmv", "pesanan", "biayaiklan", "penjualaniklan", "adspend"]),
  },
  {
    kind: "shopee_ads",
    test: (s) => hasAny(s, ["namaiklan", "adname", "namaproduk", "iklan"]) && hasAny(s, ["biaya", "expense", "cost", "biayaiklan"]),
  },
];

// ---------- toko ----------

const slug = (s) => norm(s).slice(0, 40) || crypto.randomUUID().slice(0, 8);

function resolveShop(index, { shopId, name, username }) {
  if (shopId) {
    const hit = index.shops.find((s) => s.id === shopId);
    if (hit) return hit;
  }
  const n = norm(name);
  const u = norm(username);
  const hit = index.shops.find((s) => (n && (norm(s.name) === n || norm(s.username) === n)) || (u && (norm(s.username) === u || norm(s.name) === u)));
  if (hit) {
    if (username && !hit.username) hit.username = username;
    return hit;
  }
  if (!name && !username) return null;
  const shop = { id: `imp-${slug(name || username)}`, name: name || username, username: username || "" };
  while (index.shops.some((s) => s.id === shop.id)) shop.id += "x";
  index.shops.push(shop);
  return shop;
}

/** Tebak nama toko dari nama file, mis. "Genxus-Official-Store-Iklan-12-Okt-2026-....csv". */
function shopFromFilename(filename) {
  const base = filename.replace(/\.[a-z0-9]+$/i, "");
  const cut = base.split(/[-_+ ](?:iklan|ads|order|pesanan|laporan|report|data)(?:[-_+ .]|$)/i)[0];
  const cleaned = cut.replace(/[-_+]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned || /^(order|iklan|data|laporan)/i.test(cleaned) || datesInText(cleaned).length || /^\d+$/.test(cleaned)) return null;
  return cleaned;
}

// ---------- importer per jenis ----------

function importOrders(rows, h, ctx) {
  const header = rows[h];
  const col = finder(header);
  const c = {
    sn: col(["nopesanan", "orderid", "ordersn", "nomorpesanan"]),
    status: col(["statuspesanan", "orderstatus", "status"]),
    created: col(["waktupesanandibuat", "ordercreationdate", "ordercreatetime", "waktupesanan", "tanggalpesanan"]),
    line: col(["totalhargaproduk", "productsubtotal", "subtotalproduk"]),
    price: col(["hargasetelahdiskon", "dealprice", "hargasetelahdiskonproduk"]),
    qty: col(["jumlah", "quantity", "jumlahproduk"]),
    total: col(["totalpembayaran", "totalamount", "grandtotal"]),
  };
  if (c.sn < 0 || c.created < 0) throw new Error("Kolom No. Pesanan / Waktu Pesanan Dibuat tidak ditemukan.");
  const orders = new Map();
  for (const r of rows.slice(h + 1)) {
    const sn = String(r[c.sn] ?? "").trim();
    if (!sn) continue;
    const d = parseDate(r[c.created]);
    if (!d) continue;
    const st = String(r[c.status] ?? "").toLowerCase();
    const status = /batal|cancel/.test(st) ? "cancel" : /belum bayar|unpaid/.test(st) ? "unpaid" : "ok";
    const qty = parseNum(r[c.qty]) ?? 0;
    const line = c.line >= 0 ? parseNum(r[c.line]) : c.price >= 0 ? (parseNum(r[c.price]) ?? 0) * qty : null;
    const o = orders.get(sn) ?? { d, status, gmv: 0, items: 0, total: parseNum(r[c.total]) };
    o.gmv += line ?? 0;
    o.items += qty;
    orders.set(sn, o);
  }
  if (!orders.size) throw new Error("Tidak ada baris pesanan yang bisa dibaca.");
  const useTotal = c.line < 0 && c.price < 0;
  const dates = [...orders.values()].map((o) => o.d).sort();
  const fromName = datesInText(ctx.filename);
  const [from, to] = fromName.length >= 2 ? [fromName[0], fromName.at(-1)] : [dates[0], dates.at(-1)];
  const byDay = Object.fromEntries(dayRange(from, to).map((d) => [d, { gmv: 0, orders: 0, items: 0, cancelled: 0 }]));
  for (const o of orders.values()) {
    const day = byDay[o.d];
    if (!day) continue;
    if (o.status === "cancel") day.cancelled++;
    if (o.status !== "ok") continue;
    day.orders++;
    day.items += o.items;
    day.gmv += useTotal ? (o.total ?? 0) : o.gmv;
  }
  const shop = ctx.shop();
  const facts = [];
  for (const [d, v] of Object.entries(byDay)) for (const m of ["gmv", "orders", "items", "cancelled"]) facts.push({ shop: shop.id, ch: "toko", m, from: d, to: d, v: v[m] });
  const total = Object.values(byDay).reduce((a, x) => a + x.gmv, 0);
  const valid = Object.values(byDay).reduce((a, x) => a + x.orders, 0);
  return { facts, from, to, rows: orders.size, shops: [shop], summary: `${valid} pesanan valid dari ${orders.size} · omset Rp${Math.round(total).toLocaleString("id-ID")}` };
}

function metaFromAbove(rows, h) {
  const meta = {};
  for (const r of rows.slice(0, h)) {
    const cells = (r ?? []).map((x) => String(x ?? "").trim()).filter(Boolean);
    if (!cells.length) continue;
    const [k, ...rest] = cells.length === 1 ? cells[0].split(/\s*[:=]\s*/) : cells;
    const key = norm(k);
    const val = rest.join(" ").trim();
    if (!val) continue;
    if (/namatoko|shopname|toko$/.test(key)) meta.name = val;
    else if (/namapengguna|username/.test(key)) meta.username = val;
    else if (/periode|period|tanggal|daterange/.test(key)) meta.period = val;
  }
  return meta;
}

const emptyAd = () => ({ impression: 0, clicks: 0, expense: 0, gmv: 0, orders: 0, itemsSold: 0 });
const AD_FACT = { expense: "ad_spend", gmv: "ad_gmv", orders: "ad_orders", clicks: "ad_clicks", impression: "ad_impr" };

function adFacts(shopId, ch, periods) {
  const facts = [];
  for (const [key, v] of periods) {
    const [from, to] = key.split("|");
    for (const [k, m] of Object.entries(AD_FACT)) facts.push({ shop: shopId, ch, m, from, to, v: v[k] });
  }
  return facts;
}

function importShopeeAds(rows, h, ctx) {
  const header = rows[h];
  const col = finder(header);
  const c = {
    name: col(["namaiklan", "adname", "iklan", "namaproduk"]),
    status: col(["status", "statusiklan"]),
    type: col(["jenisiklan", "adtype", "tipeiklan"]),
    placement: col(["penempataniklan", "placement"]),
    date: col(["tanggal", "date"]),
    impression: col(["dilihat", "impression", "impressions", "impresi"]),
    clicks: col(["jumlahklik", "klik", "clicks"]),
    orders: col(["konversi", "pesanan", "conversions", "orders"]),
    itemsSold: col(["produkterjual", "itemssold", "terjual"]),
    gmv: col(["omzetpenjualan", "penjualan", "gmv", "omzet", "omset", "penjualandariiklan"]),
    expense: col(["biaya", "expense", "cost", "biayaiklan"]),
  };
  if (c.expense < 0) throw new Error("Kolom Biaya tidak ditemukan.");
  const meta = metaFromAbove(rows, h);
  const periodDates = datesInText(meta.period ?? "").length >= 2 ? datesInText(meta.period) : datesInText(ctx.filename);
  const shop = ctx.shop({ name: meta.name, username: meta.username });
  const periods = new Map();
  const campaigns = [];
  for (const r of rows.slice(h + 1)) {
    const name = String(r[c.name] ?? "").trim();
    if (!name || /^(total|keseluruhan|grand ?total)$/i.test(name)) continue;
    const day = c.date >= 0 ? parseDate(r[c.date]) : null;
    if (!day && periodDates.length < 2) throw new Error("Periode laporan tidak ditemukan (isi baris Periode atau sertakan tanggal di nama file).");
    const key = day ? `${day}|${day}` : `${periodDates[0]}|${periodDates.at(-1)}`;
    const m = {};
    for (const k of Object.keys(emptyAd())) m[k] = c[k] >= 0 ? (parseNum(r[c[k]]) ?? 0) : 0;
    const acc = periods.get(key) ?? emptyAd();
    for (const k in m) acc[k] += m[k];
    periods.set(key, acc);
    if (!day) campaigns.push({ name, status: String(r[c.status] ?? ""), type: String(r[c.type] ?? ""), placement: String(r[c.placement] ?? ""), ...m });
  }
  if (!periods.size) throw new Error("Tidak ada baris iklan yang bisa dibaca.");
  const keys = [...periods.keys()].sort();
  const total = [...periods.values()].reduce((a, x) => a + x.expense, 0);
  return {
    facts: adFacts(shop.id, "shopee_ads", periods),
    from: keys[0].split("|")[0],
    to: keys.at(-1).split("|")[1],
    rows: campaigns.length || periods.size,
    shops: [shop],
    campaigns,
    summary: `${campaigns.length ? `${campaigns.length} iklan · ` : ""}biaya Rp${Math.round(total).toLocaleString("id-ID")}`,
  };
}

function importMeta(rows, h, ctx) {
  const header = rows[h];
  const col = finder(header);
  const H = header.map(norm);
  const c = {
    start: col(["awalpelaporan", "reportingstarts"]),
    end: col(["akhirpelaporan", "reportingends"]),
    name: col(["namaiklan", "namakampanye", "campaignname", "adname"]),
    set: col(["namasetiklan", "adsetname"]),
    status: col(["penayanganiklan", "addelivery", "campaigndelivery"]),
    spend: col(["jumlahyangdibelanjakan", "amountspent"], { prefix: true }),
    impr: col(["impresi", "impressions"]),
    shopClicks: col(["shopclicks", "klikkeshopee"]),
    cpc: col(["cpcsemua", "cpcall"], { prefix: true }),
    purchases: col(["pembelian", "purchases"]),
    results: col(["hasil", "results"]),
    resultInd: col(["indikatorhasil", "resultindicator"]),
    value: col(["nilaikonversipembelian", "purchasesconversionvalue", "nilaipembelian"], { prefix: true }),
    resultValue: col(["nilaihasil", "resultvalue"]),
    valueInd: col(["indikatornilaihasil", "resultvaluetype", "resultvalueindicator"]),
  };
  if (c.start < 0 || c.spend < 0) throw new Error("Kolom periode / jumlah dibelanjakan tidak ditemukan.");
  void H;
  const guess = shopFromFilename(ctx.filename);
  const shop = ctx.shop({ name: guess });
  const periods = new Map();
  const campaigns = [];
  for (const r of rows.slice(h + 1)) {
    const from = parseDate(r[c.start]);
    const to = parseDate(r[c.end >= 0 ? c.end : c.start]) ?? from;
    if (!from) continue;
    const spend = parseNum(r[c.spend]) ?? 0;
    const impression = parseNum(r[c.impr]) ?? 0;
    let orders = c.purchases >= 0 ? parseNum(r[c.purchases]) : null;
    if (orders == null && c.results >= 0 && /purchase|pembelian/i.test(String(r[c.resultInd] ?? ""))) orders = parseNum(r[c.results]);
    let gmv = c.value >= 0 ? parseNum(r[c.value]) : null;
    if (gmv == null && c.resultValue >= 0 && /purchase|pembelian/i.test(String(r[c.valueInd] ?? "purchase"))) gmv = parseNum(r[c.resultValue]);
    let clicks = c.shopClicks >= 0 ? parseNum(r[c.shopClicks]) : null;
    if (clicks == null) {
      const cpc = parseNum(r[c.cpc]);
      clicks = cpc ? Math.round(spend / cpc) : 0;
    }
    const m = { impression, clicks, expense: spend, gmv: gmv ?? 0, orders: orders ?? 0, itemsSold: 0 };
    const key = `${from}|${to}`;
    const acc = periods.get(key) ?? emptyAd();
    for (const k in m) acc[k] += m[k];
    periods.set(key, acc);
    if (spend > 0 || impression > 0) {
      const name = [r[c.name], r[c.set]].map((x) => String(x ?? "").trim()).filter(Boolean).join(" · ");
      campaigns.push({ name: name || "(tanpa nama)", status: String(r[c.status] ?? ""), type: "Meta", placement: from === to ? from : `${from} – ${to}`, ...m });
    }
  }
  if (!periods.size) throw new Error("Tidak ada baris yang bisa dibaca.");
  const keys = [...periods.keys()].sort();
  const total = [...periods.values()].reduce((a, x) => a + x.expense, 0);
  return {
    facts: adFacts(shop.id, "meta", periods),
    from: keys[0].split("|")[0],
    to: keys.at(-1).split("|")[1],
    rows: campaigns.length,
    shops: [shop],
    campaigns,
    summary: `${campaigns.length} iklan aktif · biaya Rp${Math.round(total).toLocaleString("id-ID")}`,
  };
}

function importRekap(rows, h, ctx) {
  const header = rows[h];
  const col = finder(header);
  const c = {
    shop: col(["namatoko", "toko", "shop", "shopname"]),
    user: col(["username", "namapengguna"]),
    period: col(["bulan", "month", "periode", "period", "tanggal", "date"]),
    gmv: col(["omset", "omzet", "omsettoko", "omzettoko", "totalomset", "penjualantoko", "gmv", "penjualan"]),
    orders: col(["pesanan", "jumlahpesanan", "totalpesanan", "orders"]),
    ad_spend: col(["biayaiklan", "adspend", "biaya", "biayaiklanshopee"]),
    ad_gmv: col(["penjualaniklan", "omsetiklan", "omzetiklan", "penjualandariiklan", "adgmv", "gmviklan"]),
    ad_orders: col(["pesananiklan", "konversiiklan"]),
    visitors: col(["pengunjung", "visitors", "jumlahpengunjung"]),
  };
  if (c.shop < 0 && c.user < 0) throw new Error("Kolom Nama Toko / Username tidak ditemukan.");
  const isMonthCol = ["bulan", "month"].includes(norm(header[c.period]));
  const facts = [];
  const shops = new Map();
  let from = null;
  let to = null;
  let n = 0;
  for (const r of rows.slice(h + 1)) {
    const name = c.shop >= 0 ? String(r[c.shop] ?? "").trim() : "";
    const username = c.user >= 0 ? String(r[c.user] ?? "").trim() : "";
    if (!name && !username) continue;
    if (/^(total|grand ?total|jumlah)$/i.test(name || username)) continue;
    const raw = String(r[c.period] ?? "").trim();
    let range = null;
    const ds = datesInText(raw);
    const d = parseDate(raw);
    if (ds.length >= 2) range = [ds[0], ds.at(-1)]; // "01/10/2026 - 31/10/2026"
    else if (/^\d{4}[-/.]\d{1,2}$|^\d{1,2}[-/.]\d{4}$|^[a-z]/i.test(raw)) {
      const ym = parseMonth(raw);
      if (ym) range = monthBounds(ym);
    } else if (d) {
      // tanggal tgl-1 di kolom "Bulan" (sel tanggal Excel) = satu bulan penuh
      range = isMonthCol && d.endsWith("-01") ? monthBounds(d.slice(0, 7)) : [d, d];
    }
    if (!range) continue;
    const shop = ctx.shop({ name: name || username, username });
    shops.set(shop.id, shop);
    for (const m of ["gmv", "orders", "visitors", "ad_spend", "ad_gmv", "ad_orders"]) {
      if (c[m] < 0) continue;
      const v = parseNum(r[c[m]]);
      if (v == null) continue;
      facts.push({ shop: shop.id, ch: m.startsWith("ad_") ? "shopee_ads" : "toko", m, from: range[0], to: range[1], v });
    }
    from = !from || range[0] < from ? range[0] : from;
    to = !to || range[1] > to ? range[1] : to;
    n++;
  }
  if (!facts.length) throw new Error("Tidak ada baris rekap yang bisa dibaca (cek kolom Bulan dan angka).");
  return { facts, from, to, rows: n, shops: [...shops.values()], summary: `${shops.size} toko · ${n} baris` };
}

const IMPORTERS = { orders: importOrders, shopee_ads: importShopeeAds, meta: importMeta, rekap: importRekap };

// ---------- API publik ----------

/**
 * Impor satu file. shopHint: id toko yang sudah ada, atau { name } untuk toko baru.
 * Mengembalikan ringkasan per sheet yang dikenali.
 */
export function importFile(buf, filename, shopHint = {}) {
  const isXlsx = buf.subarray(0, 2).toString() === "PK";
  const sheets = isXlsx ? readXlsx(buf) : readCsv(buf);
  const index = loadIndex();
  let facts = loadFacts();
  const results = [];
  const skipped = [];

  for (const sheet of sheets) {
    let found = null;
    for (const det of DETECTORS) {
      const h = findHeader(sheet.rows, det.test);
      if (h >= 0) {
        found = { kind: det.kind, h };
        break;
      }
    }
    if (!found) {
      skipped.push(sheet.name);
      continue;
    }
    const ctx = {
      filename,
      shop: (detected = {}) => {
        const shop =
          resolveShop(index, { shopId: shopHint.shopId }) ??
          resolveShop(index, { name: shopHint.name }) ??
          resolveShop(index, detected) ??
          resolveShop(index, { name: shopFromFilename(filename) });
        if (!shop) throw new Error("Toko tidak terdeteksi dari file ini. Pilih toko atau isi nama toko baru sebelum upload.");
        return shop;
      },
    };
    // Rekap berisi banyak toko → abaikan pilihan toko dari form.
    if (found.kind === "rekap") ctx.shop = (detected) => resolveShop(index, detected);
    const res = IMPORTERS[found.kind](sheet.rows, found.h, ctx);

    const fileId = crypto.randomUUID().slice(0, 12);
    for (const f of res.facts) f.file = fileId;
    // fakta lama yang tumpang tindih (toko+kanal+metrik sama) digantikan
    const groups = new Map();
    for (const f of res.facts) {
      const k = `${f.shop}|${f.ch}|${f.m}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(f);
    }
    const before = facts.length;
    facts = facts.filter((old) => {
      const list = groups.get(`${old.shop}|${old.ch}|${old.m}`);
      return !list || !list.some((n) => n.from <= old.to && old.from <= n.to);
    });
    facts.push(...res.facts);
    const replaced = before - (facts.length - res.facts.length);

    if (res.campaigns?.length) writeJson(campFile(fileId), { from: res.from, to: res.to, ch: found.kind, shop: res.shops[0].id, campaigns: res.campaigns });
    const entry = {
      id: fileId,
      kind: found.kind,
      label: KIND_LABEL[found.kind],
      filename,
      sheet: sheets.length > 1 ? sheet.name : "",
      shops: res.shops.map((s) => s.id),
      from: res.from,
      to: res.to,
      rows: res.rows,
      summary: res.summary,
      uploadedAt: Date.now(),
    };
    index.files.push(entry);
    results.push({ ...entry, shopNames: res.shops.map((s) => s.name), replaced });
  }

  if (!results.length)
    throw new Error(
      `Format file tidak dikenali${skipped.length > 1 ? ` (sheet: ${skipped.join(", ")})` : ""}. Didukung: ekspor Pesanan Shopee, ekspor Iklan Shopee, CSV Meta Ads, atau tabel rekap dengan kolom Nama Toko + Bulan + Omset/Biaya Iklan.`,
    );
  writeJson(INDEX, index);
  writeJson(FACTS, facts);
  return { files: results, skippedSheets: skipped };
}

export function listImports() {
  const index = loadIndex();
  const facts = loadFacts();
  const active = new Map();
  for (const f of facts) active.set(f.file, (active.get(f.file) ?? 0) + 1);
  return {
    shops: index.shops,
    files: index.files
      .map((f) => ({ ...f, active: active.get(f.id) ?? 0, shopNames: f.shops.map((id) => index.shops.find((s) => s.id === id)?.name ?? id) }))
      .sort((a, b) => b.uploadedAt - a.uploadedAt),
  };
}

export const importShops = () =>
  loadIndex()
    .shops.map((s) => ({ ...s, platform: "shopee", source: "import" }))
    .sort((a, b) => a.name.localeCompare(b.name, "id"));

export function deleteImport(fileId) {
  const index = loadIndex();
  index.files = index.files.filter((f) => f.id !== fileId);
  const facts = loadFacts().filter((f) => f.file !== fileId);
  // toko tanpa data tersisa ikut dihapus
  const used = new Set(facts.map((f) => f.shop));
  index.shops = index.shops.filter((s) => used.has(s.id) || index.files.some((f) => f.shops.includes(s.id)));
  writeJson(INDEX, index);
  writeJson(FACTS, facts);
  fs.rmSync(campFile(fileId), { force: true });
  return { ok: true };
}

export function renameImportShop(id, name) {
  const index = loadIndex();
  const s = index.shops.find((x) => x.id === id);
  if (!s) return null;
  s.name = name;
  writeJson(INDEX, index);
  return { ...s, platform: "shopee", source: "import" };
}

const nDays = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

/**
 * Nilai harian untuk satu toko. Hari tanpa data toko → sales null; tanpa data iklan → ads null.
 * { [day]: { sales: {gmv,orders,items,cancelled,est} | null, ads: { [ch]: {expense,gmv,orders,clicks,impression,est} } | null } }
 */
export function importDaily(shopId, from, to) {
  const out = Object.fromEntries(dayRange(from, to).map((d) => [d, { sales: null, ads: null }]));
  const REV = Object.fromEntries(Object.entries(AD_FACT).map(([k, v]) => [v, k]));
  for (const f of loadFacts()) {
    if (f.shop !== shopId || f.to < from || f.from > to) continue;
    const len = nDays(f.from, f.to);
    const a = f.from < from ? from : f.from;
    const b = f.to > to ? to : f.to;
    for (let d = a; d <= b; d = addDays(d, 1)) {
      const day = out[d];
      if (f.ch === "toko") {
        day.sales ??= { gmv: 0, orders: 0, items: 0, cancelled: 0, est: false };
        day.sales[f.m] = (day.sales[f.m] ?? 0) + f.v / len;
        if (len > 1) day.sales.est = true;
      } else {
        day.ads ??= {};
        const ch = (day.ads[f.ch] ??= { impression: 0, clicks: 0, expense: 0, gmv: 0, orders: 0, itemsSold: 0, est: false, has: [] });
        ch[REV[f.m]] += f.v / len;
        if (!ch.has.includes(REV[f.m])) ch.has.push(REV[f.m]);
        if (len > 1) ch.est = true;
      }
    }
  }
  return out;
}

/** Kampanye dari file iklan yang periodenya bersinggungan dengan rentang. */
export function importCampaigns(shopId, from, to) {
  const index = loadIndex();
  const facts = loadFacts();
  const alive = new Set(facts.map((f) => f.file));
  const out = [];
  for (const f of index.files) {
    if (!f.shops.includes(shopId) || !alive.has(f.id) || f.to < from || f.from > to) continue;
    const data = readJson(campFile(f.id), null);
    if (!data) continue;
    for (const c of data.campaigns)
      out.push({ ...c, id: `${f.id}-${out.length}`, status: c.status, type: CHANNELS[data.ch === "meta" ? "meta" : "shopee_ads"], placement: c.placement || `${f.from} – ${f.to}` });
  }
  return out;
}
