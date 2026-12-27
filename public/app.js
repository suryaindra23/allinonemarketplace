import { addDays, comparePeriods, incompleteDays, sumRange as sumShopRange } from "./sales-math.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const nf = new Intl.NumberFormat("id-ID");
const rp = (v) => new Intl.NumberFormat("id-ID", { style: "currency", currency: state.currency === "UNKNOWN" ? "IDR" : state.currency, maximumFractionDigits: state.currency === "IDR" ? 0 : 2 }).format(Number(v) || 0);
const num = (v) => nf.format(Math.round(v || 0));
const pct = (v) => (Number.isFinite(v) ? `${v.toLocaleString("id-ID", { maximumFractionDigits: 1 })}%` : "–");
function compact(v) {
  const a = Math.abs(v);
  const f = (x, s) => `${x.toLocaleString("id-ID", { maximumFractionDigits: x < 10 ? 1 : 0 })}${s}`;
  if (a >= 1e9) return f(v / 1e9, " M");
  if (a >= 1e6) return f(v / 1e6, " jt");
  if (a >= 1e3) return f(v / 1e3, " rb");
  return nf.format(Math.round(v));
}
const rpc = (v) => `${state.currency === "IDR" ? "Rp" : state.currency + " "}${compact(v)}`;

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const HARI = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const parseDay = (k) => new Date(`${k}T00:00:00Z`);
const shortDay = (k) => {
  const d = parseDay(k);
  return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]}`;
};
const longDay = (k) => {
  const d = parseDay(k);
  return `${HARI[d.getUTCDay()]}, ${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
const dtFmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

function relTime(ms) {
  const diff = ms - Date.now();
  const abs = Math.abs(diff);
  const h = Math.floor(abs / 3_600_000);
  const d = Math.floor(h / 24);
  const txt = d >= 1 ? `${d} hari${h % 24 ? ` ${h % 24} jam` : ""}` : h >= 1 ? `${h} jam` : `${Math.max(1, Math.round(abs / 60_000))} menit`;
  return diff >= 0 ? txt : `${txt} lalu`;
}

const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};

async function api(path, opts) {
  const headers = new Headers(opts?.headers);
  if (opts?.method === "POST" && state.session?.csrf) headers.set("X-CSRF-Token", state.session.csrf);
  const res = await fetch(path, { ...opts, headers });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/api/login") {
    location.replace("/login");
    throw new Error("Sesi berakhir. Silakan masuk kembali.");
  }
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

// ---------- state ----------

const state = {
  ready: false,
  session: null,
  status: null,
  selected: new Set(),
  currency: store.get("currency", "IDR"),
  sales: null,
  salesDays: store.get("salesDays", 30),
  promo: null,
  promoStatus: "ongoing",
  promoType: "",
  ads: null,
  adsPreset: store.get("adsPreset", "7"),
  adsFrom: null,
  adsTo: null,
};
const panelModules = {
  chat: ["./shop-chat.js", "createShopChatPanel"],
  products: ["./products.js", "createProductsPanel"],
  affiliate: ["./affiliate.js", "createAffiliatePanel"],
  review: ["./ads-review.js", "createAdsReviewPanel"],
  connections: ["./integrations.js", "createIntegrationPanel"],
  help: ["./help-search.js", "createHelpPanel"],
};
const panels = new Map();
function loadPanel(kind) {
  if (!panels.has(kind)) {
    const [file, factory] = panelModules[kind];
    panels.set(kind, import(file).then((module) => module[factory]({ api })).catch((error) => { panels.delete(kind); throw error; }));
  }
  return panels.get(kind);
}

// Warna mengikuti toko (urutan tetap di daftar toko), bukan peringkat.
// Lebih dari 8 toko: 7 pertama berwarna, sisanya digabung "Lainnya".
const MAX_COLORS = 8;
function shopColor(id) {
  const shops = state.status.shops;
  const i = shops.findIndex((s) => s.id === id);
  const n = shops.length > MAX_COLORS ? MAX_COLORS - 1 : MAX_COLORS;
  return i >= 0 && i < n ? `var(--s${i + 1})` : "var(--other)";
}
function seriesFor(ids) {
  const shops = state.status.shops.filter((s) => ids.includes(s.id));
  const n = state.status.shops.length > MAX_COLORS ? MAX_COLORS - 1 : MAX_COLORS;
  const colored = shops.filter((s) => state.status.shops.indexOf(s) < n);
  const rest = shops.filter((s) => state.status.shops.indexOf(s) >= n);
  const series = colored.map((s) => ({ id: s.id, name: s.name, color: shopColor(s.id), members: [s.id] }));
  if (rest.length) series.push({ id: "_other", name: `Lainnya (${rest.length} toko)`, color: "var(--other)", members: rest.map((s) => s.id) });
  return series;
}
const selectedIds = () => state.status.shops.filter((s) => state.selected.has(s.id)).map((s) => s.id);
const shopsParam = () => selectedIds().join(",") || "_none";
const availableShops = () => state.status.shops.filter((shop) => (shop.currency || "UNKNOWN") === state.currency);
function resetLoadedData() {
  state.sales = state.promo = state.ads = state.report = null;
  clearTimeout(salesPoll);
  salesRequest++; promoRequest++; adsRequest++; reportRequest++;
  for (const id of ["salesTable", "salesChart", "salesLegend", "adsShopTable", "adsCampTable", "adsChart", "roasChart", "adsLegend", "adsErrors", "repMonths", "repShops", "repInsights", "repShopNote"]) $("#" + id).replaceChildren();
  for (const id of ["salesKpis", "adsKpis", "repStatus"]) $("#" + id).innerHTML = '<div class="empty">Memuat pilihan toko…</div>';
  $("#syncNote").hidden = true;
}

// ---------- tooltip ----------

const tip = $("#tooltip");
function showTip(e, html) {
  tip.innerHTML = html;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = e.clientX + 14;
  let y = e.clientY + 14;
  if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = innerHeight - r.height - 8;
  tip.style.left = `${Math.max(8, x)}px`;
  tip.style.top = `${Math.max(8, y)}px`;
}
const hideTip = () => (tip.hidden = true);

function askAction({ title, description, value, submitLabel }) {
  const dialog = $("#actionDialog");
  if (dialog.open) return Promise.resolve(null);
  $("#actionTitle").textContent = title;
  $("#actionDescription").textContent = description;
  $("#actionField").hidden = value == null;
  $("#actionInput").value = value ?? "";
  $("#actionInput").required = value != null;
  $("#actionSubmit").textContent = submitLabel;
  return new Promise((resolve) => {
    let result = null;
    $("#actionForm").onsubmit = (event) => {
      event.preventDefault();
      result = value == null ? true : $("#actionInput").value.trim();
      if (!result) { $("#actionInput").focus(); return; }
      dialog.close();
    };
    $("#actionCancel").onclick = () => dialog.close();
    dialog.addEventListener("close", () => resolve(result), { once: true });
    dialog.showModal();
    (value == null ? $("#actionCancel") : $("#actionInput")).focus();
  });
}

// ---------- charts (SVG) ----------

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

const SVGNS = "http://www.w3.org/2000/svg";
function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

