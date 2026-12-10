const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const markets = {
  ID: ["Indonesia", "https://seller.shopee.co.id"], MY: ["Malaysia", "https://seller.shopee.com.my"],
  TH: ["Thailand", "https://seller.shopee.co.th"], PH: ["Filipina", "https://seller.shopee.ph"],
  SG: ["Singapura", "https://seller.shopee.sg"], VN: ["Vietnam", "https://seller.shopee.vn"],
  TW: ["Taiwan", "https://seller.shopee.tw"], BR: ["Brasil", "https://seller.shopee.com.br"],
};

export function createShopChatPanel() {
  const root = document.querySelector("#chatShopList");
  const search = document.querySelector("#chatShopSearch");
  let shops = [];
  function render() {
    const query = search.value.trim().toLowerCase();
    const filtered = shops.filter((shop) => `${shop.name} ${shop.username || ""} ${shop.shopId} ${shop.region || ""}`.toLowerCase().includes(query));
    document.querySelector("#chatShopCount").textContent = `${filtered.length} dari ${shops.length} toko terhubung`;
    root.innerHTML = filtered.map((shop) => {
      const market = Object.hasOwn(markets, shop.region) ? markets[shop.region] : null;
      return `<section class="chat-shop" aria-label="${escape(shop.name)}"><div><h2>${escape(shop.name)}</h2><p class="muted small">ID toko ${escape(shop.shopId)} · ${escape(market?.[0] || "Wilayah belum tersedia")}</p>${shop.username ? `<p class="small muted">${escape(shop.username)}</p>` : ""}</div><div class="chat-shop-actions">${market ? `<a class="btn primary" href="${market[1]}/webchat" target="_blank" rel="noopener noreferrer" aria-label="Buka Chat Shopee untuk ${escape(shop.name)}, tab baru">Buka Chat Shopee</a><a class="btn" href="${market[1]}" target="_blank" rel="noopener noreferrer">Seller Centre</a>` : '<a class="btn" href="#connections">Perbarui info toko</a>'}</div></section>`;
    }).join("") || (shops.length ? '<p class="empty">Tidak ada toko yang cocok dengan pencarian.</p>' : '<p class="empty">Belum ada toko API yang terhubung. <a href="#connections">Hubungkan toko</a> untuk menampilkan akses chat sesuai wilayahnya.</p>');
  }
  search.addEventListener("input", render);
  return { load(status) { shops = status.shops.filter((shop) => shop.source === "api"); render(); } };
}
