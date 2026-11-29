import { call } from "./shopee.js";

// Promosi yang sedang berjalan & akan datang di satu toko.
// Setiap jenis promosi diambil terpisah; kalau satu gagal (mis. izin API belum aktif),
// jenis lain tetap tampil dan errornya dilaporkan.

const norm = (type, status, x) => ({
  type,
  status,
  id: x.id,
  name: x.name || "(tanpa nama)",
  start: x.start ? x.start * 1000 : null,
  end: x.end ? x.end * 1000 : null,
  detail: x.detail ?? "",
});

async function paged(fetchPage, max = 5) {
  const out = [];
  for (let page = 1; page <= max; page++) {
    const { list, more } = await fetchPage(page);
    out.push(...list);
    if (!more) break;
  }
  return out;
}

const SOURCES = {
  discount: async (shop) => {
    const out = [];
    for (const status of ["ongoing", "upcoming"]) {
      const list = await paged(async (page_no) => {
        const r = await call(shop, "GET", "/api/v2/discount/get_discount_list", {
          discount_status: status,
          page_no,
          page_size: 100,
        });
        return { list: r.discount_list ?? [], more: r.more };
      });
      for (const d of list)
        out.push(norm("Diskon", status, { id: d.discount_id, name: d.discount_name, start: d.start_time, end: d.end_time }));
    }
    return out;
  },

  voucher: async (shop) => {
    const out = [];
    for (const status of ["ongoing", "upcoming"]) {
      const list = await paged(async (page_no) => {
        const r = await call(shop, "GET", "/api/v2/voucher/get_voucher_list", {
          status,
          page_no,
          page_size: 100,
        });
        return { list: r.voucher_list ?? [], more: r.more };
      });
      for (const v of list) {
        const value = v.percentage ? `${v.percentage}%` : v.discount_amount ? `Rp${Number(v.discount_amount).toLocaleString("id-ID")}` : "";
        const usage = v.usage_quantity ? ` · terpakai ${v.current_usage ?? 0}/${v.usage_quantity}` : "";
        out.push(
          norm("Voucher", status, {
            id: v.voucher_id,
            name: `${v.voucher_name ?? ""}${v.voucher_code ? ` (${v.voucher_code})` : ""}`,
            start: v.start_time,
            end: v.end_time,
            detail: `${value}${usage}`.replace(/^ · /, ""),
          }),
        );
      }
    }
    return out;
  },

  bundle: async (shop) => {
    const out = [];
    for (const [status, time_status] of [["ongoing", 3], ["upcoming", 2]]) {
      const list = await paged(async (page_no) => {
        const r = await call(shop, "GET", "/api/v2/bundle_deal/get_bundle_deal_list", {
          time_status,
          page_no,
          page_size: 100,
        });
        return { list: r.bundle_deal_list ?? [], more: r.more };
      });
      for (const b of list)
        out.push(norm("Paket Diskon", status, { id: b.bundle_deal_id, name: b.name, start: b.start_time, end: b.end_time }));
    }
    return out;
  },

  addon: async (shop) => {
    const out = [];
    for (const status of ["ongoing", "upcoming"]) {
      const list = await paged(async (page_no) => {
        const r = await call(shop, "GET", "/api/v2/add_on_deal/get_add_on_deal_list", {
          promotion_status: status,
          page_no,
          page_size: 100,
        });
        return { list: r.add_on_deal_list ?? [], more: r.more };
      });
      for (const a of list)
        out.push(
          norm("Kombo Hemat / Hadiah", status, {
            id: a.add_on_deal_id,
            name: a.add_on_deal_name,
            start: a.start_time,
            end: a.end_time,
            detail: a.promotion_type === 1 ? "Hadiah gratis" : "Kombo hemat",
          }),
        );
    }
    return out;
  },

  flashSale: async (shop) => {
    const out = [];
    for (const [status, type] of [["ongoing", 2], ["upcoming", 1]]) {
      const r = await call(shop, "GET", "/api/v2/shop_flash_sale/get_shop_flash_sale_list", {
        type,
        offset: 0,
        limit: 100,
      });
      for (const f of r.flash_sale_list ?? [])
        out.push(
          norm("Flash Sale Toko", status, {
            id: f.flash_sale_id,
            name: `Flash Sale #${f.flash_sale_id}`,
            start: f.start_time,
            end: f.end_time,
            detail: f.enabled_item_count != null ? `${f.enabled_item_count} produk aktif` : "",
          }),
        );
    }
    return out;
  },
};

export async function getPromotions(shop) {
  const results = await Promise.allSettled(Object.values(SOURCES).map((fn) => fn(shop)));
  const items = [];
  const errors = [];
  Object.keys(SOURCES).forEach((key, i) => {
    const r = results[i];
    if (r.status === "fulfilled") items.push(...r.value);
    else errors.push({ source: key, message: r.reason?.message ?? String(r.reason) });
  });
  items.sort((a, b) => (a.status === b.status ? (a.end ?? 0) - (b.end ?? 0) : a.status === "ongoing" ? -1 : 1));
  return { items, errors };
}
