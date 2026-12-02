import path from "node:path";
import { config, readJson, writeJson } from "./config.js";
import { call } from "./shopee.js";
import { onlineShopStore } from "./online-shops.js";
import { addDays, dayKey, dayRange, dayEnd, dayStart, today } from "./time.js";

// Penjualan harian per toko, disimpan di cache supaya riwayat 1 tahun tidak diambil ulang.
// Order dihitung sebagai penjualan kecuali UNPAID / CANCELLED / IN_CANCEL.

const EXCLUDED = new Set(["UNPAID", "CANCELLED", "IN_CANCEL"]);
const MAX_WINDOW_DAYS = 15; // batas time range get_order_list
const RECENT_TTL_MS = 10 * 60_000; // hari-hari terakhir diperbarui tiap 10 menit
const SETTLE_DAYS = 14; // setelah 14 hari, status order dianggap final

const cacheFile = (shop) => path.join(config.cacheDir, shop.id, "sales.json");
async function loadCache(shop) {
  const store = await onlineShopStore();
  return store ? store.loadSales(shop.shopId) : readJson(cacheFile(shop), { days: {} });
}
async function saveDays(shop, days) {
  const store = await onlineShopStore();
  if (store) return store.saveSalesDays(shop.shopId, days);
  const latest = readJson(cacheFile(shop), { days: {} });
  Object.assign(latest.days, days);
  writeJson(cacheFile(shop), latest);
}

function isFresh(key, entry) {
  if (!entry) return false;
  const settledAt = dayEnd(key) + SETTLE_DAYS * 86_400_000;
  if (entry.fetchedAt > settledAt) return true;
  return Date.now() - entry.fetchedAt < RECENT_TTL_MS;
}

/** Kelompokkan hari yang perlu diambil menjadi jendela maksimal 15 hari. */
function windows(days) {
  const out = [];
  let cur = null;
  for (const d of days) {
    if (cur && addDays(cur.to, 1) === d && cur.len < MAX_WINDOW_DAYS) {
      cur.to = d;
      cur.len++;
    } else {
      cur = { from: d, to: d, len: 1 };
      out.push(cur);
    }
  }
  return out;
}

async function listOrderSns(shop, from, to) {
  const sns = [];
  let cursor = "";
  do {
    const r = await call(shop, "GET", "/api/v2/order/get_order_list", {
      time_range_field: "create_time",
      time_from: Math.floor(dayStart(from) / 1000),
      time_to: Math.floor(dayEnd(to) / 1000),
      page_size: 100,
      cursor,
      response_optional_fields: "order_status",
    });
    for (const o of r.order_list ?? []) sns.push(o.order_sn);
    cursor = r.more ? r.next_cursor : "";
  } while (cursor);
  return sns;
}

async function fetchWindow(shop, w) {
  const agg = Object.fromEntries(
    dayRange(w.from, w.to).map((d) => [d, { orders: 0, gmv: 0, items: 0, cancelled: 0 }]),
  );
  const sns = await listOrderSns(shop, w.from, w.to);
  for (let i = 0; i < sns.length; i += 50) {
    const r = await call(shop, "GET", "/api/v2/order/get_order_detail", {
      order_sn_list: sns.slice(i, i + 50),
      response_optional_fields: "total_amount,item_list,order_status",
    });
    for (const o of r.order_list ?? []) {
      const day = agg[dayKey(o.create_time * 1000)];
      if (!day) continue;
      if (EXCLUDED.has(o.order_status)) {
        if (o.order_status !== "UNPAID") day.cancelled++;
        continue;
      }
      day.orders++;
      day.gmv += Number(o.total_amount ?? 0);
      day.items += (o.item_list ?? []).reduce((n, it) => n + Number(it.model_quantity_purchased ?? 0), 0);
    }
  }
  return agg;
}

// Satu sinkronisasi per toko pada satu waktu.
const jobs = new Map();
const progress = new Map();

function startSync(shop, days) {
  if (jobs.has(shop.id)) return jobs.get(shop.id);
  const job = (async () => {
    const cache = await loadCache(shop);
    // Hari terbaru dulu, supaya angka "hari ini" dan "7 hari" cepat muncul.
    let ws = windows(days.filter((d) => !isFresh(d, cache.days[d])).sort()).reverse();
    if (config.serverless) ws = days.filter((d) => !isFresh(d, cache.days[d])).sort().reverse().slice(0, 3).map((day) => ({ from: day, to: day, len: 1 }));
    const total = ws.reduce((n, w) => n + w.len, 0);
    let done = 0;
    progress.set(shop.id, { done, total, error: null });
    for (const w of ws) {
      try {
        const agg = await fetchWindow(shop, w);
        const fetchedAt = Date.now();
        await saveDays(shop, Object.fromEntries(Object.entries(agg).map(([day, value]) => [day, { ...value, fetchedAt }])));
      } catch (e) {
        if (e.code === "sync_deferred") { progress.set(shop.id, { done, total, error: null }); return; }
        progress.set(shop.id, { done, total, error: e.message });
        throw e;
      }
      done += w.len;
      progress.set(shop.id, { done, total, error: null });
    }
  })().finally(() => jobs.delete(shop.id));
  job.catch(() => {});
  jobs.set(shop.id, job);
  return job;
}

/**
 * Data harian `daysBack` hari terakhir. Menunggu sinkronisasi maksimal `waitMs`,
 * lalu mengembalikan apa yang sudah ada beserta status sinkronisasinya.
 */
export async function getDailySales(shop, daysBack = 365, waitMs = 8000) {
  const to = today();
  const days = dayRange(addDays(to, -(daysBack - 1)), to);
  const job = startSync(shop, days);
  if (config.serverless) await job.catch(() => {});
  else await Promise.race([job.catch(() => {}), new Promise((r) => setTimeout(r, waitMs))]);
  const cache = await loadCache(shop);
  const p = progress.get(shop.id);
  const remaining = days.filter((day) => !isFresh(day, cache.days[day])).length;
  return {
    days: Object.fromEntries(days.map((d) => [d, cache.days[d] ?? null])),
    syncing: jobs.has(shop.id) || (config.serverless && remaining > 0 && !p?.error),
    progress: config.serverless ? { done: days.length - remaining, total: days.length, error: p?.error ?? null } : p ?? null,
    error: p?.error ?? null,
  };
}

/** Hapus cache hari-hari terakhir agar diambil ulang. */
export async function invalidateRecent(shop, n = 2) {
  const store = await onlineShopStore();
  if (store) return store.invalidateSales(shop.shopId, Array.from({ length: n }, (_, i) => addDays(today(), -i)));
  const cache = readJson(cacheFile(shop), { days: {} });
  for (let i = 0; i < n; i++) delete cache.days[addDays(today(), -i)];
  writeJson(cacheFile(shop), cache);
}
