import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { productIds } from "./products.js";

// Shopee counts 240 minutes from when it accepts a boost, which is later than our claim time.
export const BOOST_BUFFER = 2 * 60 * 1000;
export const BOOST_INTERVAL = 4 * 60 * 60 * 1000 + BOOST_BUFFER;
const fail = (status, message) => Object.assign(new Error(message), { status });
const initialRule = () => ({ enabled: false, itemIds: [], nextRunAt: null, lastAttemptAt: null, lastResult: null, history: [] });

export function createFileBoostWorkspace(file, writable = true) {
  let tail = Promise.resolve();
  return (fn) => {
    const work = tail.then(async () => {
      let data = { rules: {} };
      try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch (error) { if (error.code !== "ENOENT") throw fail(503, "Pengaturan naikkan produk tidak dapat dibaca."); }
      let dirty = false;
      const result = await fn({ read: () => structuredClone(data), save: (value) => { data = structuredClone(value); dirty = true; } });
      if (dirty) {
        if (!writable) throw fail(503, "Database online belum siap untuk menyimpan jadwal.");
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        const temp = `${file}.${crypto.randomBytes(6).toString("hex")}.tmp`;
        fs.writeFileSync(temp, JSON.stringify(data), { mode: 0o600 }); fs.renameSync(temp, file);
      }
      return result;
    });
    tail = work.catch(() => {});
    return work;
  };
}

export function createProductBoostService({ workspace, getShops, client, now = Date.now, scheduler = () => ({ ready: true, mode: "local", message: "Server lokal harus tetap berjalan." }) }) {
  function shops() { return getShops().filter((shop) => shop.source === "api"); }
  function shopById(id) {
    const shop = shops().find((item) => item.id === id);
    if (!shop) throw fail(404, "Pilih toko API utama yang sudah diotorisasi. Produk dari laporan atau toko contoh tidak dapat dinaikkan.");
    return shop;
  }
  async function settings(shopId) {
    const list = shops();
    if (shopId) shopById(shopId);
    const selected = shopId || list[0]?.id || null;
    const rule = await workspace((storage) => storage.read().rules[selected] || initialRule());
    return { shops: list.map(({ id, name }) => ({ id, name })), selectedShopId: selected, rule, scheduler: scheduler(), intervalHours: 4, maxItems: 5 };
  }
  async function configure({ shopId, enabled, itemIds }) {
    const shop = shopById(shopId);
    if (typeof enabled !== "boolean") throw fail(400, "Status otomatis tidak valid.");
    productIds(itemIds);
    if (enabled && !scheduler().ready) throw fail(409, scheduler().message);
    if (enabled && !itemIds.length) throw fail(400, "Pilih 1 sampai 5 produk untuk jadwal otomatis.");
    if (enabled && itemIds.length) await client.validate(shop, itemIds);
    await workspace((storage) => {
      const data = storage.read(); const rule = data.rules[shopId] || initialRule();
      if (rule.runId && now() - rule.lastAttemptAt < 120000) throw fail(409, "Proses sedang berjalan. Coba ubah pengaturan setelah selesai.");
      data.rules[shopId] = { ...rule, enabled, itemIds, nextRunAt: enabled ? Math.max(now(), rule.nextRunAt || 0) : rule.nextRunAt };
      storage.save(data);
    });
    return settings(shopId);
  }
  async function run(shopId, manual = false) {
    const shop = shopById(shopId);
    // Commit the reservation before touching Shopee. A crash must not replay a boost.
    const claim = await workspace((storage) => {
      const data = storage.read(); const rule = data.rules[shopId];
      if (!rule?.itemIds.length || (!manual && !rule.enabled)) return null;
      if (rule.nextRunAt && rule.nextRunAt > now()) {
        if (manual) throw fail(409, "Belum waktunya. Tunggu jadwal berikutnya agar produk tidak dinaikkan berulang.");
        return null;
      }
      const runId = crypto.randomUUID();
      const attempt = now();
      data.rules[shopId] = { ...rule, runId, lastAttemptAt: attempt, nextRunAt: attempt + BOOST_INTERVAL,
        lastResult: { status: "running", trigger: manual ? "manual" : "automatic", message: "Memeriksa produk dan cooldown Shopee.", at: attempt } };
      storage.save(data); return { runId, at: attempt, ids: [...rule.itemIds] };
    });
    if (!claim) return { skipped: true };
    let result; let nextRunAt = claim.at + BOOST_INTERVAL;
    try {
      await client.validate(shop, claim.ids);
      const active = await client.active(shop);
      if (active.length) {
        // Wait for existing slots, including boosts started outside this dashboard.
        nextRunAt = now() + Math.max(...active.map((item) => item.seconds)) * 1000 + BOOST_BUFFER;
        result = { status: "waiting", message: "Masih ada produk dalam cooldown Shopee. Jadwal menunggu cooldown selesai.", success: [], failed: [], active };
      } else {
        const response = await client.boost(shop, claim.ids);
        const success = claim.ids.filter((id) => response.success_list?.item_id_list?.includes(id));
        const failed = claim.ids.filter((id) => !success.includes(id)).map((id) => ({ id,
          reason: String(response.failure_list?.find((item) => item.item_id === id)?.failed_reason || "Keberhasilan belum dikonfirmasi Shopee.").slice(0,300) }));
        result = { status: success.length === claim.ids.length ? "success" : success.length ? "partial" : "failed", success, failed,
          message: `${success.length} dari ${claim.ids.length} produk dikonfirmasi berhasil oleh Shopee.` };
      }
    } catch (error) {
      result = { status: "error", message: String(error.message).slice(0,500), success: [], failed: [],
        note: "Tidak dicoba ulang sebelum 4 jam karena hasil permintaan mungkin belum diketahui." };
    }
    result.at = now();
    result.trigger = manual ? "manual" : "automatic";
    await workspace((storage) => {
      const data = storage.read(); const rule = data.rules[shopId];
      if (rule?.runId !== claim.runId) throw fail(409, "Hasil proses berbeda dari jadwal aktif.");
      data.rules[shopId] = { ...rule, runId: null, nextRunAt, lastResult: result, history: [result, ...(rule.history || [])].slice(0,10) };
      storage.save(data);
    });
    return result;
  }
  async function runDue({ limit = 2, deadline = now() + 35000 } = {}) {
    const rules = await workspace((storage) => storage.read().rules);
    const due = shops().filter((shop) => rules[shop.id]?.enabled && (rules[shop.id].nextRunAt || 0) <= now())
      .sort((a,b) => (rules[a.id].nextRunAt || 0) - (rules[b.id].nextRunAt || 0));
    const results = [];
    for (const shop of due.slice(0,limit)) {
      if (now() + 15000 > deadline) break;
      try { results.push({ shopId: shop.id, result: await run(shop.id) }); }
      catch (error) { results.push({ shopId: shop.id, error: error.message }); }
    }
    return { processed: results.length, remaining: Math.max(0,due.length-results.length), results };
  }
  return { settings, configure, run, runDue, list: (shopId, offset, status) => client.list(shopById(shopId), offset, status),
    selected: async (shopId) => { const { rule } = await settings(shopId); return client.details(shopById(shopId), rule.itemIds); } };
}