/** Path batang dengan ujung data membulat (4px) dan dasar rata. */
function barPath(x, y, w, h, r) {
  r = Math.min(r, w / 2, h);
  if (h <= 0) return "";
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function frame(container, maxVal, yFmt) {
  container.innerHTML = "";
  const W = Math.max(280, container.clientWidth);
  const H = 280;
  const m = { t: 10, r: 8, b: 26, l: 56 };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": container.id === "salesChart" ? "Grafik omzet per toko untuk periode yang dipilih. Rincian angka tersedia pada tabel di bawah." : "Grafik kinerja iklan. Rincian angka tersedia pada tabel di bawah." }, container);
  const top = niceMax(maxVal);
  const ih = H - m.t - m.b;
  const y = (v) => m.t + ih - (v / top) * ih;
  for (let i = 0; i <= 4; i++) {
    const v = (top / 4) * i;
    el("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: i ? "gridline" : "baseline" }, svg);
    const t = el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, svg);
    t.textContent = yFmt(v);
  }
  return { svg, W, H, m, y, iw: W - m.l - m.r };
}

function xLabels(f, buckets, step) {
  const every = Math.max(1, Math.ceil(buckets.length / Math.max(2, Math.floor(f.iw / 70))));
  buckets.forEach((b, i) => {
    if (i % every) return;
    const t = el("text", { x: f.m.l + step * i + step / 2, y: f.H - 8, "text-anchor": "middle" }, f.svg);
    t.textContent = b.label;
  });
}

/** Batang bertumpuk per toko. buckets: [{label, title, values:{seriesId:number}}] */
function stackedBars(container, buckets, series, fmt) {
  if (!buckets.length || !series.length) {
    container.innerHTML = `<div class="empty">Belum ada data</div>`;
    return;
  }
  const totals = buckets.map((b) => series.reduce((s, x) => s + (b.values[x.id] || 0), 0));
  if (Math.max(...totals) <= 0) {
    container.innerHTML = `<div class="empty">Tidak ada data di periode ini. Coba pilih periode lain (mis. "Bulan lalu").</div>`;
    return;
  }
  const f = frame(container, Math.max(...totals), (v) => compact(v));
  const step = f.iw / buckets.length;
  const gap = step > 6 ? Math.min(step * 0.25, 10) : 1;
  const bw = Math.max(1, step - gap);
  buckets.forEach((b, i) => {
    const x = f.m.l + step * i + gap / 2;
    if (b.incomplete) el("rect", { x: f.m.l + step * i, y: f.m.t, width: step, height: f.H - f.m.t - f.m.b, class: "incomplete" }, f.svg);
    let acc = 0;
    const segs = series.filter((s) => (b.values[s.id] || 0) > 0);
    segs.forEach((s, j) => {
      const v = b.values[s.id];
      const y0 = f.y(acc);
      const y1 = f.y(acc + v);
      // jarak 2px antar segmen (sisi bawah segmen atas dipotong)
      const h = Math.max(0, y0 - y1 - (j > 0 ? 2 : 0));
      const isTop = j === segs.length - 1;
      if (h > 0)
        el(isTop ? "path" : "rect", isTop ? { d: barPath(x, y1, bw, h, bw > 6 ? 4 : 1), fill: s.color } : { x, y: y1, width: bw, height: h, fill: s.color }, f.svg);
      acc += v;
    });
    const hit = el("rect", { x: f.m.l + step * i, y: f.m.t, width: step, height: f.H - f.m.t - f.m.b, class: "hit" }, f.svg);
    hit.addEventListener("mousemove", (e) => {
      const rows = series
        .map((s) => `<div class="t-row"><span><i class="dot" style="background:${s.color}"></i>${esc(s.name)}</span><b>${fmt(b.values[s.id] || 0)}</b></div>`)
        .join("");
      const total = series.length > 1 ? `<div class="t-row t-total"><span>Total</span><span>${fmt(totals[i])}</span></div>` : "";
      showTip(e, `<div class="t-title">${esc(b.title)}</div>${rows}${total}${b.extra ?? ""}`);
    });
    hit.addEventListener("mouseleave", hideTip);
  });
  xLabels(f, buckets, step);
}

/** Garis tunggal dengan crosshair. points: [{label, title, value|null}] */
function lineChart(container, points, fmt, color = "var(--s1)") {
  const vals = points.map((p) => p.value).filter((v) => v != null);
  if (!vals.length) {
    container.innerHTML = `<div class="empty">Belum ada data</div>`;
    return;
  }
  const f = frame(container, Math.max(...vals), (v) => v.toLocaleString("id-ID", { maximumFractionDigits: 1 }));
  const step = f.iw / points.length;
  const X = (i) => f.m.l + step * i + step / 2;
  let d = "";
  let pen = false;
  points.forEach((p, i) => {
    if (p.value == null) {
      pen = false;
      return;
    }
    d += `${pen ? "L" : "M"}${X(i)},${f.y(p.value)}`;
    pen = true;
  });
  el("path", { d, fill: "none", stroke: color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, f.svg);
  const cross = el("line", { y1: f.m.t, y2: f.H - f.m.b, stroke: "var(--axis)", "stroke-width": 1, visibility: "hidden" }, f.svg);
  const dot = el("circle", { r: 4.5, fill: color, stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" }, f.svg);
  points.forEach((p, i) => {
    const hit = el("rect", { x: f.m.l + step * i, y: f.m.t, width: step, height: f.H - f.m.t - f.m.b, fill: "transparent" }, f.svg);
    hit.addEventListener("mousemove", (e) => {
      cross.setAttribute("x1", X(i));
      cross.setAttribute("x2", X(i));
      cross.setAttribute("visibility", "visible");
      if (p.value != null) {
        dot.setAttribute("cx", X(i));
        dot.setAttribute("cy", f.y(p.value));
        dot.setAttribute("visibility", "visible");
      } else dot.setAttribute("visibility", "hidden");
      showTip(e, `<div class="t-title">${esc(p.title)}</div><div class="t-row"><span>ROAS</span><b>${p.value == null ? "–" : fmt(p.value)}</b></div>${p.extra ?? ""}`);
    });
    hit.addEventListener("mouseleave", () => {
      hideTip();
      cross.setAttribute("visibility", "hidden");
      dot.setAttribute("visibility", "hidden");
    });
  });
  xLabels(f, points, step);
}

function legend(container, series) {
  container.innerHTML = series.length > 1 ? series.map((s) => `<span><i class="dot" style="background:${s.color}"></i>${esc(s.name)}</span>`).join("") : "";
}

// ---------- shop filter ----------

function renderShopFilter() {
  const box = $("#shopFilter");
  const shops = availableShops();
  $("#selectedCount").textContent = `${state.selected.size} dari ${shops.length}`;
  if (shops.length === 0) {
    box.innerHTML = "";
    return;
  }
  const all = state.selected.size === shops.length;
  $("#selectedCount").textContent = `${state.selected.size} dari ${shops.length}`;
  box.innerHTML =
    `<button class="chip" data-id="_all" aria-pressed="${all}">Semua toko (${shops.length})</button>` +
    shops.map((s) => `<button class="chip" data-id="${esc(s.id)}" data-search="${esc(`${s.name} ${s.username ?? ""}`.toLowerCase())}" aria-pressed="${state.selected.has(s.id)}"><i class="dot" style="background:${shopColor(s.id)}"></i>${esc(s.name)}</button>`).join("");
  filterShopSearch();
}

function filterShopSearch() {
  const query = $("#shopSearch").value.trim().toLowerCase();
  let visible = 0;
  document.querySelectorAll("#shopFilter [data-search]").forEach((button) => {
    button.hidden = !button.dataset.search.includes(query);
    if (!button.hidden) visible++;
  });
  $("#shopSearchEmpty").hidden = visible > 0;
}
$("#shopSearch").addEventListener("input", filterShopSearch);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && $("#shopPicker").open) {
    $("#shopPicker").open = false;
    $("#shopPicker summary").focus();
  }
});

$("#shopFilter").addEventListener("click", (e) => {
  const b = e.target.closest(".chip");
  if (!b) return;
  const id = b.dataset.id;
  const shops = availableShops();
  if (id === "_all") {
    state.selected = new Set(shops.map((s) => s.id));
  } else if (state.selected.size === shops.length) {
    state.selected = new Set([id]); // dari "semua" → fokus ke satu toko
  } else if (state.selected.has(id)) {
    state.selected.delete(id);
    if (!state.selected.size) state.selected = new Set(shops.map((s) => s.id));
  } else state.selected.add(id);
  store.set("selectedShops", [...state.selected]);
  resetLoadedData();
  renderShopFilter();
  renderCurrent();
});

// ---------- PENJUALAN ----------

let salesPoll = null;
let salesRequest = 0;

async function loadSales() {
  clearTimeout(salesPoll);
  if (!state.sales) $("#salesKpis").innerHTML = '<div class="empty">Mengambil penjualan toko pilihan…</div>';
  const request = ++salesRequest;
  const selection = shopsParam();
  const data = await api(`/api/sales?days=365&shops=${selection}`);
  if (request !== salesRequest || selection !== shopsParam() || currentTab() !== "penjualan") return;
  state.sales = data;
  renderSales();
  if (data.shops.some((s) => s.syncing) && currentTab() === "penjualan" && !document.hidden) salesPoll = setTimeout(() => loadSales().catch(showError), 8000);
}

const sumRange = (shopIds, from, to) => sumShopRange(state.sales.shops, shopIds, from, to);

function deltaHtml(cur, prev) {
  const result = comparePeriods(cur, prev);
  if (result.status === "incomplete") return '<span class="muted">Perbandingan menunggu data lengkap</span>';
  if (result.status === "no-baseline") return '<span class="muted">Periode sebelumnya belum ada omzet</span>';
  const up = result.percent >= 0;
  return `<span class="delta ${up ? "up" : "down"}">${up ? "▲" : "▼"} ${pct(Math.abs(result.percent))}</span> <span class="muted">vs periode sebelumnya</span>`;
}

const PERIODS = [
  { key: "today", label: "Hari ini", days: 1 },
  { key: "7", label: "7 hari terakhir", days: 7 },
  { key: "30", label: "30 hari terakhir", days: 30 },
  { key: "90", label: "3 bulan terakhir", days: 90 },
  { key: "365", label: "1 tahun terakhir", days: 365, noCompare: true },
];

function renderSales() {
  if (!state.sales) return;
  const ids = selectedIds();
  const t = state.status.today;

  // status sinkronisasi
  const syncing = state.sales.shops.filter((s) => ids.includes(s.id) && s.syncing);
  const errs = state.sales.shops.filter((s) => ids.includes(s.id) && s.error);
  const note = $("#syncNote");
  if (syncing.length || errs.length) {
    note.hidden = false;
    note.className = `note subtle${errs.length && !syncing.length ? " error" : ""}`;
    // Daftar toko dirender ulang setiap 8 detik; pertahankan keadaan terbukanya.
    const open = note.querySelector("details")?.open;
    const done = syncing.reduce((n, s) => n + (s.progress?.done ?? 0), 0);
    const total = syncing.reduce((n, s) => n + (s.progress?.total ?? 0), 0);
    note.innerHTML = [
      ...errs.map((s) => `<div>Gagal mengambil <b>${esc(s.name)}</b>: ${esc(s.error)}</div>`),
      syncing.length ? `<details${open ? " open" : ""}><summary>Mengambil riwayat pesanan ${syncing.length} toko${total ? `, ${pct(Math.floor((done / total) * 100))} selesai` : ""}. Angka bertambah otomatis.</summary><ul class="sync-list">${syncing.map((s) => `<li>${esc(s.name)}${s.progress?.total ? `: ${s.progress.done} dari ${s.progress.total} hari` : ""}</li>`).join("")}</ul></details>` : "",
    ].join("");
  } else note.hidden = true;

  // KPI
  $("#salesKpis").innerHTML = PERIODS.map((p) => {
    const from = addDays(t, -(p.days - 1));
    const cur = sumRange(ids, from, t);
    const prev = p.noCompare ? null : sumRange(ids, addDays(from, -p.days), addDays(from, -1));
    const aov = cur.orders ? cur.gmv / cur.orders : 0;
    let foot;
    if (p.key === "today") foot = `<span class="muted">Kemarin: ${prev.known === prev.total && prev.total ? rpc(prev.gmv) : "data belum lengkap"}</span>`;
    else if (p.noCompare) foot = `<span class="muted">${cur.known === cur.total && cur.total > 0 ? `Rata-rata ${rpc(cur.gmv / p.days)}/hari` : "Rata-rata menunggu data lengkap"}</span>`;
    else foot = deltaHtml(cur, prev);
    const partial = cur.known < cur.total ? ` <span class="muted" title="Sebagian hari belum selesai diambil">*</span>` : "";
    return `<div class="kpi">
      <div class="label">${p.label}</div>
      <div class="value" title="${cur.known ? rp(cur.gmv) : "Tidak ada data pada periode ini"}">${cur.known ? `${rpc(cur.gmv)}${partial}` : "–"}</div>
      <div class="sub">${cur.known ? `${num(cur.orders)} pesanan${cur.items ? ` · ${num(cur.items)} produk` : ""} · AOV ${rpc(aov)}` : "Belum ada data di periode ini"}</div>
      <div class="sub">${cur.known ? foot : "Unggah laporan atau pilih periode lain."}</div>
    </div>`;
  }).join("");

  // chart
  const series = seriesFor(ids);
  const n = state.salesDays;
  const days = Array.from({ length: n }, (_, i) => addDays(t, -(n - 1 - i)));
  const valueOf = (shopId, k) => state.sales.shops.find((s) => s.id === shopId)?.days?.[k]?.gmv ?? 0;
  const missing = incompleteDays(state.sales.shops, ids, days);
  const missingNote = `<div class="t-row est small"><span>Data belum lengkap</span></div>`;
  const isEst = (k) => ids.some((id) => state.sales.shops.find((s) => s.id === id)?.days?.[k]?.est);
  const estNote = `<div class="t-row est small"><span>≈ sebagian dari laporan berperiode, dibagi rata per hari</span></div>`;
  let buckets;
  if (n <= 90) {
    buckets = days.map((k) => ({
      label: shortDay(k),
      extra: `${missing.has(k) ? missingNote : ""}${isEst(k) ? estNote : ""}`,
      incomplete: missing.has(k),
      title: longDay(k) + (k === t ? " (berjalan)" : ""),
      values: Object.fromEntries(series.map((s) => [s.id, s.members.reduce((a, m) => a + valueOf(m, k), 0)])),
    }));
  } else {
    // mingguan untuk 6 bulan / 1 tahun
    buckets = [];
    for (let i = 0; i < days.length; i += 7) {
      const wk = days.slice(i, i + 7);
      buckets.push({
        label: shortDay(wk[0]),
        title: `Minggu ${shortDay(wk[0])} – ${shortDay(wk.at(-1))}`,
        extra: `${wk.some((k) => missing.has(k)) ? missingNote : ""}${wk.some(isEst) ? estNote : ""}`,
        incomplete: wk.some((k) => missing.has(k)),
        values: Object.fromEntries(series.map((s) => [s.id, s.members.reduce((a, m) => a + wk.reduce((b, k) => b + valueOf(m, k), 0), 0)])),
      });
    }
  }
  legend($("#salesLegend"), series);
  $("#salesChartNote").hidden = missing.size === 0;
  $("#salesChartNote").textContent = `${missing.size} dari ${n} hari belum lengkap, ditandai latar abu-abu. Batang pendek atau kosong di hari itu belum tentu berarti penjualan turun.`;
  const hasSalesData = ids.some((id) => days.some((day) => state.sales.shops.find((s) => s.id === id)?.days?.[day] != null));
  if (hasSalesData) stackedBars($("#salesChart"), buckets, series, rp);
  else $("#salesChart").innerHTML = `<div class="empty">Belum ada data penjualan untuk periode ini.<br />Pilih periode lain atau <a href="#laporan">unggah laporan toko</a>.</div>`;

  // tabel per toko
  const cols = PERIODS;
  const rows = state.status.shops.filter((s) => ids.includes(s.id));
  const totalCell = (r) => r.known ? `<td>${rp(r.gmv)}${r.known < r.total ? ' <span class="muted" title="Sebagian hari belum selesai diambil">*</span>' : ""}<div class="sub">${num(r.orders)} pesanan</div></td>` : `<td><span class="muted">Belum ada data</span></td>`;
  const cell = (id, p) => {
    const r = sumRange([id], addDays(t, -(p.days - 1)), t);
    return totalCell(r);
  };
  $("#salesTable").innerHTML = `
    <thead><tr><th>Toko</th>${cols.map((p) => `<th>${p.label}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((s) => `<tr><td class="name"><i class="dot" style="background:${shopColor(s.id)}"></i>${esc(s.name)}</td>${cols.map((p) => cell(s.id, p)).join("")}</tr>`).join("")}</tbody>
    ${rows.length > 1 ? `<tfoot><tr><td>Total</td>${cols.map((p) => totalCell(sumRange(ids, addDays(t, -(p.days - 1)), t))).join("")}</tr></tfoot>` : ""}`;
}

$("#salesRange").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  state.salesDays = Number(b.dataset.days);
  store.set("salesDays", state.salesDays);
  setSeg("#salesRange", (x) => Number(x.dataset.days) === state.salesDays);
  renderSales();
});

// ---------- PROMOSI ----------

let promoRequest = 0;
async function loadPromo() {
  const request = ++promoRequest;
  const selection = shopsParam();
  $("#promoList").innerHTML = `<div class="empty">Memuat promosi…</div>`;
  const data = await api(`/api/promotions?shops=${selection}`);
  if (request !== promoRequest || selection !== shopsParam()) return;
  state.promo = data;
  const types = [...new Set(state.promo.shops.flatMap((s) => s.items.map((i) => i.type)))].sort();
  $("#promoType").innerHTML = `<option value="">Semua jenis</option>` + types.map((t) => `<option ${t === state.promoType ? "selected" : ""}>${esc(t)}</option>`).join("");
  renderPromo();
}

function renderPromo() {
  if (!state.promo) return;
  const ids = selectedIds();
  const shops = state.promo.shops.filter((s) => ids.includes(s.id));
  const match = (i) => (state.promoStatus === "all" || i.status === state.promoStatus) && (!state.promoType || i.type === state.promoType);

  const ongoing = shops.flatMap((s) => s.items.filter((i) => i.status === "ongoing"));
  const byType = {};
  for (const i of ongoing) byType[i.type] = (byType[i.type] ?? 0) + 1;
  const endingSoon = ongoing.filter((i) => i.end && i.end - Date.now() < 24 * 3_600_000).length;
  const upcoming = shops.flatMap((s) => s.items.filter((i) => i.status === "upcoming")).length;
  $("#promoSummary").innerHTML =
    `<div class="kpi"><div class="label">Promosi berjalan</div><div class="value">${ongoing.length}</div><div class="sub">${shops.length} toko</div></div>` +
    `<div class="kpi"><div class="label">Berakhir &lt; 24 jam</div><div class="value">${endingSoon}</div><div class="sub">perlu diperpanjang?</div></div>` +
    `<div class="kpi"><div class="label">Akan datang</div><div class="value">${upcoming}</div><div class="sub">terjadwal</div></div>` +
    Object.entries(byType).map(([t, c]) => `<div class="kpi"><div class="label">${esc(t)}</div><div class="value">${c}</div><div class="sub">berjalan</div></div>`).join("");
  $("#promoSummary").hidden = !shops.some((shop) => !shop.unavailable && !shop.errors?.length);

  $("#promoList").innerHTML =
    shops
      .map((s) => {
        const items = s.items.filter(match);
        const errs = (s.errors ?? []).map((e) => `<div class="note subtle error small">${esc(e.source)}: ${esc(e.message)}</div>`).join("");
        const body = items.length
          ? `<div class="promo-grid">${items
              .map(
                (i) => `<div class="promo">
                  <div class="type"><span>${esc(i.type)}</span><span class="status ${i.status}">${i.status === "ongoing" ? "Berjalan" : "Akan datang"}</span></div>
                  <div class="name">${esc(i.name)}</div>
                  ${i.detail ? `<div class="when">${esc(i.detail)}</div>` : ""}
                  <div class="when">${i.start ? dtFmt.format(i.start) : "?"} – ${i.end ? dtFmt.format(i.end) : "?"}</div>
                  <div class="when"><b>${i.status === "ongoing" ? `Berakhir dalam ${relTime(i.end)}` : `Mulai dalam ${relTime(i.start)}`}</b></div>
                </div>`,
              )
              .join("")}</div>`
          : `<div class="muted small">${s.unavailable ? esc(s.unavailable) : "Tidak ada promosi untuk filter ini."}</div>`;
        return `<div class="shop-block card"><h3><i class="dot" style="background:${shopColor(s.id)}"></i>${esc(s.name)} <span class="muted small">${s.unavailable ? "Belum terhubung API" : `${items.length} promosi`}</span></h3>${errs}${body}</div>`;
      })
      .join("") || `<div class="empty">Tidak ada toko dipilih</div>`;
}

$("#promoStatus").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  state.promoStatus = b.dataset.v;
  setSeg("#promoStatus", (x) => x.dataset.v === state.promoStatus);
  renderPromo();
});
$("#promoType").addEventListener("change", (e) => {
  state.promoType = e.target.value;
  renderPromo();
});

// ---------- IKLAN ----------

function presetRange(p) {
  const t = state.status.today;
  if (p === "today") return [t, t];
  if (p === "mtd") return [`${t.slice(0, 8)}01`, t];
  if (p === "lastmonth") {
    const firstThis = `${t.slice(0, 8)}01`;
    const lastPrev = addDays(firstThis, -1);
    return [`${lastPrev.slice(0, 8)}01`, lastPrev];
  }
  return [addDays(t, -(Number(p) - 1)), t];
}

let adsRequest = 0;
async function loadAds() {
  const request = ++adsRequest;
  if (!state.adsFrom) [state.adsFrom, state.adsTo] = presetRange(state.adsPreset);
  $("#adsFrom").value = state.adsFrom;
  $("#adsTo").value = state.adsTo;
  $("#adsKpis").innerHTML = `<div class="empty">Memuat data iklan…</div>`;
  const data = await api(`/api/ads?from=${state.adsFrom}&to=${state.adsTo}&shops=${shopsParam()}`);
  if (request !== adsRequest) return;
  state.ads = data;
  renderAds();
}

const sumMetrics = (list) =>
  list.reduce((a, x) => {
    for (const k of ["impression", "clicks", "expense", "gmv", "orders", "itemsSold"]) a[k] += x?.[k] || 0;
    a.clickSpend += x?.clickSpend ?? x?.expense ?? 0;
    if (x?.partial) a.partial = true;
    return a;
  }, { impression: 0, clicks: 0, expense: 0, gmv: 0, orders: 0, itemsSold: 0, clickSpend: 0, partial: false });

function renderAds() {
  if (!state.ads) return;
  const ids = selectedIds();
  const shops = state.ads.shops.filter((s) => ids.includes(s.id));
  const dayKeys = [];
  for (let k = state.ads.from; k <= state.ads.to; k = addDays(k, 1)) dayKeys.push(k);

  const perShop = shops.map((s) => ({ s, m: sumMetrics(Object.values(s.days ?? {})) }));
  const tot = sumMetrics(perShop.map((x) => x.m));
  const partialNote = tot.partial ? " · sebagian kanal tanpa data ini" : "";
  const roas = tot.expense ? tot.gmv / tot.expense : NaN;
  const balance = shops.reduce((a, s) => a + (s.balance ?? 0), 0);
  const hasBalance = shops.some((s) => s.balance != null);
  const kpi = (label, value, sub = "", title = "") => `<div class="kpi"><div class="label">${label}</div><div class="value" title="${title}">${value}</div><div class="sub">${sub}</div></div>`;
  $("#adsKpis").innerHTML = [
    kpi("Biaya iklan", rpc(tot.expense), `${shortDay(state.ads.from)} – ${shortDay(state.ads.to)}`, rp(tot.expense)),
    kpi("Omzet dari iklan", rpc(tot.gmv), `${num(tot.orders)} pesanan${tot.itemsSold ? ` · ${num(tot.itemsSold)} produk` : ""}${partialNote}`, rp(tot.gmv)),
    kpi("ROAS", Number.isFinite(roas) ? roas.toLocaleString("id-ID", { maximumFractionDigits: 2 }) : "–", `ACOS ${pct(tot.gmv ? (tot.expense / tot.gmv) * 100 : NaN)}`),
    kpi("Klik", num(tot.clicks), `CTR ${pct(tot.impression ? (tot.clicks / tot.impression) * 100 : NaN)} · CPC ${tot.clicks ? rp(tot.clickSpend / tot.clicks) : "–"}${partialNote}`),
    kpi("Dilihat", compact(tot.impression), `${num(tot.impression)} tayangan${partialNote}`),
    kpi("Saldo iklan", hasBalance ? rpc(balance) : "–", hasBalance ? "total semua toko terpilih" : "tidak tersedia", rp(balance)),
  ].join("");

  const series = seriesFor(ids);
  const dayVal = (shopId, k, f) => state.ads.shops.find((s) => s.id === shopId)?.days?.[k]?.[f] ?? 0;
  const buckets = dayKeys.map((k) => ({
    label: shortDay(k),
    title: longDay(k),
    values: Object.fromEntries(series.map((s) => [s.id, s.members.reduce((a, m) => a + dayVal(m, k, "expense"), 0)])),
  }));
  legend($("#adsLegend"), series);
  stackedBars($("#adsChart"), buckets, series, rp);

  lineChart(
    $("#roasChart"),
    dayKeys.map((k) => {
      const e = ids.reduce((a, id) => a + dayVal(id, k, "expense"), 0);
      const g = ids.reduce((a, id) => a + dayVal(id, k, "gmv"), 0);
      return {
        label: shortDay(k),
        title: longDay(k),
        value: e ? g / e : null,
        extra: `<div class="t-row"><span>Biaya</span><span>${rp(e)}</span></div><div class="t-row"><span>Omzet iklan</span><span>${rp(g)}</span></div>`,
      };
    }),
    (v) => v.toLocaleString("id-ID", { maximumFractionDigits: 2 }),
  );

  const metricCells = (m) => {
    const r = m.expense ? m.gmv / m.expense : NaN;
    return `<td>${rp(m.expense)}</td><td>${rp(m.gmv)}</td><td>${Number.isFinite(r) ? r.toLocaleString("id-ID", { maximumFractionDigits: 2 }) : "–"}</td><td>${num(m.orders)}</td><td>${num(m.clicks)}</td><td>${num(m.impression)}</td><td>${pct(m.impression ? (m.clicks / m.impression) * 100 : NaN)}</td><td>${m.clicks ? rp((m.clickSpend ?? m.expense) / m.clicks) : "–"}</td>`;
  };
  const mHead = `<th>Biaya</th><th>Omzet iklan</th><th>ROAS</th><th>Pesanan</th><th>Klik</th><th>Dilihat</th><th>CTR</th><th>CPC</th>`;
  $("#adsShopTable").innerHTML = `
    <thead><tr><th>Toko</th>${mHead}<th>Saldo</th></tr></thead>
    <tbody>${perShop.map(({ s, m }) => `<tr><td><div class="name"><i class="dot" style="background:${shopColor(s.id)}"></i>${esc(s.name)}</div>${s.adsSource ? `<div class="sub">${esc(s.adsSource)}</div>` : ""}</td>${metricCells(m)}<td>${s.balance == null ? "–" : rp(s.balance)}</td></tr>`).join("")}</tbody>
    ${perShop.length > 1 ? `<tfoot><tr><td>Total</td>${metricCells(tot)}<td>${hasBalance ? rp(balance) : "–"}</td></tr></tfoot>` : ""}`;

  const camps = shops.flatMap((s) => (s.campaigns ?? []).map((c) => ({ ...c, shop: s }))).sort((a, b) => b.expense - a.expense);
  $("#adsCampTable").innerHTML = camps.length
    ? `<thead><tr><th>Kampanye</th><th>Status</th>${mHead}</tr></thead>
       <tbody>${camps.map((c) => `<tr><td><div class="name" style="display:flex;gap:8px;align-items:center"><i class="dot" style="background:${shopColor(c.shop.id)}"></i>${esc(c.name)}</div><div class="sub">${esc(c.shop.name)}${c.placement ? ` · ${esc(c.placement)}` : ""}${c.type ? ` · ${esc(c.type)}` : ""}</div></td><td>${esc(statusLabel(c.status))}</td>${metricCells(c)}</tr>`).join("")}</tbody>`
    : `<tbody><tr><td class="muted">Tidak ada kampanye aktif di periode ini.</td></tr></tbody>`;

  const errs = shops.flatMap((s) => (s.errors ?? []).map((e) => `${esc(s.name)} · ${esc(e.source)}: ${esc(e.message)}`));
  $("#adsErrors").innerHTML = errs.length ? `<div class="note subtle error">${errs.join("<br>")}</div>` : "";
}

const statusLabel = (s) => ({ ongoing: "Berjalan", paused: "Dijeda", ended: "Selesai", scheduled: "Terjadwal", closed: "Ditutup", deleted: "Dihapus" })[String(s).toLowerCase()] ?? s ?? "";

$("#adsPreset").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  state.adsPreset = b.dataset.p;
  store.set("adsPreset", state.adsPreset);
  [state.adsFrom, state.adsTo] = presetRange(state.adsPreset);
  setSeg("#adsPreset", (x) => x.dataset.p === state.adsPreset);
  loadAds().catch(showError);
});
$("#adsApply").addEventListener("click", () => {
  const f = $("#adsFrom").value;
  const t = $("#adsTo").value;
  if (!f || !t || f > t) return showError(new Error("Tanggal awal harus sebelum atau sama dengan tanggal akhir."));
  state.adsFrom = f;
  state.adsTo = t;
  state.adsPreset = "custom";
  setSeg("#adsPreset", () => false);
  loadAds().catch(showError);
});

// ---------- TOKO ----------

function renderShops() {
  const st = state.status;
  $("#shopTable").innerHTML = st.shops.length
    ? `<thead><tr><th>Nama</th><th>Username</th><th>Shop ID</th><th>Wilayah / Mata uang</th><th>Sumber data</th><th></th></tr></thead>
       <tbody>${st.shops.map((s) => `<tr><td class="name"><i class="dot" style="background:${shopColor(s.id)}"></i>${esc(s.name)}</td><td>${esc(s.username ?? "")}</td><td>${s.shopId ?? ""}</td><td>${esc(s.region || "Belum diketahui")} / ${esc(s.currency || "Belum diperiksa")}</td><td><span class="src">${s.source === "import" ? "Upload laporan" : s.source === "api" ? "API Shopee" : "Demo"}</span></td><td>${s.source === "demo" ? "" : `<button class="btn" data-rename="${esc(s.id)}">Ganti nama</button>`}</td></tr>`).join("")}</tbody>`
    : `<tbody><tr><td class="muted">Belum ada toko.</td></tr></tbody>`;

  const box = $("#connectBox");
  if (!st.shopConnectionsWritable) {
    box.innerHTML = `<p class="muted">Koneksi toko online belum siap. Lengkapi konfigurasi Vercel: ${esc((st.missingConnectionSettings ?? []).join(", "))}. Setelah itu lakukan redeploy.</p>`;
    return;
  }
  if (!st.hasCredentials) {
    box.innerHTML = `
      <ol class="steps">
        <li>Daftar di <a href="https://open.shopee.com" target="_blank" rel="noopener">open.shopee.com</a>, buat App, lalu aktifkan izin <b>Order</b>, <b>Marketing/Discount/Voucher</b>, dan <b>Ads</b>.</li>
        <li>Minta pengelola mengisi Partner ID dan Partner Key sesuai lingkungan Test atau Live aplikasi.</li>
        <li>Daftarkan domain callback yang digunakan dashboard pada pengaturan aplikasi Shopee.</li>
        <li>Setelah pengelola memperbarui konfigurasi, muat ulang halaman ini. Sambil menunggu, Anda dapat <a href="#laporan">mengunggah laporan toko</a>.</li>
      </ol>`;
    return;
  }
  box.innerHTML = `
    <ol class="steps">
      <li>Klik tombol di bawah dan login dengan akun penjual yang memiliki akses otorisasi toko.</li>
      <li>Setujui akses toko di Shopee. Anda akan kembali ke dashboard dan toko otomatis ditambahkan.</li>
      <li>Nama toko diambil otomatis dari Shopee. Ulangi untuk menghubungkan toko lainnya.</li>
    </ol>
    <p class="muted">Lingkungan <strong>${esc(st.environment)}</strong> · ${st.callbackConfigured ? "Callback sudah diisi" : "Callback belum diatur oleh pengelola"}</p>
    <p><button class="btn primary" id="authBtn" ${st.callbackConfigured ? "" : "disabled"}>Buka halaman otorisasi Shopee</button></p>
    <p class="small muted">Setelah terhubung, toko akan muncul pada daftar di atas.</p>`;
  $("#authBtn").onclick = async () => {
    try {
      const { url } = await api("/api/auth/url");
      location.assign(url);
    } catch (e) {
      showError(e);
    }
  };
}

async function loadApiHealth() {
  const result = await api("/api/api-health");
  const groups = [["Pesanan", /\/order\//], ["Iklan", /\/ads\//], ["Promosi", /\/(discount|voucher|bundle_deal|add_on_deal|shop_flash_sale)\//]];
  const status = (rows) => {
    if (!rows.length) return "Belum diperiksa";
    const available = rows.filter((row) => row.state === "available").length;
    const denied = rows.filter((row) => row.state === "denied").length;
    if (available === rows.length) return `Terbaca · ${rows.length} endpoint`;
    if (available) return `Sebagian terbaca · ${available}/${rows.length}`;
    if (denied) return "Izin belum tersedia";
    if (rows.some((row) => row.state === "authorization")) return "Otorisasi perlu diperbarui";
    return "Perlu dicoba kembali";
  };
  $("#apiHealthTable").innerHTML = `<thead><tr><th>Toko</th>${groups.map(([name]) => `<th>${name}</th>`).join("")}<th>Terakhir diperiksa</th></tr></thead><tbody>${state.status.shops.filter((shop) => shop.source === "api").map((shop) => {
    const rows = result.endpoints.filter((row) => String(row.shop_id) === String(shop.shopId));
    const last = rows.map((row) => row.checked_at).sort().at(-1);
    return `<tr><td>${esc(shop.name)}</td>${groups.map(([, pattern]) => `<td>${esc(status(rows.filter((row) => pattern.test(row.endpoint))))}</td>`).join("")}<td>${last ? esc(dtFmt.format(new Date(last))) : "Belum diperiksa"}</td></tr>`;
  }).join("") || '<tr><td colspan="5">Hubungkan toko API terlebih dahulu untuk memeriksa akses.</td></tr>'}</tbody>`;
}
$("#refreshApiHealth").onclick = async (event) => {
  const button = event.currentTarget; button.disabled = true;
  try { await loadApiHealth(); } catch (error) { showError(error); } finally { button.disabled = false; }
};
$("#refreshShopMetadata").onclick = async (event) => {
  const button = event.currentTarget; button.disabled = true; button.textContent = "Memperbarui…";
  try { const result = await api("/api/shops/metadata", { method: "POST" }); await boot(); if (result.errors.length) showError(new Error(result.errors.map((entry) => entry.message).join("; "))); }
  catch (error) { showError(error); } finally { button.disabled = false; button.textContent = "Perbarui info toko"; }
};

$("#shopTable").addEventListener("click", async (e) => {
  const id = e.target.dataset?.rename;
  if (!id) return;
  const cur = state.status.shops.find((s) => s.id === id);
  const name = await askAction({ title: "Ganti nama toko", description: "Nama ini digunakan untuk mengenali toko di dashboard Anda.", value: cur?.name ?? "", submitLabel: "Simpan nama" });
  if (!name) return;
  try {
    await api("/api/shops/rename", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, name }) });
    await boot();
  } catch (err) {
    showError(err);
  }
});

// ---------- tabs & boot ----------

function setSeg(sel, isOn) {
  document.querySelectorAll(`${sel} button`).forEach((b) => b.classList.toggle("on", isOn(b)));
}

// ---------- LAPORAN ----------

const SRC = { api: "API", import: "Upload", demo: "Demo" };
const fmtRatio = (v) => (v == null ? "–" : v.toLocaleString("id-ID", { maximumFractionDigits: 2 }));
const fmtPct = (v) => (v == null ? "–" : pct(v * 100));

function defaultReportEnd() {
  // bulan penuh terakhir
  const t = state.status.today;
  return addDays(`${t.slice(0, 8)}01`, -1).slice(0, 7);
}

function reportQuery() {
  if (!$("#repEnd").value) $("#repEnd").value = store.get("repEnd", null) ?? defaultReportEnd();
  const q = new URLSearchParams({ end: $("#repEnd").value, count: $("#repCount").value, threshold: $("#repThreshold").value || 25, shops: shopsParam() });
  return q.toString();
}

let reportRequest = 0;
async function loadReport() {
  const request = ++reportRequest;
  $("#repStatus").innerHTML = `<div class="empty">Menyusun rekap…</div>`;
  const key = reportQuery();
  const rep = await api(`/api/report?${key}`);
  if (request !== reportRequest) return;
  state.report = rep;
  state.reportKey = key;
  renderReport();
  if (rep.shops.some((s) => s.syncing)) setTimeout(() => currentTab() === "laporan" && loadReport().catch(showError), 4000);
}

function renderReport() {
  const rep = state.report;
  if (!rep) return;
  const ml = rep.monthLabels;
  const syncing = rep.shops.filter((s) => s.syncing);
  const errs = rep.shops.filter((s) => s.error);
  $("#repStatus").innerHTML =
    (syncing.length ? `<div class="note subtle">⟳ Riwayat order ${syncing.map((s) => esc(s.name)).join(", ")} masih diambil. Rekap diperbarui otomatis.</div>` : "") +
    (errs.length ? `<div class="note subtle error">${errs.map((s) => `${esc(s.name)}: ${esc(s.error)}`).join("<br>")}</div>` : "");

  const hasMeta = rep.grand.biayaMeta > 0;
  const th = rep.threshold;
  const flagPct = (v) => (v == null ? "–" : v > th ? `<span class="flag">${fmtPct(v)}</span>` : fmtPct(v));
  const mRow = (label, m, cls = "") => `<tr class="${cls}"><td>${label}</td><td>${m.hasSales ? rp(m.omset) : "–"}</td><td>${m.hasSales ? num(m.pesanan) : "–"}</td><td>${m.hasAds ? rp(m.biaya) : "–"}</td>${hasMeta ? `<td>${rp(m.biayaMeta)}</td>` : ""}<td>${m.hasAds ? rp(m.penjualanIklan) : "–"}</td><td>${flagPct(m.pctIklan)}</td><td>${fmtRatio(m.omsetPerIklan)}</td><td>${fmtRatio(m.roas)}</td></tr>`;
  $("#repMonths").innerHTML = `
    <thead><tr><th>Bulan</th><th>Omset</th><th>Pesanan</th><th>Biaya iklan</th>${hasMeta ? "<th>– Meta Ads</th>" : ""}<th>Penjualan iklan</th><th>% iklan terhadap omzet</th><th>Omzet per 1 ${esc(state.currency)} iklan</th><th>ROAS iklan</th></tr></thead>
    <tbody>${rep.months.map((ym, i) => mRow(ml[i], rep.monthTotals[ym], "month-row")).join("")}</tbody>
    <tfoot>${mRow("Total", rep.grand)}</tfoot>`;

  $("#repInsights").innerHTML = rep.insights.length ? rep.insights.map((x) => `<li>${esc(x)}</li>`).join("") : `<li class="muted">Belum ada data untuk periode ini.</li>`;

  const multi = rep.months.length > 1;
  $("#repShopNote").textContent = `${rep.shops.length} toko · diurutkan dari omzet terbesar`;
  $("#repShops").innerHTML = `
    <thead><tr><th>Toko</th>${ml.map((l) => `<th>Omzet ${l}</th>`).join("")}${multi ? "<th>Total omzet</th><th>Tren</th>" : ""}<th>Kontribusi</th><th>Biaya iklan</th><th>% iklan</th><th>ROAS</th><th>Sumber</th></tr></thead>
    <tbody>${rep.shops
      .map((r) => {
        const tren = r.tren == null ? "–" : `<span class="delta ${r.tren >= 0 ? "up" : "down"}">${r.tren >= 0 ? "▲" : "▼"} ${fmtPct(Math.abs(r.tren))}</span>`;
        return `<tr>
          <td><div class="name" style="display:flex;gap:8px;align-items:center"><i class="dot" style="background:${shopColor(r.id)}"></i>${esc(r.name)}</div>${r.username ? `<div class="sub">${esc(r.username)}</div>` : ""}</td>
          ${rep.months.map((ym) => { const m = r.months[ym]; return `<td>${m.hasSales ? rp(m.omset) : "–"}${m.partial ? ` <span class="est" title="Data belum lengkap sebulan">*</span>` : ""}</td>`; }).join("")}
          ${multi ? `<td><b>${r.total.hasSales ? rp(r.total.omset) : "–"}</b></td><td>${tren}</td>` : ""}
          <td>${fmtPct(r.kontribusi)}</td>
          <td>${r.total.hasAds ? rp(r.total.biaya) : "–"}${r.total.biayaMeta ? `<div class="sub">Meta ${rpc(r.total.biayaMeta)}</div>` : ""}</td>
          <td>${flagPct(r.total.pctIklan)}</td>
          <td>${fmtRatio(r.total.roas)}</td>
          <td><span class="src">${SRC[r.source] ?? ""}</span></td>
        </tr>`;
      })
      .join("")}</tbody>`;
}

$("#repShow").addEventListener("click", () => {
  store.set("repEnd", $("#repEnd").value);
  loadReport().catch(showError);
});
["#repEnd", "#repCount"].forEach((s) => $(s).addEventListener("change", () => $("#repShow").click()));
$("#repThreshold").addEventListener("change", () => $("#repShow").click());
$("#repDownload").addEventListener("click", () => {
  location.href = `/api/report.xlsx?${reportQuery()}`;
});

// upload

async function loadImports() {
  const data = await api("/api/imports");
  state.imports = data;
  const sel = $("#upShop");
  const keep = sel.value;
  const shops = state.status.shops.filter((s) => s.source !== "demo");
  sel.innerHTML =
    `<option value="">Deteksi otomatis</option>` +
    shops.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}${s.source === "api" ? " (API)" : ""}</option>`).join("") +
    `<option value="_new">＋ Toko baru…</option>`;
  if ([...sel.options].some((o) => o.value === keep)) sel.value = keep;
  $("#upNewShop").hidden = sel.value !== "_new";
  $("#upNewShopLabel").hidden = sel.value !== "_new";

  const files = data.files;
  $("#fileTable").innerHTML = files.length
    ? `<thead><tr><th>File</th><th>Jenis</th><th>Toko</th><th>Periode</th><th>Isi</th><th>Diupload</th><th></th></tr></thead>
       <tbody>${files
         .map(
           (f) => `<tr>
             <td>${esc(f.filename)}${f.sheet ? `<div class="sub">sheet ${esc(f.sheet)}</div>` : ""}${f.active ? "" : `<div class="sub">digantikan file yang lebih baru</div>`}</td>
             <td>${esc(f.label)}</td>
             <td>${f.shopNames.length > 2 ? `${f.shopNames.length} toko` : f.shopNames.map(esc).join(", ")}</td>
             <td>${shortDay(f.from)} – ${shortDay(f.to)} ${f.from.slice(0, 4)}</td>
             <td>${esc(f.summary)}</td>
             <td>${dtFmt.format(f.uploadedAt)}</td>
             <td><button class="btn link" data-del="${esc(f.id)}" aria-label="Hapus laporan ${esc(f.filename)}">Hapus</button></td>
           </tr>`,
         )
         .join("")}</tbody>`
    : `<tbody><tr><td class="muted">Belum ada file. Unggah laporan di atas.</td></tr></tbody>`;
}

