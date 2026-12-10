const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const date = (value) => value ? new Date(value).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" }) + " WIB" : "Belum ada";
const statusLabel = { NORMAL: "Aktif", UNLIST: "Diarsipkan", BANNED: "Diblokir", REVIEWING: "Ditinjau" };
const number = (value) => value == null ? "Belum tersedia" : Number(value).toLocaleString("id-ID");
const trigger = (result) => result.trigger === "automatic" ? " · Otomatis" : result.trigger === "manual" ? " · Manual" : "";
export function createProductsPanel({ api }) {
  const $ = (id) => document.getElementById(id);
  let data = null, page = { items: [], nextOffset: null, offset: 0, total: 0 }, offsets = [0], selected = new Map(), saved = "", busy = false, request = 0;
  const post = (url, body) => api(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const draft = () => JSON.stringify({ itemIds: [...selected.keys()], enabled: $("productAutoBoost").checked });
  function controls() {
    $("productSelectedCount").textContent = `${selected.size} dari maksimal 5 dipilih`;
    $("productSave").disabled = busy || !data?.selectedShopId;
    $("productBoostNow").disabled = busy || !selected.size || draft() !== saved || (data?.rule.nextRunAt || 0) > Date.now();
    $("productAutoBoost").disabled = busy || (!data?.scheduler.ready && !data?.rule.enabled) || !data?.selectedShopId;
    $("productShop").disabled = busy || !data?.shops.length;
    $("productStatus").disabled = busy || !data?.selectedShopId;
    $("productPrevious").disabled = busy || offsets.length < 2;
    $("productRepairScheduler").disabled = busy;
    $("productNext").disabled = busy || page.nextOffset === null;
    $("productSelection").innerHTML = selected.size ? `<ul class="product-selection">${[...selected].map(([id,item]) => `<li><span>${escape(item.name)} <span class="muted small">${id}</span><small class="muted product-metrics">Terjual: ${escape(number(item.sold))} · Stok: ${escape(number(item.stock))}</small></span><button type="button" class="btn" data-remove-product="${id}" aria-label="Hapus ${escape(item.name)} dari pilihan" ${busy ? "disabled" : ""}>Hapus</button></li>`).join("")}</ul>` : '<p class="muted">Belum ada produk dipilih. Centang produk pada daftar di bawah.</p>';
  }
  function renderTable() {
    const query = $("productSearch").value.trim().toLowerCase();
    const sort = $("productSort").value;
    const items = page.items.filter((item) => `${item.name} ${item.sku} ${item.id}`.toLowerCase().includes(query)).sort((a,b) => sort === "name" ? a.name.localeCompare(b.name,"id") : (b[sort] ?? -1) - (a[sort] ?? -1));
    const price = (item) => item.price === null ? "—" : item.currency ? new Intl.NumberFormat("id-ID", { style: "currency", currency: item.currency }).format(item.price) : String(item.price);
    $("productTable").innerHTML = `<thead><tr><th>Pilih</th><th>Produk</th><th>Terjual (Shopee)</th><th>Stok</th><th>Dilihat</th><th>Rating</th><th>Harga</th><th>SKU</th><th>Status</th></tr></thead><tbody>${items.map((item) => `<tr><td><label class="product-pick"><input type="checkbox" data-product-id="${item.id}" aria-label="Pilih ${escape(item.name)}" ${selected.has(item.id) ? "checked" : ""} ${busy || item.status !== "NORMAL" || (!selected.has(item.id) && selected.size >= 5) ? "disabled" : ""} /></label></td><td><strong>${escape(item.name)}</strong><div class="small muted">${item.id}</div></td><td>${escape(number(item.sold))}</td><td>${escape(number(item.stock))}</td><td>${escape(number(item.views))}</td><td>${escape(number(item.rating))}</td><td>${escape(price(item))}</td><td>${escape(item.sku || "—")}</td><td>${escape(statusLabel[item.status] || item.status)}</td></tr>`).join("") || '<tr><td colspan="9">Tidak ada produk pada halaman atau pencarian ini.</td></tr>'}</tbody>`;
    const missingSales = page.items.some((item) => item.salesWarning);
    $("productSalesWarning").hidden = !missingSales;
    $("productSalesWarning").textContent = missingSales ? "Sebagian data penjualan belum tersedia. Nilai yang tidak tersedia tidak dianggap nol. " + (page.items.find((item) => item.salesWarning)?.salesWarning || "") : "";
    $("productPage").textContent = page.items.length ? `${page.offset + 1}–${page.offset + page.items.length}${page.total !== null ? ` dari ${page.total}` : ""}` : "0 produk";
    controls();
  }
  function renderSettings() {
    $("productAutoBoost").checked = data.rule.enabled;
    $("productScheduler").textContent = `${data.scheduler.message}${data.lastTickAt ? ` Pemeriksaan terakhir: ${date(data.lastTickAt)}.` : " Belum ada pemeriksaan worker tercatat."}`;
    $("productRepairScheduler").hidden = data.scheduler.mode === "local" || (data.scheduler.mode === "supabase" && data.scheduler.ready);
    $("productSchedulerAdmin").hidden = !data.schedulerInstallation?.requiresAdmin;
    $("productSchedulerSql").value = data.schedulerInstallation?.adminSql || "";
    $("productNextRun").textContent = data.rule.enabled ? `Jadwal berikutnya: ${date(data.rule.nextRunAt)}.${data.rule.lastAttemptAt ? "" : " Proses pertama dijalankan pada pemeriksaan worker berikutnya."}` : "Jadwal otomatis tidak aktif.";
    const result = data.rule.lastResult;
    $("productResult").textContent = result ? `${date(result.at)}${trigger(result)} · ${result.message}${result.failed?.length ? " " + result.failed.map((item) => `${item.id}: ${item.reason}`).join("; ") : ""}${result.note ? " " + result.note : ""}` : "Belum ada proses naikkan produk.";
    $("productHistory").innerHTML = (data.rule.history || []).map((result) => `<p>${escape(date(result.at))}${trigger(result)} · ${escape(result.message)}</p>`).join("") || '<p class="muted">Belum ada riwayat.</p>';
    saved = JSON.stringify({itemIds:data.rule.itemIds,enabled:data.rule.enabled}); controls();
  }
  async function loadPage(offset = 0) {
    if (!data?.selectedShopId) { page = { items: [], nextOffset: null, offset: 0, total: 0 }; renderTable(); return; }
    page = await api(`/api/products?shopId=${encodeURIComponent(data.selectedShopId)}&offset=${offset}&status=${$("productStatus").value}`);
    renderTable();
  }
  async function work(fn) {
    if (busy) return;
    busy = true; controls(); $("productsPanel").setAttribute("aria-busy", "true"); $("productMessage").textContent = "Memuat…";
    try { await fn(); $("productMessage").textContent = ""; }
    catch (error) { $("productMessage").textContent = error.message; }
    finally { busy = false; renderTable(); $("productsPanel").setAttribute("aria-busy", "false"); }
  }
  async function load(shopId = $("productShop").value) {
    return work(async () => {
      const token = ++request;
      page = { items: [], nextOffset: null, offset: 0, total: 0 }; selected.clear(); data = null;
      renderTable();
      data = await api(`/api/products/settings${shopId ? `?shopId=${encodeURIComponent(shopId)}` : ""}`);
      if (token !== request) return;
      $("productShop").innerHTML = data.shops.length ? data.shops.map((shop) => `<option value="${escape(shop.id)}">${escape(shop.name)}</option>`).join("") : '<option value="">Belum ada toko API</option>';
      $("productShop").value = data.selectedShopId || "";
      selected = new Map(data.rule.itemIds.map((id) => [id, { id, name: `Produk ${id}` }]));
      offsets = [0]; $("productSearch").value = "";
      renderSettings();
      if (selected.size) {
        try { const result = await api(`/api/products/selected?shopId=${encodeURIComponent(data.selectedShopId)}`); result.items.forEach((item) => selected.set(item.id,item)); }
        catch { /* Keep saved IDs removable even if their product details are unavailable. */ }
      }
      await loadPage();
      if (!data.selectedShopId) $("productResult").textContent = "Hubungkan toko melalui Koneksi API untuk melihat produk asli. Tidak ada produk contoh yang dinaikkan.";
    });
  }
  $("productShop").addEventListener("change", () => load());
  $("productStatus").addEventListener("change", () => work(async () => { offsets = [0]; await loadPage(); }));
  $("productSearch").addEventListener("input", renderTable);
  $("productSort").addEventListener("change", renderTable);
  $("productAutoBoost").addEventListener("change", controls);
  $("productRepairScheduler").addEventListener("click", () => work(async () => {
    const dirty = draft() !== saved; const enabledDraft = $("productAutoBoost").checked;
    $("productRepairMessage").textContent = "Memasang pemicu jadwal Supabase…";
    try {
      const result=await post("/api/products/scheduler/repair",{});
      data=await api(`/api/products/settings?shopId=${encodeURIComponent(data.selectedShopId || "")}`);
      renderSettings(); if (dirty) $("productAutoBoost").checked=enabledDraft;
      $("productRepairMessage").textContent=result.message;
    } catch(error) { $("productRepairMessage").textContent=error.message; throw error; }
  }));
  $("productTable").addEventListener("change", (event) => {
    const input = event.target.closest("[data-product-id]"); if (!input) return;
    const id = Number(input.dataset.productId);
    if (input.checked && selected.size < 5) selected.set(id,page.items.find((item) => item.id === id)); else selected.delete(id);
    renderTable();
    $("productTable").querySelector(`[data-product-id="${id}"]`)?.focus();
  });
  $("productSelection").addEventListener("click", (event) => { const button = event.target.closest("[data-remove-product]"); if (button) { selected.delete(Number(button.dataset.removeProduct)); renderTable(); } });
  $("productPrevious").addEventListener("click", () => work(async () => { offsets.pop(); await loadPage(offsets.at(-1)); }));
  $("productNext").addEventListener("click", () => work(async () => { const offset = page.nextOffset; await loadPage(offset); offsets.push(offset); }));
  $("productBoostForm").addEventListener("submit", (event) => { event.preventDefault(); work(async () => {
    data = { ...data, ...await post("/api/products/settings", { shopId: data.selectedShopId, enabled: $("productAutoBoost").checked, itemIds: [...selected.keys()] }) };
    renderSettings(); $("productResult").textContent = "Pengaturan disimpan. " + $("productResult").textContent;
  }); });
  $("productBoostNow").addEventListener("click", () => work(async () => {
    await post("/api/products/boost", { shopId: data.selectedShopId });
    data = await api(`/api/products/settings?shopId=${encodeURIComponent(data.selectedShopId)}`); renderSettings();
  }));
  return { load };
}
