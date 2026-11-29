import { addDays, dayRange, dayStart, today } from "./time.js";

// Data contoh (deterministik) agar dashboard bisa dicoba sebelum toko asli terhubung.

export const DEMO_SHOPS = [
  { id: "demo-fashion", platform: "shopee", name: "Demo · Fashion Store", shopId: 1001, demo: true, base: 4_200_000 },
  { id: "demo-beauty", platform: "shopee", name: "Demo · Beauty Official", shopId: 1002, demo: true, base: 2_600_000 },
  { id: "demo-home", platform: "shopee", name: "Demo · Home Living", shopId: 1003, demo: true, base: 1_500_000 },
];

function rng(seed) {
  let s = 0;
  for (const c of seed) s = (Math.imul(s, 31) + c.charCodeAt(0)) | 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5) | 0;
    return ((s >>> 0) % 10_000) / 10_000;
  };
}

function dayFactor(key) {
  const d = new Date(`${key}T00:00:00Z`);
  const dom = d.getUTCDate();
  const mon = d.getUTCMonth() + 1;
  let f = 1;
  if (dom === mon) f *= 3.2; // tanggal kembar (11.11, 12.12, ...)
  if (dom === 25) f *= 1.6; // payday
  if ([0, 6].includes(d.getUTCDay())) f *= 1.15;
  return f;
}

export function demoSales(shop, daysBack = 365) {
  const to = today();
  const days = {};
  const nowMs = Date.now();
  for (const [i, d] of dayRange(addDays(to, -(daysBack - 1)), to).entries()) {
    const r = rng(`${shop.id}:${d}`);
    const trend = 0.7 + (0.3 * i) / daysBack;
    let gmv = shop.base * trend * dayFactor(d) * (0.75 + r() * 0.5);
    if (d === to) gmv *= Math.min(1, (nowMs - dayStart(d)) / 86_400_000);
    const aov = 85_000 + r() * 60_000;
    const orders = Math.round(gmv / aov);
    days[d] = { orders, gmv: Math.round(orders * aov), items: Math.round(orders * (1.2 + r() * 0.6)), cancelled: Math.round(orders * 0.03 * r()) };
  }
  return { days, syncing: false, progress: null, error: null };
}

export function demoPromotions(shop) {
  const r = rng(shop.id);
  const t = Date.now();
  const H = 3_600_000;
  const D = 24 * H;
  const items = [
    { type: "Diskon", status: "ongoing", name: "Diskon Akhir Pekan", start: t - 2 * D, end: t + 3 * D, detail: "" },
    { type: "Voucher", status: "ongoing", name: "Voucher Toko (HEMAT20)", start: t - 5 * D, end: t + 10 * D, detail: `20% · terpakai ${Math.round(r() * 300)}/500` },
    { type: "Paket Diskon", status: "ongoing", name: "Beli 3 Lebih Hemat", start: t - 12 * D, end: t + 18 * D, detail: "" },
    { type: "Flash Sale Toko", status: "upcoming", name: "Flash Sale 12.12", start: t + 6 * H, end: t + 9 * H, detail: "12 produk aktif" },
    { type: "Voucher", status: "upcoming", name: "Voucher Payday (PAYDAY25)", start: t + 4 * D, end: t + 7 * D, detail: "Rp25.000" },
  ];
  if (shop.id === "demo-beauty")
    items.push({ type: "Kombo Hemat / Hadiah", status: "ongoing", name: "Gratis Pouch Min. Belanja 150rb", start: t - D, end: t + 20 * D, detail: "Hadiah gratis" });
  return { items: items.map((x, i) => ({ id: i + 1, ...x })), errors: [] };
}

export function demoAds(shop, from, to) {
  const days = {};
  for (const d of dayRange(from, to)) {
    const r = rng(`ads:${shop.id}:${d}`);
    const expense = Math.round(shop.base * 0.08 * dayFactor(d) * (0.6 + r() * 0.8));
    const clicks = Math.round(expense / (700 + r() * 600));
    const impression = Math.round(clicks * (25 + r() * 25));
    const roas = 4 + r() * 6;
    const gmv = Math.round(expense * roas);
    days[d] = { impression, clicks, expense, gmv, orders: Math.round(gmv / 110_000), itemsSold: Math.round(gmv / 90_000) };
  }
  const total = Object.values(days).reduce((a, x) => {
    for (const k in x) a[k] = (a[k] ?? 0) + x[k];
    return a;
  }, {});
  const split = [0.45, 0.3, 0.15, 0.1];
  const names = ["Iklan Produk Terlaris", "Iklan Toko", "Iklan Pencarian - Kata Kunci", "GMV Max Otomatis"];
  const campaigns = names.map((name, i) => {
    const r = rng(`camp:${shop.id}:${i}`);
    const f = split[i] * (0.7 + r() * 0.6);
    const c = { id: shop.shopId * 100 + i, name, status: i === 3 ? "paused" : "ongoing", type: i === 1 ? "auto" : "manual", placement: i === 2 ? "search" : "all", budget: Math.round(shop.base * 0.05) };
    for (const k of Object.keys(total)) c[k] = Math.round(total[k] * f);
    return c;
  });
  return { days, campaigns, balance: Math.round(shop.base * 0.6), errors: [] };
}
