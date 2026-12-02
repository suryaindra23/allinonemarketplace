const $ = (selector) => document.querySelector(selector);
const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
let currency = "IDR";
const money = (value) => value == null ? "Belum lengkap" : new Intl.NumberFormat("id-ID", { style: "currency", currency, maximumFractionDigits: currency === "IDR" ? 0 : 2 }).format(value);
const ratio = (value) => value == null ? "Belum dapat dihitung" : `${value.toLocaleString("id-ID", { maximumFractionDigits: 2 })}×`;

export function createAdsReviewPanel({ api }) {
  let data;
  let busy = false;
  let loading = false;
  let sequence = 0;
  const message = (text, error = false) => { $("#adsReviewMessage").textContent = text; $("#adsReviewMessage").dataset.error = String(error); };
  function controls() {
    $("#adsReviewShop").disabled = busy || loading || !data?.shops.length;
    document.querySelectorAll("#adsReviewSettings input, #adsReviewSettings select, #adsReviewSettings button").forEach((element) => { element.disabled = busy || loading || !data?.writable; });
    $("#adsReviewRun").disabled = busy || loading || !data?.writable || !data?.configured;
    document.querySelectorAll("#adsReviewProposals button").forEach((button) => { button.disabled = busy || loading || !data?.writable; });
  }
  function render() {
    currency = data.currency || "IDR";
    document.querySelectorAll("[data-review-currency]").forEach((element) => { element.textContent = currency; });
    $("#adsReviewShop").innerHTML = data.shops.map((shop) => `<option value="${escape(shop.id)}">${escape(shop.name)}</option>`).join("");
    $("#adsReviewShop").value = data.selectedShopId;
    $("#adsReviewEmpty").hidden = data.shops.length > 0;
    $("#adsReviewWorkspace").hidden = !data.shops.length;
    $("#adsReviewStatus").textContent = !data.writable ? "Penyimpanan aturan online belum aktif" : data.rules.enabled ? (data.scheduleMode === "on_open" ? "Evaluasi saat panel dibuka · maksimal sekali per jam" : "Evaluasi otomatis aktif · setiap 60 menit") : "Evaluasi manual";
    $("#adsReviewScheduleLabel").textContent = data.scheduleMode === "on_open" ? "Evaluasi ulang saat panel dibuka (maksimal sekali per jam)" : "Evaluasi otomatis setiap 60 menit selama server lokal berjalan";
    const form = $("#adsReviewSettings");
    for (const name of ["targetRoas", "dailyBudget", "minSpend", "days"]) form.elements[name].value = data.rules[name] ?? "";
    form.elements.enabled.checked = data.rules.enabled;
    const report = data.report;
    $("#adsReviewSnapshot").textContent = report ? `Snapshot ${new Date(report.evaluatedAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB · ${report.from} sampai ${report.to} · Biaya ${money(report.expense)} · ROAS ${ratio(report.roas)}` : "Belum ada hasil evaluasi tersimpan. Simpan aturan, lalu pilih Evaluasi sekarang.";
    $("#adsReviewChecks").innerHTML = report ? `<thead><tr><th>Hasil</th><th>Temuan</th><th>Langkah peninjauan</th></tr></thead><tbody>${report.checks.map((check) => `<tr><td>${check.severity === "review" ? "Perlu ditinjau" : "Informasi"}</td><td>${escape(check.finding)}</td><td>${escape(check.action)}</td></tr>`).join("")}</tbody>` : "";
    $("#adsReviewProposals").innerHTML = `<thead><tr><th>Kampanye</th><th>Biaya periode</th><th>ROAS</th><th>Perubahan rencana</th><th>Persetujuan</th></tr></thead><tbody>${report?.proposals?.map((proposal) => `<tr><td>${escape(proposal.campaignName)}<div class="muted small">ID ${escape(proposal.campaignId)}</div></td><td>${money(proposal.expense)}</td><td>${ratio(proposal.roas)} / target ${ratio(proposal.targetRoas)}</td><td>Berjalan menjadi dijeda</td><td>${proposal.decision ? `${proposal.decision.decision === "approved" ? "Disetujui" : "Ditolak"}<div class="muted small">Belum diterapkan ke Shopee</div>` : `<button class="btn" data-decision="approved" data-proposal="${escape(proposal.id)}" aria-label="Setujui rencana jeda ${escape(proposal.campaignName)}">Setujui rencana</button> <button class="btn" data-decision="rejected" data-proposal="${escape(proposal.id)}" aria-label="Tolak rencana jeda ${escape(proposal.campaignName)}">Tolak</button>`}</td></tr>`).join("") || '<tr><td colspan="5">Belum ada rencana perubahan. Data kampanye API yang lengkap diperlukan; data impor tidak dipakai untuk menyusun perubahan kampanye.</td></tr>'}</tbody>`;
    controls();
  }
  async function load(shopId = $("#adsReviewShop").value) {
    const request = ++sequence;
    loading = true;
    controls();
    try {
      const result = await api(`/api/ads/review${shopId ? `?shopId=${encodeURIComponent(shopId)}` : ""}`);
      if (request !== sequence) return;
      data = result;
      render();
    } finally { if (request === sequence) { loading = false; controls(); } }
  }
  async function mutate(endpoint, payload, success) {
    if (busy || loading) return;
    const shopId = data.selectedShopId;
    busy = true;
    controls();
    message("Memproses…");
    try {
      await api(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shopId, ...payload }) });
      await load(shopId);
      message(success);
    } catch (error) { message(error.message, true); }
    finally { busy = false; controls(); }
  }
  $("#adsReviewShop").addEventListener("change", () => { message(""); load().catch((error) => message(error.message, true)); });
  $("#adsReviewSettings").addEventListener("submit", (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.target));
    values.enabled = event.target.elements.enabled.checked;
    mutate("/api/ads/review/settings", values, "Aturan disimpan. Anggaran dan status kampanye Shopee tidak berubah.");
  });
  $("#adsReviewRun").addEventListener("click", () => mutate("/api/ads/review/run", {}, "Evaluasi selesai. Tinjau temuan dan rencana perubahan di bawah."));
  $("#adsReviewProposals").addEventListener("click", (event) => {
    const button = event.target.closest("[data-proposal]");
    if (!button) return;
    mutate("/api/ads/review/decision", { proposalId: button.dataset.proposal, decision: button.dataset.decision }, "Keputusan dicatat. Tidak ada perubahan yang diterapkan ke Shopee.");
  });
  return { load };
}
