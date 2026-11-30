const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
let session, status, report;
let loading = false;
const metrics = [
  ["sales", "Penjualan", "money"], ["orders", "Pesanan", "number"], ["units_sold", "Unit terjual", "number"],
  ["average_basket_size", "Rata-rata nilai pesanan", "money"], ["items_per_order", "Unit per pesanan", "decimal"], ["average_selling_price", "Rata-rata harga jual", "money"],
  ["product_views", "Tayangan produk", "number"], ["unique_visitors", "Pengunjung unik", "number"], ["item_conversion_rate", "Konversi item", "percent"],
];
function message(text) { $("#brandMessage").textContent = text; $("#brandMessage").hidden = !text; }
async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { "Content-Type": "application/json", "X-CSRF-Token": session?.csrf || "", ...options.headers } });
  if (response.status === 401) { location.replace("/login"); throw new Error("Sesi berakhir. Silakan masuk kembali."); }
  const json = await response.json();
  if (!response.ok) throw new Error(json.error || "Permintaan gagal. Coba kembali.");
  return json;
}
const value = (row, key) => row?.[key] !== null && row?.[key] !== undefined && row?.[key] !== "" && Number.isFinite(Number(row[key])) ? Number(row[key]) : null;
function format(number, type, currency) {
  if (number === null) return "—";
  if (type === "money" && !/^[A-Z]{3}$/.test(currency || "")) return "—";
  return new Intl.NumberFormat("id-ID", type === "money" ? { style: "currency", currency, maximumFractionDigits: currency === "IDR" ? 0 : 2 } : type === "percent" ? { style: "percent", maximumFractionDigits: 2 } : { maximumFractionDigits: type === "decimal" ? 2 : 0 }).format(number);
}
function summary(data) {
  if (!Array.isArray(data?.summary)) return null;
  const currencies = [...new Set(data.summary.map((row) => row.currency))];
  if (currencies.length !== 1 || data.summary.length !== 1) return null;
  return data.summary[0];
}
function renderComparison() {
  const current = summary(report?.current), previous = summary(report?.previous);
  const metric = metrics.find(([key]) => key === $("#comparisonMetric").value);
  const a = value(current, metric[0]), b = current?.currency === previous?.currency ? value(previous, metric[0]) : null;
  const max = Math.max(a || 0, b || 0);
  $("#brandComparison").innerHTML = [["Periode terpilih", a, "current"], ["Periode sebelumnya", b, "previous"]].map(([label, number, cls]) => `<div class="comparison-row ${cls}"><span>${label}</span><div class="comparison-track" aria-hidden="true"><div class="comparison-fill" style="width:${number !== null && max > 0 ? Math.max(0, number / max * 100) : 0}%"></div></div><strong class="comparison-value">${esc(format(number, metric[2], current?.currency))}</strong></div>`).join("");
}
function renderReport() {
  const connected = report.connected;
  $("#brandEmpty").hidden = connected;
  $("#brandResults").hidden = !connected;
  $("#exportBrand").disabled = !connected || !summary(report.current);
  if (!connected) return;
  const current = summary(report.current), previous = summary(report.previous);
  if (!current) message("Shopee belum mengembalikan ringkasan untuk pilihan ini. Coba wilayah atau periode lain.");
  const { from, to, previousFrom, previousTo } = report.period;
  $("#brandDates").textContent = `${from} s.d. ${to} dibanding ${previousFrom} s.d. ${previousTo} · GMT+7 · Gross Data`;
  $("#brandMetrics").innerHTML = metrics.map(([key, label, type]) => {
    const now = value(current, key), before = current?.currency === previous?.currency ? value(previous, key) : null;
    const delta = now !== null && before !== null && before > 0 ? (now - before) / before * 100 : null;
    const cls = delta > 0 ? "positive" : delta < 0 ? "negative" : "";
    return `<article class="brand-metric"><div class="metric-label">${label}</div><div class="metric-value">${esc(format(now, type, current?.currency))}</div><div class="metric-delta ${cls}">${delta === null ? "Perbandingan belum tersedia" : `${delta > 0 ? "+" : ""}${delta.toLocaleString("id-ID", { maximumFractionDigits: 2 })}% dari periode sebelumnya`}</div></article>`;
  }).join("");
  const details = Array.isArray(report.current?.details) ? report.current.details : [];
  $("#brandRegionTable").innerHTML = `<thead><tr><th>Wilayah</th><th>Mata uang</th>${metrics.map(([, label]) => `<th>${label}</th>`).join("")}</tr></thead><tbody>${details.length ? details.map((row) => `<tr><td>${esc(row.region)}</td><td>${esc(row.currency)}</td>${metrics.map(([key, , type]) => `<td>${esc(format(value(row, key), type, row.currency))}</td>`).join("")}</tr>`).join("") : '<tr><td colspan="11">Tidak ada rincian wilayah pada respons Shopee.</td></tr>'}</tbody>`;
  $("#brandUpdated").textContent = `Diperbarui ${new Date(report.fetchedAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })} WIB`;
  renderComparison();
}
async function loadSales() {
  if (loading) return;
  loading = true;
  $("#applyBrand").disabled = true; $("#applyBrand").textContent = "Memuat…";
  $("#brandResults").hidden = true; $("#brandEmpty").hidden = true; $("#exportBrand").disabled = true;
  $("#salesPanel").setAttribute("aria-busy", "true");
  message("Memuat penjualan Brand Portal dan periode pembanding…");
  try {
    const query = new URLSearchParams({ days: $("#brandPeriod").value, region: $("#brandRegion").value, currency: $("#brandCurrency").value, ...($("#principalSelect").value ? { principalId: $("#principalSelect").value } : {}) });
    report = await api("/api/brand/sales?" + query); message(""); renderReport();
  } catch (error) { report = null; message(error.message + " Coba pilih ulang periode atau periksa akses principal di Koneksi brand."); }
  finally { loading = false; $("#applyBrand").disabled = false; $("#applyBrand").textContent = "Terapkan"; $("#salesPanel").removeAttribute("aria-busy"); }
}
function navigate() {
  const connection = location.hash === "#connections";
  $("#salesPanel").hidden = connection; $("#connectionsPanel").hidden = !connection; $("#exportBrand").hidden = connection;
  $("#brandTitle").textContent = connection ? "Koneksi Brand Portal" : "Analisis penjualan brand";
  $("#brandDescription").textContent = connection ? "Kelola akses principal untuk memuat data brand Anda." : "Bandingkan hasil penjualan dengan periode sebelumnya.";
  $("#navSales").toggleAttribute("aria-current", !connection); $("#navConnections").toggleAttribute("aria-current", connection);
  if (!connection) $("#navSales").setAttribute("aria-current", "page"); else $("#navConnections").setAttribute("aria-current", "page");
}
$("#brandFilters").addEventListener("submit", (event) => { event.preventDefault(); loadSales(); });
$("#comparisonMetric").addEventListener("change", renderComparison);
$("#connectPrincipal").onclick = async () => {
  const button = $("#connectPrincipal"); button.disabled = true; message("");
  try { const { url } = await api("/api/auth/url"); location.assign(url); }
  catch (error) { message(error.message); button.disabled = false; }
};
$("#brandLogout").onclick = async () => { try { await api("/api/logout", { method: "POST" }); location.replace("/login"); } catch (error) { message(error.message); } };
$("#exportBrand").onclick = () => {
  if (!report || !summary(report.current)) return;
  const current = summary(report.current), previous = summary(report.previous);
  const cell = (input) => '"' + String(input ?? "").replace(/"/g, '""') + '"';
  const rows = [["Metrik", "Periode terpilih", "Periode sebelumnya", "Mata uang", "Mulai", "Selesai"], ...metrics.map(([key, label]) => [label, value(current, key), current.currency === previous?.currency ? value(previous, key) : null, current.currency, report.period.from, report.period.to])];
  const blob = new Blob(["\ufeff" + rows.map((row) => row.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob), link = document.createElement("a"); link.href = url; link.download = `Brand-Portal-${report.period.from}-${report.period.to}.csv`; link.click(); URL.revokeObjectURL(url);
};
window.addEventListener("hashchange", navigate);
(async () => {
  try {
    session = await api("/api/session"); if (!session.authenticated) return location.replace("/login");
    status = await api("/api/status");
    if (status.appType !== "brand_portal") return location.replace("/");
    $("#accountEmail").textContent = session.email;
    $("#principalSelect").innerHTML = status.principals.length ? status.principals.map((entry) => `<option value="${entry.principalId}">${esc(entry.name)}</option>`).join("") : '<option value="">Belum terhubung</option>';
    $("#principalList").innerHTML = status.principals.length ? status.principals.map((entry) => `<li>${esc(entry.name)} · ID ${entry.principalId}</li>`).join("") : '<li>Belum ada principal. Selesaikan otorisasi Brand Portal untuk menambahkan akses.</li>';
    $("#principalEnvironment").textContent = `${status.environment} · ${status.callbackConfigured ? "Callback terdaftar di konfigurasi" : "Callback belum diatur"} · ${status.brandStorageReady ? "Penyimpanan token terenkripsi siap" : "Penyimpanan token belum siap"}`;
    $("#connectPrincipal").disabled = !status.hasCredentials || !status.callbackConfigured || !status.brandStorageReady;
    if (new URLSearchParams(location.search).has("connected")) history.replaceState(null, "", "/#connections");
    navigate(); await loadSales();
  } catch (error) { message(error.message); }
})();
