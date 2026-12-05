const $ = (selector) => document.querySelector(selector);
const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const number = (value) => new Intl.NumberFormat("id-ID").format(value);
const PAGE_SIZE = 25;

export function createAffiliatePanel({ api }) {
  let data;
  let requestId = 0;
  let queuePage = 0;
  let candidatePage = 0;
  let busy = false;
  let loading = false;
  const selectedShop = () => $("#affiliateShop").value;
  const feedback = (text, error = false) => { $("#affiliateMessage").textContent = text; $("#affiliateMessage").dataset.error = String(error); };

  function controls() {
    $("#affiliateShop").disabled = busy || loading || !data?.shops.length;
    $("#affiliatePrepare").disabled = busy || loading || !data?.writable || !data?.summary.available || data.summary.reservedToday >= data.settings.dailyLimit;
    $("#affiliateExport").disabled = busy || loading || !data?.queue.length;
    document.querySelectorAll("#affiliateSettings input, #affiliateSettings textarea, #affiliateSettings button, #affiliateCandidates textarea, #affiliateCandidates button").forEach((input) => { input.disabled = busy || loading || !data?.writable; });
    document.querySelectorAll("#affiliateQueueTable button, #affiliateCandidateTable button").forEach((button) => { button.disabled = busy || loading || !data?.writable; });
  }
  function paginate(rows, page, prefix) {
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    page = Math.min(page, pages - 1);
    $(`#affiliate${prefix}Prev`).disabled = page <= 0;
    $(`#affiliate${prefix}Next`).disabled = page >= pages - 1;
    $(`#affiliate${prefix}Page`).textContent = `${number(rows.length)} baris · Halaman ${page + 1} dari ${pages}`;
    return { page, rows: rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE) };
  }
  function tables() {
    if (!data) return;
    const queue = paginate(data.queue, queuePage, "Queue");
    queuePage = queue.page;
    $("#affiliateQueueTable").innerHTML = `<thead><tr><th>Username</th><th>Hari antrean</th><th>Komisi rencana</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${queue.rows.map((entry) => `<tr><td>${escape(entry.username)}</td><td>${escape(entry.day)}</td><td>${escape(entry.campaign.commission)}%</td><td>Belum dikirim</td><td><button class="btn" data-cancel="${escape(entry.id)}" aria-label="Batalkan antrean ${escape(entry.username)}">Batalkan</button></td></tr>`).join("") || '<tr><td colspan="5">Belum ada antrean. Tambahkan kandidat dan simpan rencana, lalu siapkan antrean hari ini.</td></tr>'}</tbody>`;
    const search = $("#affiliateSearch").value.trim().toLowerCase();
    const candidates = paginate(data.candidates.filter((candidate) => candidate.username.includes(search)), candidatePage, "Candidate");
    candidatePage = candidates.page;
    $("#affiliateCandidateTable").innerHTML = `<thead><tr><th>Username</th><th>Status lokal</th><th>Aksi</th></tr></thead><tbody>${candidates.rows.map((candidate) => `<tr><td>${escape(candidate.username)}</td><td>${({ new: "Kandidat baru", queued: "Dalam antrean", excluded: "Dikecualikan" })[candidate.status]}</td><td>${candidate.status === "queued" ? "Batalkan melalui tabel antrean" : `<button class="btn" data-candidate="${escape(candidate.id)}" data-status="${candidate.status === "excluded" ? "new" : "excluded"}">${candidate.status === "excluded" ? "Sertakan kembali" : "Kecualikan"}</button>`}</td></tr>`).join("") || '<tr><td colspan="3">Belum ada kandidat yang cocok. Tambahkan username atau ubah pencarian.</td></tr>'}</tbody>`;
    controls();
  }
  async function load(shopId = selectedShop()) {
    const request = ++requestId;
    loading = true;
    controls();
    let result;
    try { result = await api(`/api/affiliates${shopId ? `?shopId=${encodeURIComponent(shopId)}` : ""}`); }
    finally { if (request === requestId) { loading = false; controls(); } }
    if (request !== requestId) return;
    data = result;
    $("#affiliateShop").innerHTML = result.shops.map((shop) => `<option value="${escape(shop.id)}">${escape(shop.name)} · ${shop.amsAuthorized ? "AMS diotorisasi" : "Rencana manual"}</option>`).join("");
    $("#affiliateShop").value = result.selectedShopId;
    $("#affiliateDate").textContent = `${result.day} · batas hari mengikuti zona waktu dashboard`;
    $("#affiliateEmpty").hidden = result.shops.length > 0;
    $("#affiliateWorkspace").hidden = !result.shops.length;
    $("#affiliateNotice").textContent = `${result.writable ? "" : "Penyimpanan affiliate online belum tersedia. Gunakan dashboard lokal. "}Auto invite belum aktif: endpoint dan izin API undangan AMS belum terverifikasi. Target 1.000 per hari adalah target Anda, bukan kuota Shopee yang sudah dikonfirmasi. Antrean tidak mengirim undangan.`;
    const s = result.summary;
    $("#affiliateSummary").innerHTML = [["Kandidat terdaftar", s.candidates], ["Siap masuk antrean", s.available], ["Disiapkan hari ini", `${number(s.reservedToday)} / ${number(s.dailyLimit)}`], ["Total belum dikirim", s.pending]].map(([label, value]) => `<div class="kpi"><div class="label">${label}</div><div class="value">${typeof value === "number" ? number(value) : value}</div></div>`).join("");
    const form = $("#affiliateSettings");
    for (const name of ["dailyLimit", "commission", "message"]) form.elements[name].value = result.settings[name];
    form.elements.productIds.value = result.settings.productIds.join(", ");
    tables();
  }
  async function mutate(endpoint, body, message) {
    if (busy) return;
    busy = true;
    controls();
    feedback("Menyimpan perubahan…");
    try {
      const result = await api(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shopId: selectedShop(), ...body }) });
      await load();
      feedback(typeof message === "function" ? message(result) : message);
      return true;
    } catch (error) { feedback(error.message, true); return false; }
    finally { busy = false; controls(); }
  }
  $("#affiliateShop").addEventListener("change", () => {
    queuePage = candidatePage = 0;
    $("#affiliateSearch").value = "";
    $("#affiliateCandidates").reset();
    feedback("");
    load().catch((error) => feedback(error.message, true));
  });
  $("#affiliateSettings").addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.target));
    body.productIds = body.productIds.split(/[,\s]+/).filter(Boolean);
    await mutate("/api/affiliates/settings", body, "Rencana disimpan. Belum ada undangan yang dikirim.");
  });
  $("#affiliateCandidates").addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.target));
    const saved = await mutate("/api/affiliates/candidates", body, (result) => `${number(result.added)} kandidat ditambahkan; ${number(result.duplicates)} duplikat dilewati.`);
    if (saved) event.target.reset();
  });
  $("#affiliatePrepare").addEventListener("click", () => mutate("/api/affiliates/prepare", {}, (result) => `${number(result.prepared)} kandidat masuk antrean hari ini. Undangan belum dikirim.`));
  $("#affiliateExport").addEventListener("click", () => { location.href = `/api/affiliates/export?shopId=${encodeURIComponent(selectedShop())}`; });
  $("#affiliateQueueTable").addEventListener("click", (event) => {
    const button = event.target.closest("[data-cancel]");
    if (button) mutate("/api/affiliates/cancel", { id: button.dataset.cancel }, "Antrean dibatalkan. Kandidat dapat dipilih kembali.");
  });
  $("#affiliateCandidateTable").addEventListener("click", (event) => {
    const button = event.target.closest("[data-candidate]");
    if (button) mutate("/api/affiliates/candidate", { id: button.dataset.candidate, status: button.dataset.status }, "Status kandidat diperbarui.");
  });
  $("#affiliateSearch").addEventListener("input", () => { candidatePage = 0; tables(); });
  for (const [selector, change] of [["QueuePrev", -1], ["QueueNext", 1], ["CandidatePrev", -1], ["CandidateNext", 1]]) {
    $(`#affiliate${selector}`).addEventListener("click", () => { if (selector.startsWith("Queue")) queuePage += change; else candidatePage += change; tables(); });
  }
  return { load };
}