$("#upShop").addEventListener("change", (e) => {
  $("#upNewShop").hidden = e.target.value !== "_new";
  $("#upNewShopLabel").hidden = e.target.value !== "_new";
  if (e.target.value === "_new") $("#upNewShop").focus();
});

async function uploadFiles(files) {
  if (!state.status.storageWritable) return showError(new Error("Unggah laporan belum tersedia di versi online. Gunakan dashboard lokal."));
  const log = $("#upLog");
  const sel = $("#upShop").value;
  const newName = $("#upNewShop").value.trim();
  if (sel === "_new" && !newName) { $("#upNewShop").focus(); return showError(new Error("Isi nama toko baru sebelum mengunggah laporan.")); }
  let okCount = 0;
  for (const file of files) {
    const line = document.createElement("div");
    line.textContent = `⟳ ${file.name}…`;
    log.prepend(line);
    try {
      const q = new URLSearchParams({ filename: file.name });
      if (sel && sel !== "_new") q.set("shopId", sel);
      if (sel === "_new") q.set("shopName", newName);
      const res = await api(`/api/imports/upload?${q}`, { method: "POST", body: await file.arrayBuffer() });
      okCount++;
      line.className = "ok";
      line.innerHTML = res.files
        .map((f) => `✓ <b>${esc(file.name)}</b>${f.sheet ? ` (${esc(f.sheet)})` : ""} → ${esc(f.label)} · ${f.shopNames.length > 2 ? `${f.shopNames.length} toko` : esc(f.shopNames.join(", "))} · ${shortDay(f.from)}–${shortDay(f.to)} · ${esc(f.summary)}${f.replaced ? ` · menggantikan ${num(f.replaced)} data lama` : ""}`)
        .join("<br>");
    } catch (e) {
      line.className = "err";
      line.textContent = `⚠ ${file.name}: ${e.message}`;
    }
  }
  if (okCount) {
    $("#upNewShop").value = "";
    await refreshAfterImport();
  }
}

