import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const fail = (status, message) => Object.assign(new Error(message), { status });
const freshRules = () => ({ enabled: false, targetRoas: 9, dailyBudget: null, minSpend: 0, days: 7 });

export function validateAdsRules(input) {
  const targetRoas = Number(input.targetRoas);
  const dailyBudget = input.dailyBudget == null || input.dailyBudget === "" ? null : Number(input.dailyBudget);
  const minSpend = input.minSpend == null || input.minSpend === "" ? 0 : Number(input.minSpend);
  const days = Number(input.days);
  if (!Number.isFinite(targetRoas) || targetRoas <= 0 || targetRoas > 1000) throw fail(400, "Isi target ROAS lebih dari 0 sampai 1.000.");
  if (dailyBudget !== null && (!Number.isFinite(dailyBudget) || dailyBudget <= 0 || dailyBudget > 1e12)) throw fail(400, "Isi batas peringatan biaya yang valid atau kosongkan untuk tanpa batas.");
  if (!Number.isFinite(minSpend) || minSpend < 0 || minSpend > 1e12) throw fail(400, "Minimum biaya evaluasi tidak boleh negatif.");
  if (![7, 14, 30].includes(days)) throw fail(400, "Pilih periode evaluasi 7, 14, atau 30 hari penuh.");
  if (typeof input.enabled !== "boolean") throw fail(400, "Status evaluasi otomatis tidak valid.");
  return { enabled: input.enabled, targetRoas, dailyBudget, minSpend, days };
}

export function evaluateAds({ shop, rules, days, dayKeys, todayKey, errors = [] }) {
  const checks = [];
  const notice = (code, severity, finding, action, evidence = {}) => checks.push({ code, severity, finding, action, evidence });
  let expense = 0;
  let revenue = 0;
  let completeDays = 0;
  let estimated = false;
  for (const day of dayKeys) {
    const ads = days[day]?.ads?.shopee_ads;
    if (!ads) continue;
    if (ads.est) estimated = true;
    if (ads.has && (!ads.has.includes("expense") || !ads.has.includes("gmv"))) continue;
    if (![ads.expense, ads.gmv].every((value) => Number.isFinite(value) && value >= 0)) continue;
    expense += ads.expense;
    revenue += ads.gmv;
    completeDays++;
  }
  const daily = days[todayKey]?.ads?.shopee_ads;
  const performanceFailed = errors.some((error) => /performa|semua/i.test(error.source ?? ""));
  const complete = completeDays === dayKeys.length && !estimated && !performanceFailed;
  const roas = complete && expense > 0 ? revenue / expense : null;
  if (shop.source === "demo") notice("demo", "info", "Data contoh digunakan untuk simulasi aturan.", "Hubungkan toko atau unggah laporan asli sebelum mengambil keputusan.");
  if (!complete) {
    notice("data_incomplete", "info", estimated ? "Data iklan dibagi rata dari laporan berperiode." : "Data biaya dan omzet iklan belum lengkap pada seluruh hari evaluasi.", "Lengkapi data harian Shopee Ads. Rekomendasi perubahan ditahan.", { completeDays, requiredDays: dayKeys.length, estimated, performanceFailed });
  } else if (expense === 0) {
    notice("no_spend", "info", "Tidak ada biaya Shopee Ads pada periode evaluasi.", "Belum ada dasar untuk menilai ROAS atau menyiapkan perubahan kampanye.");
  } else if (expense < rules.minSpend) {
    notice("minimum_spend", "info", "Biaya selama periode evaluasi belum mencapai minimum yang Anda tetapkan.", "Kumpulkan data tambahan sebelum mengevaluasi perubahan iklan.", { expense, minimum: rules.minSpend });
  } else if (roas < rules.targetRoas) {
    notice("roas_below_target", "review", "ROAS periode evaluasi berada di bawah target Anda.", "Tinjau produk, penawaran dan kampanye yang menyerap biaya. Periksa atribusi sebelum memutuskan perubahan anggaran atau jeda.", { expense, revenue, roas, targetRoas: rules.targetRoas });
  } else {
    notice("roas_on_target", "info", "ROAS periode evaluasi mencapai target Anda.", "Pertahankan pemantauan. Kenaikan anggaran memerlukan evaluasi kapasitas dan persetujuan Anda.", { expense, revenue, roas, targetRoas: rules.targetRoas });
  }
  const todayKnown = shop.source === "api" && !performanceFailed && daily && !daily.est &&
    (!daily.has || daily.has.includes("expense")) && Number.isFinite(daily.expense);
  if (rules.dailyBudget == null) notice("no_daily_limit", "info", "Tidak ada batas biaya harian dari aturan dashboard.", "Anggaran kampanye tetap mengikuti pengaturan di Shopee.");
  else if (todayKnown && daily.expense >= rules.dailyBudget) {
    notice("daily_limit", "review", "Biaya Shopee Ads hari ini mencapai batas yang Anda tetapkan.", "Periksa pengaturan anggaran di Seller Centre. Dashboard ini tidak menghentikan kampanye atau menegakkan batas belanja.", { expense: daily.expense, dailyBudget: rules.dailyBudget });
  } else if (!todayKnown) {
    notice("today_unavailable", "info", "Biaya API hari ini belum tersedia untuk memantau batas harian.", "Gunakan data API toko yang terhubung untuk memantau pengeluaran hari ini.");
  }
  return { shopId: shop.id, source: shop.source, complete, completeDays, expense: complete ? expense : null,
    revenue: complete ? revenue : null, roas, todayExpense: todayKnown ? daily.expense : null, checks, executionEnabled: false };
}

