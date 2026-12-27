import { assertSingleCurrency } from "./currencies.js";
import { shopDaily } from "./sources.js";
import { today } from "./time.js";
import { S, writeXlsx } from "./xlsx.js";

// Rekap bulanan per toko (format mengikuti rekap Excel "Omset & Iklan per Toko") + insight otomatis.

const BLN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
export const monthLabel = (ym) => `${BLN[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
const p2 = (n) => String(n).padStart(2, "0");

export function monthsEnding(end, count) {
  const [y, m] = end.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (count - 1 - i), 1));
    return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}`;
  });
}
const monthFirst = (ym) => `${ym}-01`;
const monthLast = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return `${ym}-${p2(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
};

const div = (a, b) => (b ? a / b : null);
const blank = () => ({ omset: 0, pesanan: 0, pengunjung: 0, biaya: 0, biayaShopee: 0, biayaMeta: 0, penjualanIklan: 0, pesananIklan: 0, salesDays: 0, adsDays: 0, days: 0, est: false });

function derive(raw, currency = "IDR") {
  // Jumlah pesanan tetap bulat; nilai mata uang selain IDR mempertahankan sen.
  const x = { ...raw };
  for (const k of ["omset", "pesanan", "pengunjung", "biaya", "biayaShopee", "biayaMeta", "penjualanIklan", "pesananIklan"]) {
    const scale = currency === "IDR" || ["pesanan", "pengunjung", "pesananIklan"].includes(k) ? 1 : 100;
    x[k] = Math.round(x[k] * scale) / scale;
  }
  return {
    ...x,
    hasSales: x.salesDays > 0,
    hasAds: x.adsDays > 0,
    partial: x.salesDays > 0 && x.salesDays < x.days,
    aov: div(x.omset, x.pesanan),
    konversi: x.pengunjung ? div(x.pesanan, x.pengunjung) : null,
    roas: div(x.penjualanIklan, x.biaya),
    pctIklan: div(x.biaya, x.omset),
    omsetPerIklan: div(x.omset, x.biaya),
  };
}

function add(acc, x) {
  for (const k of Object.keys(acc)) if (typeof acc[k] === "number") acc[k] += x[k] ?? 0;
  if (x.est) acc.est = true;
  return acc;
}

const pct = (v, d = 1) => `${(v * 100).toLocaleString("id-ID", { maximumFractionDigits: d })}%`;
const short = (name) => name.replace(/\s+(Official Store|Official|Store|Indonesia)$/i, "").trim();

export async function buildReport(shops, { end, count = 3, threshold = 0.25 }) {
  const currency = assertSingleCurrency(shops);
  const t = today();
  const months = monthsEnding(end, count);
  const from = monthFirst(months[0]);
  const to = monthLast(months.at(-1)) > t ? t : monthLast(months.at(-1));

  const rows = await Promise.all(
    shops.map(async (shop) => {
      const d = await shopDaily(shop, from, to, { waitMs: 15000, wantCampaigns: false, wantBalance: false }).catch((e) => ({ days: {}, error: e.message }));
      const perMonth = {};
      for (const ym of months) {
        const acc = blank();
        const last = monthLast(ym) > t ? t : monthLast(ym);
        for (let day = monthFirst(ym); day <= last; ) {
          acc.days++;
          const v = d.days?.[day];
          if (v?.sales) {
            acc.salesDays++;
            acc.omset += v.sales.gmv || 0;
            acc.pesanan += v.sales.orders || 0;
            acc.pengunjung += v.sales.visitors || 0;
            if (v.sales.est) acc.est = true;
          }
          if (v?.ads) {
            acc.adsDays++;
            for (const [ch, a] of Object.entries(v.ads)) {
              acc.biaya += a.expense || 0;
              if (ch === "meta") acc.biayaMeta += a.expense || 0;
              else acc.biayaShopee += a.expense || 0;
              acc.penjualanIklan += a.gmv || 0;
              acc.pesananIklan += a.orders || 0;
              if (a.est) acc.est = true;
            }
          }
          const dt = new Date(`${day}T00:00:00Z`);
          dt.setUTCDate(dt.getUTCDate() + 1);
          day = dt.toISOString().slice(0, 10);
        }
        perMonth[ym] = derive(acc, currency);
      }
      const total = derive(months.reduce((a, ym) => add(a, perMonth[ym]), blank()), currency);
      const first = perMonth[months[0]];
      const lastM = perMonth[months.at(-1)];
      const tren = months.length > 1 && first.hasSales && lastM.hasSales && first.omset ? (lastM.omset - first.omset) / first.omset : null;
      return { id: shop.id, name: shop.name, username: shop.username ?? "", source: shop.source, months: perMonth, total, tren, error: d.error ?? null, syncing: d.syncing ?? false };
    }),
  );

  const grand = derive(rows.reduce((a, r) => add(a, r.total), blank()), currency);
  for (const r of rows) r.kontribusi = div(r.total.omset, grand.omset);
  rows.sort((a, b) => b.total.omset - a.total.omset || b.total.biaya - a.total.biaya);
  const monthTotals = Object.fromEntries(months.map((ym) => [ym, derive(rows.reduce((a, r) => add(a, r.months[ym]), blank()), currency)]));

  return {
    generatedAt: Date.now(),
    currency,
    months,
    monthLabels: months.map(monthLabel),
    from,
    to,
    threshold,
    shops: rows,
    monthTotals,
    grand,
    insights: insights(rows, months, monthTotals, grand, threshold, currency),
  };
}

function insights(rows, months, mt, grand, threshold, currency) {
  const rpShort = (value) => new Intl.NumberFormat("id-ID", { style: "currency", currency, notation: "compact", maximumFractionDigits: 2 }).format(value);
  const out = [];
  const L = monthLabel;
  const withSales = rows.filter((r) => r.total.hasSales);
  const last = months.at(-1);
  const prev = months.at(-2);

  if (grand.hasSales) {
    let s = `Omzet gabungan ±${rpShort(grand.omset)} dalam ${months.length} bulan dari ${withSales.length} toko`;
    if (prev && mt[prev].omset && mt[last].hasSales) {
      const ch = (mt[last].omset - mt[prev].omset) / mt[prev].omset;
      s += `; ${L(last)} ${ch >= 0 ? "naik" : "turun"} ±${pct(Math.abs(ch), 0)} vs ${L(prev)}`;
      if (monthLast(last) >= today()) s += " (bulan berjalan, belum penuh)";
    }
    out.push(`${s}.`);
  }

  const top = withSales.slice(0, 3);
  if (top.length >= 2 && grand.omset) {
    const share = top.reduce((a, r) => a + r.total.omset, 0) / grand.omset;
    out.push(`${top.map((r) => short(r.name)).join(", ")} = ±${pct(share, 0)} omzet.`);
  }

  if (grand.biaya && grand.omset) {
    const boros = rows.filter((r) => r.total.pctIklan != null && r.total.pctIklan > threshold && r.total.hasSales).sort((a, b) => b.total.pctIklan - a.total.pctIklan);
    let s = `Biaya iklan ±${pct(grand.pctIklan)} dari omzet (${rpShort(grand.biaya)})`;
    if (grand.biayaMeta) s += `, termasuk Meta Ads ${rpShort(grand.biayaMeta)}`;
    s += boros.length ? `. Di atas ${pct(threshold, 0)}: ${boros.map((r) => `${short(r.name)} (${pct(r.total.pctIklan)})`).join(", ")}.` : `. Tidak ada toko dengan biaya iklan di atas ${pct(threshold, 0)} omzet.`;
    out.push(s);
  }

  const drops = rows.filter((r) => r.tren != null && r.tren <= -0.3).sort((a, b) => a.tren - b.tren);
  for (const r of drops.slice(0, 3)) {
    const f = r.months[months[0]];
    const l = r.months[last];
    const adCut = f.biaya && l.biaya < f.biaya * 0.7;
    out.push(`${short(r.name)}: omzet turun ±${pct(Math.abs(r.tren), 0)} (${L(months[0])} ke ${L(last)})${adCut ? " setelah biaya iklan dikurangi. Periksa apakah pengurangannya terlalu besar" : ""}.`);
  }
  const grows = rows.filter((r) => r.tren != null && r.tren >= 0.2).sort((a, b) => b.tren - a.tren);
  if (grows.length) out.push(`Tumbuh: ${grows.slice(0, 3).map((r) => `${short(r.name)} (+${pct(r.tren, 0)})`).join(", ")} (${L(months[0])} ke ${L(last)}).`);

  const roasList = rows.filter((r) => r.total.biaya > 0 && r.total.roas != null).sort((a, b) => a.total.roas - b.total.roas);
  if (roasList.length >= 3) out.push(`ROAS terendah: ${roasList.slice(0, 2).map((r) => `${short(r.name)} (${r.total.roas.toLocaleString("id-ID", { maximumFractionDigits: 2 })})`).join(" & ")}.`);

  const big = withSales.slice(0, Math.max(3, Math.ceil(withSales.length / 2))).filter((r) => r.total.pctIklan != null && r.total.biaya > 0);
  if (big.length >= 3) {
    const best = [...big].sort((a, b) => a.total.pctIklan - b.total.pctIklan)[0];
    out.push(`${short(best.name)} paling efisien di antara toko besar (iklan ${pct(best.total.pctIklan)} dari omzet).`);
  }

  const missing = rows.filter((r) => months.some((ym) => !r.months[ym].hasSales));
  if (missing.length) out.push(`Data omzet belum lengkap untuk: ${missing.slice(0, 6).map((r) => short(r.name)).join(", ")}${missing.length > 6 ? `, +${missing.length - 6} toko` : ""}. Upload ekspor pesanan / rekapnya di tab Laporan.`);
  if (rows.some((r) => Object.values(r.months).some((m) => m.est)))
    out.push("Sebagian angka harian berasal dari laporan berperiode (mis. rekap bulanan atau laporan iklan mingguan) dan dibagi rata per hari; total bulanan tetap sesuai file.");
  return out;
}

// ---------- Excel ----------

export function reportXlsx(rep) {
  const ms = rep.months;
  const ML = rep.monthLabels;
  const v = (x, s = S.int) => ({ v: x ?? null, s });
  const H = (x) => ({ v: x, s: S.header });
  const created = new Date(rep.generatedAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" });
  const periodTxt = `${ML[0]}${ML.length > 1 ? `–${ML.at(-1)}` : ""}`;
  const hasMeta = rep.grand.biayaMeta > 0;

  // Ringkasan
  const r1 = [
    [{ v: `Ringkasan Omset & Iklan — ${rep.shops.length} Toko Shopee (${periodTxt})`, s: S.title }],
    [{ v: `Dibuat dari dashboard Monitor Shopee, ${created}. Mata uang: ${rep.currency || "IDR"}.`, s: S.note }],
    [],
    ["Bulan", "Omset", "Pesanan", "Biaya Iklan", ...(hasMeta ? ["– Iklan Shopee", "– Meta Ads"] : []), "Penjualan Iklan", "% Iklan thd Omset", `Omset per 1 ${rep.currency || "IDR"} Iklan`, "ROAS Iklan"].map(H),
    ...ms.map((ym, i) => {
      const m = rep.monthTotals[ym];
      return [ML[i], v(m.omset), v(m.pesanan), v(m.biaya), ...(hasMeta ? [v(m.biayaShopee), v(m.biayaMeta)] : []), v(m.penjualanIklan), v(m.pctIklan, S.pct), v(m.omsetPerIklan, S.dec), v(m.roas, S.dec)];
    }),
    [{ v: "Total", s: S.header }, v(rep.grand.omset, S.boldInt), v(rep.grand.pesanan, S.boldInt), v(rep.grand.biaya, S.boldInt), ...(hasMeta ? [v(rep.grand.biayaShopee, S.boldInt), v(rep.grand.biayaMeta, S.boldInt)] : []), v(rep.grand.penjualanIklan, S.boldInt), v(rep.grand.pctIklan, S.boldPct), v(rep.grand.omsetPerIklan, S.boldDec), v(rep.grand.roas, S.boldDec)],
    [],
    [{ v: "Insight", s: S.header }],
    ...rep.insights.map((x) => [`• ${x}`]),
  ];

  // Per Toko
  const head2 = ["Nama Toko", "Username", ...ML.map((l) => `Omset ${l}`), "Total Omset", ...(ms.length > 1 ? [`Tren Omset ${ML.at(-1)} vs ${ML[0]}`] : []), "Kontribusi Omset", "Pesanan", ...ML.map((l) => `Biaya Iklan ${l}`), "Total Biaya Iklan", ...(hasMeta ? ["– dari Meta Ads"] : []), ...ML.map((l) => `% Iklan thd Omset ${l}`), `% Iklan thd Omset ${ms.length} Bln`, `ROAS Iklan ${ms.length} Bln`];
  const r2 = [
    [{ v: `Rekap Omset & Iklan per Toko — ${periodTxt}`, s: S.title }],
    [{ v: "Diurutkan dari total omset terbesar. Sel kosong = data belum tersedia.", s: S.note }],
    [],
    head2.map(H),
    ...rep.shops.map((r) => [
      r.name,
      r.username,
      ...ms.map((ym) => v(r.months[ym].hasSales ? r.months[ym].omset : null)),
      v(r.total.hasSales ? r.total.omset : null),
      ...(ms.length > 1 ? [v(r.tren, S.pct)] : []),
      v(r.kontribusi, S.pct),
      v(r.total.hasSales ? r.total.pesanan : null),
      ...ms.map((ym) => v(r.months[ym].hasAds ? r.months[ym].biaya : null)),
      v(r.total.hasAds ? r.total.biaya : null),
      ...(hasMeta ? [v(r.total.biayaMeta || null)] : []),
      ...ms.map((ym) => v(r.months[ym].pctIklan, S.pct)),
      v(r.total.pctIklan, S.pct),
      v(r.total.roas, S.dec),
    ]),
  ];

  // Data Bulanan
  const r3 = [
    [{ v: "Data Omset & Iklan per Toko per Bulan", s: S.title }],
    [{ v: "Omset = penjualan pesanan yang tidak batal/belum bayar. Biaya iklan = Iklan Shopee + Meta Ads (jika di-upload).", s: S.note }],
    [],
    ["Nama Toko", "Username", "Bulan", "Omset", "Pesanan", "Pengunjung", "Konversi", "AOV", "Biaya Iklan Shopee", "Biaya Meta Ads", "Total Biaya Iklan", "Penjualan Iklan", "ROAS Iklan", "% Iklan thd Omset", "Sumber"].map(H),
    ...rep.shops.flatMap((r) =>
      ms.map((ym, i) => {
        const m = r.months[ym];
        return [r.name, r.username, ML[i], v(m.hasSales ? m.omset : null), v(m.hasSales ? m.pesanan : null), v(m.pengunjung || null), v(m.konversi, S.pct), v(m.aov), v(m.hasAds ? m.biayaShopee : null), v(m.biayaMeta || null), v(m.hasAds ? m.biaya : null), v(m.hasAds ? m.penjualanIklan : null), v(m.roas, S.dec), v(m.pctIklan, S.pct), { api: "API Shopee", import: "Upload laporan", demo: "Demo" }[r.source] ?? ""];
      }),
    ),
  ];

  return writeXlsx([
    { name: "Ringkasan", widths: [16, 18, 12, 18, ...(hasMeta ? [16, 16] : []), 18, 18, 18, 12], rows: r1 },
    { name: "Per Toko", widths: [34, 22, ...head2.slice(2).map(() => 16)], rows: r2 },
    { name: "Data Bulanan", widths: [34, 22, 11, 16, 10, 12, 10, 12, 16, 16, 16, 16, 10, 12, 16], rows: r3 },
  ]);
}