async function refreshAfterImport() {
  state.status = await api("/api/status");
  const ids = availableShops().map((s) => s.id);
  state.selected = new Set(ids);
  store.set("selectedShops", ids);
  state.sales = state.promo = state.ads = state.report = null;
  $("#modeBadge").hidden = !state.status.demo;
  $("#demoNote").hidden = !state.status.demo && (state.status.storageWritable || state.status.onlineShopsEnabled);
  renderShopFilter();
  await Promise.all([loadImports(), loadReport()]);
  renderWorkspaceStatus();
}

$("#upFiles").addEventListener("change", (e) => {
  uploadFiles([...e.target.files]);
  e.target.value = "";
});
const drop = $("#drop");
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => (e.preventDefault(), drop.classList.add("over"))));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  uploadFiles([...e.dataTransfer.files].filter((f) => /\.(xlsx|csv)$/i.test(f.name)));
});

$("#fileTable").addEventListener("click", async (e) => {
  const id = e.target.dataset?.del;
  if (!id) return;
  const f = state.imports.files.find((x) => x.id === id);
  if (!await askAction({ title: "Hapus laporan ini?", description: `Data dari ${f?.filename ?? "laporan ini"} akan dihapus dari dashboard. File asli di komputer Anda tetap tersedia untuk diunggah kembali.`, submitLabel: "Hapus laporan" })) return;
  try {
    await api("/api/imports/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    await refreshAfterImport();
  } catch (err) {
    showError(err);
  }
});

const TABS = ["penjualan", "produk", "chat", "promosi", "iklan", "laporan", "affiliate", "brand", "toko"];
const currentTab = () => location.hash === "#connections" ? "toko" : (TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "penjualan");

function showError(e) {
  console.error(e);
  const note = $("#globalMessage");
  note.hidden = false;
  note.textContent = `${e.message} Gunakan tombol Muat ulang data untuk mencoba kembali.`;
}

const PAGE_COPY = {
  chat: ["Chat Toko", "Akses Webchat resmi Shopee untuk toko yang terhubung."],
  produk: ["Produk", "Daftar produk dan jadwal naikkan produk per toko."],
  penjualan: ["Penjualan", "Bandingkan omzet dan pesanan untuk menentukan toko yang perlu ditinjau."],
  promosi: ["Promosi toko", "Periksa promosi yang berjalan dan jadwal promosi berikutnya."],
  iklan: ["Kinerja iklan", "Tinjau biaya dan hasil iklan sebelum mengatur anggaran toko."],
  laporan: ["Laporan bulanan", "Gabungkan data toko, tinjau biaya iklan, dan unduh rekap Excel."],
  toko: ["Koneksi API", "Kelola aplikasi, kategori dan otorisasi Shopee secara terpisah."],
  brand: ["Brand Portal", "Koneksi analitik brand melalui aplikasi Brand Portal Service."],
  affiliate: ["Affiliate AMS", "Kelola kandidat dan rencana kolaborasi dengan target hingga 1.000 per toko per hari."],
};
function renderWorkspaceStatus() {
  const shops = state.status.shops;
  const imports = shops.filter((shop) => shop.source === "import").length;
  const connected = shops.filter((shop) => shop.source === "api").length;
  $("#workspaceStatus").innerHTML = `<span><strong>${shops.length}</strong> toko${state.status.demo ? " contoh" : ""}</span>${imports ? `<span>${imports} dari laporan</span>` : ""}${connected ? `<span>${connected} terhubung API</span>` : ""}<a href="#connections">Koneksi API</a>`;
  if (!state.status.storageWritable) {
    $("#demoNote").hidden = state.status.onlineShopsEnabled && !state.status.demo;
    if (!state.status.onlineShopsEnabled) $("#demoNote").textContent = "Koneksi toko online belum siap. Buka Koneksi API untuk melihat pengaturan yang belum lengkap.";
    $("#upFiles").disabled = true;
    $("#upShop").disabled = true;
    $("#drop").setAttribute("aria-disabled", "true");
    $("#drop").title = "Unggah laporan hanya tersedia di dashboard lokal.";
    $("#drop b").textContent = "Unggah laporan";
    $("#drop").lastChild.textContent = " Unggahan tersedia di dashboard lokal.";
  }
  $("#uploadAvailability").hidden = state.status.storageWritable;
  $("#uploadAvailability").textContent = "Unggah laporan tersedia di dashboard lokal. Di versi online, gunakan toko yang sudah dihubungkan melalui Shopee.";
}

async function renderCurrent(filterOnly = false) {
  if (!state.ready) return;
  const tab = currentTab();
  $("#pageTitle").textContent = PAGE_COPY[tab][0];
  $("#pageDescription").textContent = PAGE_COPY[tab][1];
  document.title = `${PAGE_COPY[tab][0]} | All in One Marketplace`;
  $("#globalMessage").hidden = true;
  TABS.forEach((t) => ($(`#tab-${t}`).hidden = t !== tab));
  document.querySelectorAll(".tabs a").forEach((a) => {
    a.classList.toggle("on", a.dataset.tab === tab);
    if (a.dataset.tab === tab) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  $("#filterBar").hidden = ["toko", "affiliate", "brand", "produk", "chat"].includes(tab);
  $("#moduleSource").hidden = true;
  $("#moduleDetails").hidden = ["toko", "chat"].includes(tab);
  const section = $(`#tab-${tab}`);
  section.setAttribute("aria-busy", "true");
  $("#updated").textContent = "Memuat data toko…";
  try {
    if (tab === "penjualan") state.sales && filterOnly ? renderSales() : await loadSales();
    if (tab === "promosi") state.promo ? renderPromo() : await loadPromo();
    if (tab === "iklan") {
      state.ads ? renderAds() : await loadAds();
      if ($("#adsReviewDisclosure").open) await (await loadPanel("review")).load();
    }
    if (tab === "laporan") {
      if (!state.imports) loadImports().catch(showError);
      if (state.report && state.reportKey === reportQuery()) renderReport();
      else await loadReport();
    }
    if (tab === "toko") { renderShops(); if (!filterOnly || !document.querySelector("#integrationList .integration-item")) await Promise.all([loadApiHealth(), (await loadPanel("connections")).load()]); }
    if (tab === "affiliate") await (await loadPanel("affiliate")).load();
    if (tab === "produk") await (await loadPanel("products")).load();
    if (tab === "chat") (await loadPanel("chat")).load(state.status);
    if (currentTab() === tab && tab !== "chat" && (tab === "brand" || $("#moduleDetails").open)) await (await loadPanel("connections")).context(tab);
    $("#updated").textContent = `Diperbarui ${new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })} WIB`;
  } catch (e) {
    $("#updated").textContent = "Pembaruan belum berhasil";
    showError(e);
  } finally { section.setAttribute("aria-busy", "false"); }
  document.querySelectorAll(".table-wrap").forEach((wrap) => {
    wrap.tabIndex = 0;
    wrap.setAttribute("role", "region");
    wrap.setAttribute("aria-label", `${wrap.closest(".card")?.querySelector("h2")?.textContent ?? "Tabel data"}, dapat digeser ke samping`);
  });
}

$("#currencyFilter").addEventListener("change", () => {
  state.currency = $("#currencyFilter").value; store.set("currency", state.currency);
  state.selected = new Set(availableShops().map((shop) => shop.id));
  store.set("selectedShops", [...state.selected]); resetLoadedData(); renderShopFilter(); renderCurrent();
});
async function boot() {
  state.ready = false;
  if (!state.session) {
    state.session = await api("/api/session");
    if (!state.session.authenticated) return location.replace("/login");
    $("#sessionEmail").textContent = state.session.email;
  }
  state.status = await api("/api/status");
  renderWorkspaceStatus();
  if (state.status.shops.some((shop) => shop.source === "api" && !shop.currency)) {
    const metadata = await api("/api/shops/metadata");
    state.status.shops = metadata.shops;
  }
  const currencies = [...new Set(state.status.shops.map((shop) => shop.currency || "UNKNOWN"))];
  if (!currencies.includes(state.currency)) state.currency = currencies.includes("IDR") ? "IDR" : currencies[0] || "IDR";
  $("#currencyFilter").innerHTML = (currencies.length ? currencies : ["IDR"]).map((currency) => `<option value="${esc(currency)}">${currency === "UNKNOWN" ? "Wilayah belum diketahui" : esc(currency)}</option>`).join("");
  $("#currencyFilter").value = state.currency;
  const ids = availableShops().map((s) => s.id);
  const saved = store.get("selectedShops", null);
  const keep = Array.isArray(saved) ? saved.filter((id) => ids.includes(id)) : [];
  state.selected = new Set(keep.length ? keep : ids);
  state.sales = state.promo = state.ads = state.report = state.imports = null;
  $("#modeBadge").hidden = !state.status.demo;
  $("#modeBadge").textContent = "DEMO";
  $("#demoNote").hidden = !state.status.demo && (state.status.storageWritable || state.status.onlineShopsEnabled);
  setSeg("#salesRange", (x) => Number(x.dataset.days) === state.salesDays);
  setSeg("#adsPreset", (x) => x.dataset.p === state.adsPreset);
  renderShopFilter();
  state.ready = true;
  await renderCurrent();
}

window.addEventListener("hashchange", () => { clearTimeout(salesPoll); salesRequest++; renderCurrent(true); });
$("#moduleDetails").addEventListener("toggle", async () => {
  if (!$("#moduleDetails").open || !state.ready) return;
  try { await (await loadPanel("connections")).context(currentTab()); } catch (error) { showError(error); }
});
$("#adsReviewDisclosure").addEventListener("toggle", async () => {
  if (!$("#adsReviewDisclosure").open || !state.ready) return;
  try { await (await loadPanel("review")).load(); } catch (error) { showError(error); }
});
document.addEventListener("visibilitychange", () => { clearTimeout(salesPoll); if (!document.hidden && state.ready && currentTab() === "penjualan") loadSales().catch(showError); });
$("#refreshBtn").addEventListener("click", async () => {
  const button = $("#refreshBtn");
  button.disabled = true;
  button.textContent = "Memuat…";
  try {
    await api("/api/sales/refresh", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shops: selectedIds() }) });
    state.adsFrom = null;
    if (state.adsPreset === "custom") state.adsPreset = "7";
    await boot();
  } catch (error) { showError(error); }
  finally { button.disabled = false; button.textContent = "Muat ulang data"; }
});
$("#helpBtn").addEventListener("click", async () => {
  try { (await loadPanel("help")).open(); } catch (error) { showError(error); }
});
$("#logoutBtn").addEventListener("click", async () => {
  const button = $("#logoutBtn");
  button.disabled = true;
  try { await api("/api/logout", { method: "POST" }); location.replace("/login"); }
  catch (error) { showError(error); button.disabled = false; }
});
let rz;
window.addEventListener("resize", () => {
  clearTimeout(rz);
  rz = setTimeout(() => {
    if (currentTab() === "penjualan" && state.sales) renderSales();
    if (currentTab() === "iklan" && state.ads) renderAds();
  }, 150);
});
if (new URLSearchParams(location.search).has("connected")) history.replaceState(null, "", "/#toko");

boot().catch(showError);
