// Perhitungan penjualan tanpa DOM, supaya bisa diuji di Node.
export const addDays = (key, n) => {
  const date = new Date(`${key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
};

export function sumRange(shops, shopIds, from, to) {
  const out = { gmv: 0, orders: 0, items: 0, cancelled: 0, known: 0, total: 0 };
  for (const shop of shops) {
    if (!shopIds.includes(shop.id)) continue;
    for (let key = from; key <= to; key = addDays(key, 1)) {
      out.total++;
      const day = shop.days?.[key];
      if (!day) continue;
      out.known++;
      out.gmv += day.gmv;
      out.orders += day.orders;
      out.items += day.items;
      out.cancelled += day.cancelled ?? 0;
    }
  }
  return out;
}

const complete = (range) => range.total > 0 && range.known === range.total;

/** Persentase hanya sah jika kedua periode lengkap. */
export function comparePeriods(current, previous) {
  if (!complete(current) || !complete(previous)) return { status: "incomplete" };
  if (previous.gmv === 0) return { status: "no-baseline" };
  return { status: "ok", percent: ((current.gmv - previous.gmv) / previous.gmv) * 100 };
}

/** Hari yang datanya belum ada untuk minimal satu toko pilihan. */
export function incompleteDays(shops, shopIds, days) {
  const selected = shops.filter((shop) => shopIds.includes(shop.id));
  return new Set(days.filter((day) => selected.some((shop) => !shop.days?.[day])));
}
