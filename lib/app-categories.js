export const SELLER_APP = {
  kind: "seller", name: "Sunrise Ads APP", category: "Seller In House System", resourceLabel: "Toko penjual",
  purpose: "Penjualan, produk, promosi dan laporan operasional toko.", modules: ["penjualan", "produk", "promosi", "laporan"],
};

export const ADDITIONAL_APPS = {
  affiliate: {
    name: "Sunrise Ads Affiliate", title: "API Affiliate", category: "Affiliate Marketing Solution Management", resourceLabel: "Toko AMS",
    purpose: "Otorisasi AMS serta pengelolaan kandidat dan rencana kolaborasi per toko.", modules: ["affiliate"], authorizationSupported: true,
    limitation: "Kandidat dan antrean adalah rencana internal. Pengiriman undangan dan pembacaan performa AMS belum dihubungkan ke endpoint resmi.",
  },
  ads: {
    name: "Sunrise App Ads Monitoring", title: "API Ads Monitoring", category: "Ads Service", resourceLabel: "Toko pengiklan",
    purpose: "Biaya, omzet iklan, ROAS, saldo dan performa kampanye.", modules: ["iklan"], authorizationSupported: true,
    limitation: "Pemantauan dan evaluasi tersedia. Persetujuan rencana tidak mengubah kampanye di Shopee.",
  },
  brand: {
    name: "Sunrise App", title: "Brand Portal", category: "Brand Portal Service", resourceLabel: "Akun Brand Portal",
    purpose: "Analitik brand melalui integrasi Brand Portal yang terpisah.", modules: ["brand"], authorizationSupported: false,
    limitation: "Alur otorisasi dan endpoint Brand Portal belum diverifikasi. Aplikasi ini tidak memakai otorisasi toko penjual untuk Brand Portal.",
  },
};

export function affiliateShopCatalog(primary, authorized) {
  const connected = new Map(authorized.map((shop) => [Number(shop.shopId), shop]));
  const shops = primary.filter((shop) => shop.source !== "demo").map((shop) => ({ ...shop, amsAuthorized: connected.has(Number(shop.shopId)) }));
  for (const shop of authorized) if (!shops.some((existing) => Number(existing.shopId) === Number(shop.shopId))) shops.push({ ...shop, id: `shopee-${shop.shopId}`, source: "api", amsAuthorized: true });
  return shops;
}
