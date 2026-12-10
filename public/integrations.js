const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const moduleNames = { penjualan: "Penjualan", produk: "Produk", promosi: "Promosi", laporan: "Laporan", iklan: "Iklan", affiliate: "Affiliate AMS", brand: "Brand Portal" };
const shortNames = { affiliate: "Affiliate", ads: "Ads Monitoring", brand: "Brand Portal" };

export function createIntegrationPanel({ api }) {
  const root = document.querySelector("#integrationList");
  const message = document.querySelector("#integrationMessage");
  let sequence = 0, snapshot = null, fetchedAt = 0, pending;
  async function catalog(force = false) {
    if (!force && snapshot && Date.now() - fetchedAt < 30000) return snapshot;
    if (!pending) pending = api("/api/applications").then((data) => { snapshot = data.applications; fetchedAt = Date.now(); return snapshot; }).finally(() => { pending = null; });
    return pending;
  }
  function card(item) {
    const primary = item.kind === "seller";
    const title = shortNames[item.kind];
    const available = item.endpoints.filter((row) => row.state === "available").length;
    const allowed = item.authorizationSupported && item.configured && item.writable && item.callbackConfigured;
    const action = primary ? '<button class="btn" type="button" data-primary>Hubungkan toko utama</button>' : `<button class="btn ${allowed && !item.shops.length ? "primary" : ""}" type="button" data-authorize="${item.kind}" ${allowed ? "" : "disabled"}>${item.authorizationSupported ? `Otorisasi ${title}` : "Integrasi belum tersedia"}</button>`;
    return `<section class="integration-item" aria-labelledby="integration-${item.kind}">
      <div class="card-head"><div><h3 id="integration-${item.kind}">${escape(item.title || item.name)}</h3><p class="section-description">${escape(item.name)} · ${escape(item.environment)}</p><p class="section-description">${escape(item.category)}</p></div>${action}</div>
      <p>${escape(item.purpose)}</p>
      <dl class="integration-facts"><div><dt>Partner ID</dt><dd>${escape(item.partnerId)}</dd></div><div><dt>Kredensial</dt><dd>${item.configured ? "Tersedia" : "Belum disiapkan"}</dd></div><div><dt>${escape(item.resourceLabel)}</dt><dd>${item.shops.length ? `${item.shops.length} diotorisasi` : "Belum diotorisasi"}</dd></div><div><dt>Pembacaan API</dt><dd>${available ? `${available} endpoint terbaca` : item.endpoints.length ? "Perlu diperiksa kembali" : "Belum diperiksa"}</dd></div></dl>
      <div class="integration-links">${item.modules.map((tab) => `<a href="#${escape(tab)}">Buka ${moduleNames[tab]}</a>`).join("")}</div>
      ${item.shops.length ? `<details><summary>Toko yang diotorisasi</summary><ul>${item.shops.map((shop) => `<li>${escape(shop.name)} <span class="muted">(${escape(shop.shopId)})</span></li>`).join("")}</ul></details>` : ""}
      ${primary ? "" : `<details><summary>${item.configured ? "Ganti kredensial" : "Atur kredensial"}</summary><form class="form integration-form" data-integration="${item.kind}"><label>Live Partner ID<input class="input" name="partnerId" type="number" min="1" step="1" value="${escape(item.partnerId)}" readonly required /></label><label>Live API Partner Key<input class="input" name="partnerKey" type="password" autocomplete="off" spellcheck="false" maxlength="260" placeholder="Masukkan Partner Key aplikasi ini" required ${item.writable ? "" : "disabled"} /><span class="field-help">Disimpan terenkripsi. Nilai key tidak ditampilkan kembali.</span></label><button class="btn" type="submit" ${item.writable ? "" : "disabled"}>Simpan kredensial ${title}</button><p class="small muted" role="status" data-form-message></p></form></details>`}
      <p class="small muted">${escape(item.limitation)}</p>
    </section>`;
  }
  async function load() {
    const current = ++sequence;
    try {
      const apps = await catalog(true);
      if (current !== sequence) return;
      const drafts = new Map([...root.querySelectorAll("form[data-integration]")].map((form) => [form.dataset.integration, { key: form.elements.partnerKey.value, open: form.closest("details").open }]));
      root.innerHTML = apps.map(card).join("");
      for (const form of root.querySelectorAll("form[data-integration]")) {
        const draft = drafts.get(form.dataset.integration);
        if (draft) { form.elements.partnerKey.value = draft.key; form.closest("details").open = draft.open; }
      }
    }
    catch (error) { message.textContent = `${error.message} Gunakan Muat koneksi untuk mencoba kembali.`; }
  }
  async function context(tab) {
    const apps = await catalog();
    const active = location.hash === "#connections" ? "toko" : location.hash.slice(1) || "penjualan";
    if (active !== tab) return;
    const item = apps.find((app) => app.modules.includes(tab));
    const box = document.querySelector("#moduleSource");
    box.hidden = !item || tab === "toko";
    if (!item || tab === "toko") return;
    box.innerHTML = `<strong>${escape(item.category)}</strong><span>${escape(item.name)} · Partner ${escape(item.partnerId)} · ${item.shops.length} ${escape(item.resourceLabel).toLowerCase()} diotorisasi</span><a href="#connections">Kelola koneksi</a>${tab === "affiliate" ? `<p>${escape(item.limitation)}</p>` : ""}${["iklan", "laporan"].includes(tab) ? '<p>Data iklan mengikuti koneksi Ads Monitoring pada toko yang diotorisasi; penjualan mengikuti API toko utama.</p>' : ""}`;
    if (tab === "brand") {
      document.querySelector("#brandStatus").textContent = item.configured ? "Kredensial tersedia. Integrasi analitik belum aktif." : "Kredensial Brand Portal belum disiapkan.";
      document.querySelector("#brandLimitation").textContent = item.limitation;
    }
  }
  root.addEventListener("submit", async (event) => {
    const form = event.target.closest("[data-integration]");
    if (!form) return;
    event.preventDefault();
    const button = form.querySelector("button");
    const note = form.querySelector("[data-form-message]");
    button.disabled = true; note.textContent = "Menyimpan kredensial…";
    try {
      const result = await api("/api/integrations/credentials", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: form.dataset.integration, partnerId: Number(form.elements.partnerId.value), partnerKey: form.elements.partnerKey.value.trim() }) });
      form.elements.partnerKey.value = "";
      message.textContent = result.authorizationSupported ? "Kredensial disimpan. Lanjutkan dengan Otorisasi untuk menghubungkan toko ke aplikasi ini." : "Kredensial disimpan. Integrasi Brand Portal tetap menunggu verifikasi alur otorisasi dan endpoint.";
      await load();
    } catch (error) { note.textContent = error.message; }
    finally { button.disabled = false; }
  });
  root.addEventListener("click", async (event) => {
    if (event.target.closest("[data-primary]")) { const target = document.querySelector("#connectBox"); target.scrollIntoView({ block: "center" }); target.focus(); return; }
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
  return { load, context };
}