export function createAdsReviewService({ file, getShops, getDaily, today, addDays, writable = true, now = () => Date.now(), storage = null }) {
  let running = null;
  function read() {
    if (storage) return storage.read();
    try { return JSON.parse(fs.readFileSync(file, "utf8")); }
    catch (error) { if (error.code === "ENOENT") return { rules: {}, reports: {}, decisions: {} }; throw fail(503, "Aturan evaluasi iklan tidak dapat dibaca."); }
  }
  function save(data) {
    if (!writable) throw fail(503, "Penyimpanan aturan online belum aktif. Gunakan dashboard lokal.");
    if (storage) return storage.save(data);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = `${file}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(temp, file);
  }
  function shopById(id) {
    const shop = getShops().find((shop) => shop.id === id && shop.source !== "demo");
    if (!shop) throw fail(400, "Pilih toko dari laporan atau API untuk menyimpan aturan evaluasi.");
    return shop;
  }
  async function review(id) {
    const shop = shopById(id);
    const data = read();
    const rules = data.rules[id];
    if (!rules) throw fail(400, "Simpan target dan batas biaya toko terlebih dahulu.");
    const todayKey = today();
    const dayKeys = Array.from({ length: rules.days }, (_, index) => addDays(todayKey, index - rules.days));
    let performance;
    try { performance = await getDaily(shop, dayKeys[0], dayKeys.at(-1)); }
    catch (error) { performance = { days: {}, adErrors: [{ source: "semua", message: error.message }] }; }
    if (rules.dailyBudget != null) {
      let current;
      try { current = await getDaily(shop, todayKey, todayKey); } catch { current = { days: {} }; }
      performance = { ...performance, days: { ...performance.days, [todayKey]: current.days[todayKey] } };
    }
    const result = evaluateAds({ shop, rules, days: performance.days, dayKeys, todayKey, errors: performance.adErrors });
    const proposals = [];
    if (result.complete && shop.source === "api" && !performance.adErrors?.some((error) => /kampanye|semua/i.test(error.source ?? ""))) {
      for (const campaign of performance.campaigns ?? []) {
        if (campaign.id == null || String(campaign.status).toLowerCase() !== "ongoing" || campaign.expense <= 0 || campaign.expense < rules.minSpend || ![campaign.expense, campaign.gmv].every((value) => Number.isFinite(value) && value >= 0)) continue;
        const roas = campaign.gmv / campaign.expense;
        if (roas >= rules.targetRoas) continue;
        const change = { shopId: id, campaignId: campaign.id, campaignName: campaign.name, action: "pause_campaign", before: "ongoing", after: "paused",
          expense: campaign.expense, revenue: campaign.gmv, roas, targetRoas: rules.targetRoas, from: dayKeys[0], to: dayKeys.at(-1) };
        proposals.push({ ...change, id: crypto.createHash("sha256").update(JSON.stringify({ change, rules })).digest("hex").slice(0, 32) });
      }
    }
    const report = { ...result, currency: shop.currency || "IDR", proposals, from: dayKeys[0], to: dayKeys.at(-1), evaluatedAt: new Date(now()).toISOString(), rules: structuredClone(rules) };
    const latest = read();
    if (JSON.stringify(latest.rules[id]) !== JSON.stringify(rules)) return null;
    latest.reports[id] = report;
    save(latest);
    return report;
  }
  return {
    list(shopId) {
      const data = read();
      const shops = getShops().filter((shop) => shop.source !== "demo");
      const selected = shopId || shops[0]?.id || "";
      if (selected) shopById(selected);
      const report = data.reports[selected];
      return { writable, selectedShopId: selected, shops: shops.map(({ id, name }) => ({ id, name })),
        currency: shops.find((shop) => shop.id === selected)?.currency || "IDR",
        configured: Boolean(data.rules[selected]), rules: data.rules[selected] ?? freshRules(), report: report ? { ...report, proposals: (report.proposals ?? []).map((proposal) => ({ ...proposal, decision: data.decisions?.[proposal.id] ?? null })) } : null,
        running: Boolean(running), executionEnabled: false, intervalMinutes: 60 };
    },
    configure({ shopId, ...input }) {
      shopById(shopId);
      const rules = validateAdsRules(input);
      const data = read();
      data.rules[shopId] = rules;
      delete data.reports[shopId];
      save(data);
      return { ok: true };
    },
    decide({ shopId, proposalId, decision }, actor) {
      shopById(shopId);
      if (!["approved", "rejected"].includes(decision)) throw fail(400, "Pilihan persetujuan tidak valid.");
      const data = read();
      const report = data.reports[shopId];
      if (!report || !report.proposals?.some((proposal) => proposal.id === proposalId)) throw fail(404, "Rencana perubahan tidak ditemukan. Evaluasi ulang toko.");
      if (now() - Date.parse(report.evaluatedAt) >= 60 * 60_000) throw fail(409, "Hasil evaluasi berusia lebih dari satu jam. Evaluasi ulang sebelum menyetujui rencana.");
      if (JSON.stringify(data.rules[shopId]) !== JSON.stringify(report.rules)) throw fail(409, "Aturan telah berubah. Evaluasi ulang terlebih dahulu.");
      data.decisions ??= {};
      if (data.decisions[proposalId]) throw fail(409, "Keputusan untuk rencana ini sudah tercatat.");
      data.decisions[proposalId] = { decision, actor, at: new Date(now()).toISOString(), applied: false };
      save(data);
      return { ok: true, applied: false };
    },
    async run(shopId) {
      if (running) throw fail(409, "Evaluasi iklan masih berjalan. Coba lagi setelah selesai.");
      if (!writable) throw fail(503, "Penyimpanan evaluasi online belum aktif.");
      running = review(shopId);
      try { return await running; } finally { running = null; }
    },
    async runDue() {
      if (running || !writable) return;
      const data = read();
      const known = new Set(getShops().filter((shop) => shop.source !== "demo").map((shop) => shop.id));
      const due = Object.entries(data.rules).filter(([id, rules]) => known.has(id) && rules.enabled && (!data.reports[id] || now() - Date.parse(data.reports[id].evaluatedAt) >= 60 * 60_000));
      if (!due.length) return;
      running = (async () => { for (const [id] of due) await review(id); })();
      try { await running; } finally { running = null; }
    },
  };
}
