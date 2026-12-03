import { call } from "./shopee.js";
import { addDays, dayRange, fromAdsDate, toAdsDate } from "./time.js";

// Iklan Shopee (Ads API): performa harian seluruh iklan CPC, saldo, dan per kampanye.

const CHUNK_DAYS = 30; // batas rentang tanggal per panggilan

function chunks(from, to) {
  const out = [];
  for (let s = from; s <= to; s = addDays(s, CHUNK_DAYS)) {
    const e = addDays(s, CHUNK_DAYS - 1);
    out.push([s, e < to ? e : to]);
  }
  return out;
}

const num = (v) => Number(v ?? 0) || 0;

function metrics(m) {
  return {
    impression: num(m.impression),
    clicks: num(m.clicks),
    expense: num(m.expense),
    gmv: num(m.broad_gmv ?? m.direct_gmv),
    orders: num(m.broad_order ?? m.direct_order),
    itemsSold: num(m.broad_item_sold ?? m.direct_item_sold),
  };
}

async function daily(shop, from, to, call) {
  const byDay = Object.fromEntries(
    dayRange(from, to).map((d) => [d, { impression: 0, clicks: 0, expense: 0, gmv: 0, orders: 0, itemsSold: 0 }]),
  );
  for (const [s, e] of chunks(from, to)) {
    const r = await call(shop, "GET", "/api/v2/ads/get_all_cpc_ads_daily_performance", {
      start_date: toAdsDate(s),
      end_date: toAdsDate(e),
    });
    const rows = Array.isArray(r) ? r : (r.data_list ?? r.list ?? []);
    for (const row of rows) {
      const d = fromAdsDate(row.date);
      if (byDay[d]) byDay[d] = metrics(row);
    }
  }
  return byDay;
}

async function campaigns(shop, from, to, call) {
  const ids = [];
  for (let offset = 0; offset < 50000; offset += 5000) {
    const r = await call(shop, "GET", "/api/v2/ads/get_product_level_campaign_id_list", {
      ad_type: "all",
      offset,
      limit: 5000,
    });
    for (const c of r.campaign_list ?? []) ids.push(c.campaign_id);
    if (!r.has_next_page) break;
  }
  if (!ids.length) return [];

  const info = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const r = await call(shop, "GET", "/api/v2/ads/get_product_level_campaign_setting_info", {
      campaign_id_list: ids.slice(i, i + 100),
      info_type_list: "1",
    });
    for (const c of r.campaign_list ?? []) info.set(c.campaign_id, c.common_info ?? {});
  }

  const perf = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    for (const [s, e] of chunks(from, to)) {
      const r = await call(shop, "GET", "/api/v2/ads/get_product_campaign_daily_performance", {
        start_date: toAdsDate(s),
        end_date: toAdsDate(e),
        campaign_id_list: ids.slice(i, i + 100),
      });
      const groups = Array.isArray(r) ? r : [r];
      for (const g of groups)
        for (const c of g.campaign_list ?? []) {
          const acc = perf.get(c.campaign_id) ?? { impression: 0, clicks: 0, expense: 0, gmv: 0, orders: 0, itemsSold: 0, name: c.ad_name };
          for (const m of c.metrics_list ?? []) {
            const x = metrics(m);
            for (const k of Object.keys(x)) acc[k] += x[k];
          }
          perf.set(c.campaign_id, acc);
        }
    }
  }

  return ids.map((id) => {
    const ci = info.get(id) ?? {};
    const p = perf.get(id) ?? { impression: 0, clicks: 0, expense: 0, gmv: 0, orders: 0, itemsSold: 0 };
    return {
      id,
      name: ci.ad_name ?? p.name ?? `Kampanye ${id}`,
      status: ci.campaign_status ?? "",
      type: ci.ad_type ?? "",
      placement: ci.campaign_placement ?? "",
      budget: num(ci.campaign_budget),
      ...p,
    };
  });
}

export async function getAds(shop, from, to, { wantCampaigns = true, wantBalance = true, callApi = call } = {}) {
  const errors = [];
  const safe = (label, p) =>
    p.catch((e) => {
      errors.push({ source: label, message: e.message });
      return null;
    });
  const [days, camps, bal] = await Promise.all([
    safe("Performa harian", daily(shop, from, to, callApi)),
    wantCampaigns ? safe("Kampanye", campaigns(shop, from, to, callApi)) : null,
    wantBalance ? safe("Saldo iklan", callApi(shop, "GET", "/api/v2/ads/get_total_balance")) : null,
  ]);
  return {
    days: days ?? {},
    campaigns: (camps ?? []).filter((c) => c.expense > 0 || c.impression > 0 || /ongoing/i.test(c.status)),
    balance: bal ? num(bal.total_balance) : null,
    errors,
  };
}
