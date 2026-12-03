import { config, hasCredentials } from "./config.js";
import { listShopeeShops } from "./shopee.js";
import { getDailySales } from "./sales.js";
import { getAds } from "./ads.js";
import { integrations } from "./integration-store.js";
import { importCampaigns, importDaily, importShops } from "./imports.js";
import { DEMO_SHOPS, demoAds, demoSales } from "./demo.js";
import { addDays, dayRange, today } from "./time.js";

// Satu pintu untuk data harian per toko, apa pun sumbernya:
//   api    → Shopee Open Platform (toko terhubung)
//   import → file laporan yang di-upload
//   demo   → data contoh (jika belum ada keduanya)

export function allShops() {
  const api = hasCredentials() ? listShopeeShops().map((s) => ({ ...s, source: "api" })) : [];
  const imp = importShops().filter((s) => !api.some((a) => a.name.toLowerCase() === s.name.toLowerCase()));
  const real = [...api, ...imp];
  const demo = config.forceDemo || (real.length === 0 && !(config.serverless && config.onlineShopsEnabled));
  return { demo, shops: demo ? DEMO_SHOPS.map((s) => ({ ...s, source: "demo" })) : real };
}

const nDays = (from, to) => dayRange(from, to).length;

/**
 * { days: { [day]: { sales: {gmv,orders,items,cancelled,visitors?,est}|null, ads: {[ch]: metrics}|null } },
 *   syncing, progress, error }
 */
export async function shopDaily(shop, from, to, { wantSales = true, wantAds = true, wantCampaigns = true, wantBalance = true, waitMs } = {}) {
  const days = Object.fromEntries(dayRange(from, to).map((d) => [d, { sales: null, ads: null }]));
  const meta = { syncing: false, progress: null, error: null, adErrors: [] };

  if (shop.source === "import") {
    return { days: importDaily(shop.id, from, to), ...meta };
  }

  const tasks = [];
  if (wantSales) tasks.push((async () => {
    const back = nDays(from, today());
    const s = shop.source === "demo" ? demoSales(shop, Math.min(back, 400)) : await getDailySales(shop, Math.min(back, 365), waitMs);
    for (const [d, v] of Object.entries(s.days)) if (days[d] && v) days[d].sales = v;
    Object.assign(meta, { syncing: s.syncing, progress: s.progress, error: s.error });
  })());
  if (wantAds) tasks.push((async () => {
    const end = to > today() ? today() : to;
    if (from <= end) {
      const adsClient = shop.source === "api" ? await integrations.adsClient(shop) : null;
      const a = shop.source === "demo" ? demoAds(shop, from, end) : await getAds(shop, from, end, { wantCampaigns, wantBalance, callApi: adsClient || undefined });
      meta.adsSource = adsClient ? "Ads Monitoring" : shop.source === "demo" ? "Demo" : "API toko utama";
      for (const [d, v] of Object.entries(a.days ?? {})) if (days[d]) days[d].ads = { shopee_ads: v };
      meta.adErrors = a.errors ?? [];
      meta.campaigns = a.campaigns;
      meta.balance = a.balance;
    }
  })());
  await Promise.all(tasks);
  return { days, ...meta };
}

export const shopCampaigns = (shop, from, to) => (shop.source === "import" ? importCampaigns(shop.id, from, to) : null);

/** Gabungkan semua kanal iklan dalam satu hari. */
export function sumAds(ads) {
  if (!ads) return null;
  // clickSpend = biaya dari kanal yang punya data klik (agar CPC tidak menyesatkan).
  const out = { impression: 0, clicks: 0, expense: 0, gmv: 0, orders: 0, itemsSold: 0, clickSpend: 0, est: false, partial: false };
  for (const v of Object.values(ads)) {
    for (const k of ["impression", "clicks", "expense", "gmv", "orders", "itemsSold"]) out[k] += v[k] || 0;
    const hasClicks = !v.has || v.has.includes("clicks");
    if (hasClicks) out.clickSpend += v.expense || 0;
    if (v.has && !(v.has.includes("clicks") && v.has.includes("orders"))) out.partial = true;
    if (v.est) out.est = true;
  }
  return out;
}

export { addDays };
