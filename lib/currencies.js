export const REGION_CURRENCY = { ID: "IDR", MY: "MYR", SG: "SGD", PH: "PHP", TH: "THB", VN: "VND", TW: "TWD", BR: "BRL" };
export function shopCurrency(shop) {
  if (["demo", "import"].includes(shop.source)) return shop.currency || "IDR";
  if (shop.currency && Object.values(REGION_CURRENCY).includes(shop.currency)) return shop.currency;
  if (shop.region && REGION_CURRENCY[shop.region]) return REGION_CURRENCY[shop.region];
  return shop.source === "api" || shop.platform === "shopee" ? null : "IDR";
}
export function assertSingleCurrency(shops) {
  const currencies = new Set(shops.map(shopCurrency));
  if (currencies.has(null)) throw Object.assign(new Error("Wilayah toko belum tersedia. Perbarui info toko di Kelola toko sebelum menghitung nilai uang."), { status: 409 });
  if (currencies.size > 1) throw Object.assign(new Error("Pilih toko dengan mata uang yang sama. Nilai antar mata uang tidak dijumlahkan."), { status: 400 });
  return [...currencies][0] || "IDR";
}
