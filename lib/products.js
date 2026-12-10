import { call } from "./shopee.js";

const fail = (message) => Object.assign(new Error(message), { status: 400 });
export function productIds(value) {
  if (!Array.isArray(value) || value.length > 5 || value.some((id) => !Number.isSafeInteger(id) || id <= 0) || new Set(value).size !== value.length) throw fail("Pilih maksimal 5 produk berbeda dengan ID yang valid.");
  return value;
}

export function createProductClient(invoke = call) {
  async function details(shop, ids, withSales = true) {
    if (!ids.length) return [];
    const data = await invoke(shop, "GET", "/api/v2/product/get_item_base_info", { item_id_list: ids });
    if (!Array.isArray(data.item_list)) throw fail("Detail produk belum dikembalikan oleh Shopee.");
    let sales = [], salesWarning = null;
    if (withSales) {
      try {
        const extra = await invoke(shop, "GET", "/api/v2/product/get_item_extra_info", { item_id_list: ids });
        if (!Array.isArray(extra.item_list)) throw fail("Data penjualan produk belum dikembalikan oleh Shopee.");
        sales = extra.item_list;
      } catch (error) { salesWarning = String(error.message).slice(0,500); }
    }
    return data.item_list.map((item) => {
      const extra = sales.find((entry) => entry.item_id === item.item_id);
      const metric = (value) => Number.isFinite(value) && value >= 0 ? value : null;
      return {
      id: item.item_id, name: item.item_name || String(item.item_id), sku: item.item_sku || "", status: item.item_status,
      currency: item.price_info?.[0]?.currency || shop.currency || "",
      price: item.price_info?.[0]?.current_price ?? null,
      stock: item.stock_info_v2?.summary_info?.total_available_stock ?? item.stock_info?.[0]?.current_stock ?? null,
      sold: metric(extra?.sale), views: metric(extra?.views), rating: metric(extra?.rating_star),
      salesWarning: salesWarning || (withSales && metric(extra?.sale) === null ? "Angka terjual belum tersedia untuk produk ini." : null),
    }; });
  }
  async function validate(shop, ids) {
    productIds(ids);
    const items = await details(shop, ids, false);
    if (ids.some((id) => !items.some((item) => item.id === id && item.status === "NORMAL"))) throw fail("Pilihan harus berupa produk aktif milik toko ini. Muat ulang daftar produk.");
    if (items.some((item) => item.stock === 0)) throw fail("Ada produk yang stoknya habis. Perbarui pilihan sebelum menaikkan produk.");
    return items;
  }
  return {
    details, validate,
    async list(shop, offset = 0, status = "NORMAL") {
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000 || !["NORMAL", "UNLIST", "BANNED", "REVIEWING"].includes(status)) throw fail("Halaman atau status produk tidak valid.");
      const data = await invoke(shop, "GET", "/api/v2/product/get_item_list", { offset, page_size: 50, item_status: status });
      if (!Array.isArray(data.item)) throw fail("Daftar produk belum dikembalikan oleh Shopee.");
      const items = await details(shop, data.item.map((item) => item.item_id));
      const nextOffset = data.has_next_page && Number.isSafeInteger(data.next_offset) && data.next_offset > offset ? data.next_offset : null;
      return { items, total: data.total_count ?? null, nextOffset, offset, status };
    },
    async active(shop) {
      const data = await invoke(shop, "GET", "/api/v2/product/get_boosted_list");
      if (!Array.isArray(data.item_list)) throw fail("Status cooldown belum dikembalikan oleh Shopee; proses ditahan.");
      if (data.item_list.some((item) => !Number.isSafeInteger(item.item_id) || !Number.isFinite(item.cool_down_second) || item.cool_down_second < 0)) throw fail("Status cooldown Shopee belum lengkap; proses ditahan.");
      return data.item_list.filter((item) => item.cool_down_second > 0).map((item) => ({ id: item.item_id, seconds: item.cool_down_second }));
    },
    // A timeout can occur after Shopee applied the write. Do not retry the POST.
    boost: (shop, ids) => invoke(shop, "POST", "/api/v2/product/boost_item", { item_id_list: ids }, Infinity),
  };
}
