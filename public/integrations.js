const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function createIntegrationPanel({ api }) {
  const root = document.querySelector("#integrationList");
  const message = document.querySelector("#integrationMessage");
  let sequence = 0;
  async function load() {
    const current = ++sequence;
    try {
      const data = await api("/api/integrations");
      if (current !== sequence) return;
      root.innerHTML = data.integrations.map((item) => {
        const title = item.kind === "ads" ? "Ads Monitoring" : "Affiliate";
        const available = item.endpoints.filter((row) => row.state === "available").length;
        return `<section class="integration-item" aria-labelledby="integration-${item.kind}">
          <div class="card-head"><div><h3 id="integration-${item.kind}">${escape(item.name)}</h3><p class="section-description">${escape(item.category)} · Live</p></div><button class="btn ${item.configured && !item.shops.length ? "primary" : ""}" type="button" data-authorize="${item.kind}" ${item.configured && item.writable && item.callbackConfigured ? "" : "disabled"}>Otorisasi ${title}</button></div>
          <dl class="integration-facts"><div><dt>Partner ID</dt><dd>${escape(item.partnerId)}</dd></div><div><dt>Kredensial</dt><dd>${item.configured ? "Tersedia" : "Belum disiapkan"}</dd></div><div><dt>Otorisasi</dt><dd>${item.shops.length ? `${item.shops.length} toko` : "Belum diotorisasi"}</dd></div><div><dt>Pembacaan API</dt><dd>${available ? `${available} endpoint terbaca` : item.endpoints.length ? "Perlu diperiksa kembali" : "Belum diperiksa"}</dd></div></dl>
          ${item.shops.length ? `<details><summary>Toko yang diotorisasi</summary><ul>${item.shops.map((shop) => `<li>${escape(shop.name)} <span class="muted">(${escape(shop.shopId)})</span></li>`).join("")}</ul></details>` : ""}
          <details><summary>${item.configured ? "Ganti kredensial" : "Atur kredensial"}</summary><form class="form integration-form" data-integration="${item.kind}"><label>Live Partner ID<input class="input" name="partnerId" type="number" min="1" step="1" value="${escape(item.partnerId)}" required ${item.writable ? "" : "disabled"} /></label><label>Live API Partner Key<input class="input" name="partnerKey" type="password" autocomplete="off" spellcheck="false" maxlength="260" placeholder="Masukkan Partner Key aplikasi ini" required ${item.writable ? "" : "disabled"} /><span class="field-help">Disimpan terenkripsi. Nilai key tidak ditampilkan kembali.</span></label><button class="btn" type="submit" ${item.writable ? "" : "disabled"}>Simpan kredensial ${title}</button><p class="small muted" role="status" data-form-message></p></form></details>
          <p class="small muted">${!item.writable ? "Penyimpanan integrasi belum siap. Hubungi pengelola dashboard." : !item.callbackConfigured ? "Callback aplikasi belum dikonfigurasi." : item.kind === "affiliate" ? "Pengiriman undangan AMS otomatis belum aktif. Otorisasi tidak mengirim undangan." : "Toko yang belum diotorisasi di integrasi ini tetap memakai koneksi toko utama."}</p>
        </section>`;
      }).join("");
    } catch (error) { message.textContent = `${error.message} Gunakan Muat integrasi untuk mencoba kembali.`; }
  }
  root.addEventListener("submit", async (event) => {
    const form = event.target.closest("[data-integration]");
    if (!form) return;
    event.preventDefault();
    const button = form.querySelector("button");
    const note = form.querySelector("[data-form-message]");
    button.disabled = true; note.textContent = "Menyimpan kredensial…";
    try {
      await api("/api/integrations/credentials", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: form.dataset.integration, partnerId: Number(form.elements.partnerId.value), partnerKey: form.elements.partnerKey.value.trim() }) });
      form.elements.partnerKey.value = "";
      message.textContent = "Kredensial disimpan. Lanjutkan dengan Otorisasi untuk menghubungkan toko ke aplikasi ini.";
      await load();
    } catch (error) { note.textContent = error.message; }
    finally { button.disabled = false; }
  });
  root.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-authorize]");
    if (!button) return;
    button.disabled = true;
    try { const { url } = await api(`/api/integrations/auth?kind=${button.dataset.authorize}`); location.assign(url); }
    catch (error) { message.textContent = error.message; button.disabled = false; }
  });
  document.querySelector("#refreshIntegrations").onclick = async (event) => {
    event.currentTarget.disabled = true; message.textContent = "";
    try { await load(); } finally { document.querySelector("#refreshIntegrations").disabled = false; }
  };
  return { load };
}
