import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const error = (status, message) => Object.assign(new Error(message), { status });
const defaults = () => ({ dailyLimit: 1000, commission: "", productIds: [], message: "" });

export function createAffiliateStore({ file, getShops, today, writable = true, storage = null }) {
  function read() {
    if (storage) return storage.read();
    try { return JSON.parse(fs.readFileSync(file, "utf8")); }
    catch (e) {
      if (e.code === "ENOENT") return { shops: {} };
      throw error(503, "Data affiliate belum dapat dibaca. Hubungi pengelola dashboard.");
    }
  }
  function save(data) {
    if (!writable) throw error(503, "Penyimpanan affiliate online belum diaktifkan. Gunakan dashboard lokal.");
    if (storage) return storage.save(data);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  const shops = () => getShops().filter((shop) => shop.source !== "demo");
  function bucket(data, shopId) {
    if (!shops().some((shop) => shop.id === shopId)) throw error(400, "Pilih toko yang sudah terdaftar dari laporan atau API.");
    return data.shops[shopId] ??= { settings: defaults(), candidates: [], queue: [] };
  }
  function pendingToday(shop) {
    return shop.queue.filter((entry) => entry.day === today() && entry.status === "queued");
  }
  function summary(shop) {
    return { candidates: shop.candidates.length, available: shop.candidates.filter((entry) => entry.status === "new").length,
      reservedToday: pendingToday(shop).length, pending: shop.queue.filter((entry) => entry.status === "queued").length,
      dailyLimit: shop.settings.dailyLimit };
  }
  return {
    list(shopId) {
      const data = read();
      const availableShops = shops();
      const selected = shopId || availableShops[0]?.id;
      const shop = selected ? bucket(data, selected) : { settings: defaults(), candidates: [], queue: [] };
      return { day: today(), writable, sendingEnabled: false, quotaVerified: false, selectedShopId: selected ?? "",
        shops: availableShops.map((s) => ({ id: s.id, name: s.name, amsAuthorized: Boolean(s.amsAuthorized), ...summary(bucket(data, s.id)) })),
        settings: shop.settings, candidates: shop.candidates, queue: shop.queue.filter((entry) => entry.status === "queued"), summary: summary(shop) };
    },
    add({ shopId, usernames }) {
      if (typeof usernames !== "string" || usernames.length > 90_000) throw error(400, "Masukkan daftar username maksimal 90.000 karakter.");
      const rows = usernames.split(/[\n,;]+/).map((name) => name.trim().replace(/^@/, "").toLowerCase()).filter(Boolean);
      if (!rows.length || rows.length > 5000) throw error(400, "Masukkan 1 sampai 5.000 username per penambahan.");
      if (rows.some((name) => !/^[a-z0-9_.-]{2,64}$/.test(name))) throw error(400, "Username harus 2 sampai 64 karakter berupa huruf, angka, titik, tanda hubung, atau garis bawah. Masukkan username, bukan URL profil.");
      const data = read();
      const shop = bucket(data, shopId);
      const known = new Set(shop.candidates.map((candidate) => candidate.username));
      const additions = [...new Set(rows)].filter((name) => !known.has(name));
      if (shop.candidates.length + additions.length > 50_000) throw error(400, "Batas penyimpanan lokal adalah 50.000 kandidat per toko.");
      for (const username of additions) shop.candidates.push({ id: crypto.randomUUID(), username, status: "new", createdAt: new Date().toISOString() });
      save(data);
      return { added: additions.length, duplicates: rows.length - additions.length };
    },
    configure({ shopId, dailyLimit, commission, productIds, message }) {
      const limit = Number(dailyLimit);
      const rate = Number(commission);
      const ids = Array.isArray(productIds) ? [...new Set(productIds.map(String))] : [];
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw error(400, "Target harian harus antara 1 dan 1.000 per toko.");
      if (!Number.isFinite(rate) || rate <= 0 || rate > 100) throw error(400, "Isi komisi lebih dari 0 sampai 100 persen. Sesuaikan dengan program AMS toko.");
      if (!ids.length || ids.length > 20 || ids.some((id) => !/^\d{1,30}$/.test(id))) throw error(400, "Masukkan 1 sampai 20 ID produk berupa angka, dipisahkan koma.");
      if (typeof message !== "string" || !message.trim() || message.length > 1000) throw error(400, "Isi pesan undangan maksimal 1.000 karakter.");
      const data = read();
      const shop = bucket(data, shopId);
      if (pendingToday(shop).length > limit) throw error(409, "Batalkan sebagian antrean hari ini sebelum menurunkan target di bawah jumlah yang sudah disiapkan.");
      shop.settings = { dailyLimit: limit, commission: rate, productIds: ids, message: message.trim() };
      save(data);
      return { ok: true };
    },
    prepare({ shopId }) {
      const data = read();
      const shop = bucket(data, shopId);
      if (!shop.settings.productIds.length || !shop.settings.commission || !shop.settings.message) throw error(400, "Simpan produk, komisi dan pesan undangan sebelum menyiapkan antrean.");
      const remaining = Math.max(0, shop.settings.dailyLimit - pendingToday(shop).length);
      const ready = shop.candidates.filter((candidate) => candidate.status === "new").slice(0, remaining);
      for (const candidate of ready) {
        candidate.status = "queued";
        shop.queue.push({ id: crypto.randomUUID(), candidateId: candidate.id, username: candidate.username, day: today(),
          status: "queued", createdAt: new Date().toISOString(), campaign: structuredClone(shop.settings) });
      }
      save(data);
      return { prepared: ready.length, reservedToday: pendingToday(shop).length, sendingEnabled: false };
    },
    candidate({ shopId, id, status }) {
      if (!["new", "excluded"].includes(status)) throw error(400, "Status kandidat tidak valid.");
      const data = read();
      const candidate = bucket(data, shopId).candidates.find((entry) => entry.id === id);
      if (!candidate) throw error(404, "Kandidat tidak ditemukan.");
      if (candidate.status === "queued") throw error(409, "Batalkan antrean kandidat ini terlebih dahulu.");
      candidate.status = status;
      save(data);
      return { ok: true };
    },
    cancel({ shopId, id }) {
      const data = read();
      const shop = bucket(data, shopId);
      const entry = shop.queue.find((item) => item.id === id && item.status === "queued");
      if (!entry) throw error(404, "Antrean tidak ditemukan atau sudah dibatalkan.");
      entry.status = "cancelled";
      const candidate = shop.candidates.find((item) => item.id === entry.candidateId);
      if (candidate) candidate.status = "new";
      save(data);
      return { ok: true };
    },
    csv(shopId) {
      const result = this.list(shopId);
      const cell = (value) => {
        let text = String(value ?? "");
        if (/^\s*[=+\-@]|^[\t\r]/.test(text)) text = "'" + text;
        return `"${text.replaceAll('"', '""')}"`;
      };
      const rows = [["Username", "Tanggal antrean", "ID produk", "Komisi persen", "Pesan", "Status"],
        ...result.queue.map((entry) => [entry.username, entry.day, entry.campaign.productIds.join(","), entry.campaign.commission, entry.campaign.message, "Antrean belum dikirim"])];
      return "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n");
    },
  };
}
