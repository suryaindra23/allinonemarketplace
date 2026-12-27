import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { addDays, comparePeriods, incompleteDays, sumRange } from "../public/sales-math.js";
import { createHelpSearch, TOPICS } from "../public/help-search.js";
import { BOOST_INTERVAL } from "../lib/product-boost.js";

const day = (gmv) => ({ gmv, orders: 1, items: 1 });
function shop(id, from, count, gmv, missing = []) {
  const days = {};
  for (let i = 0; i < count; i++) { const key = addDays(from, i); days[key] = missing.includes(key) ? null : day(gmv); }
  return { id, days };
}

test("percentage is withheld unless both periods are complete", () => {
  const shops = [shop("a", "2026-12-01", 14, 100, ["2026-12-10"])];
  const previous = sumRange(shops, ["a"], "2026-12-01", "2026-12-07");
  const current = sumRange(shops, ["a"], "2026-12-08", "2026-12-14");
  assert.equal(current.known, 6);
  assert.equal(comparePeriods(current, previous).status, "incomplete");
  assert.equal(comparePeriods(previous, current).status, "incomplete");
  const full = [shop("a", "2026-12-01", 7, 100), ];
  Object.assign(full[0].days, shop("a", "2026-12-08", 7, 50).days);
  assert.deepEqual(comparePeriods(sumRange(full, ["a"], "2026-12-08", "2026-12-14"), sumRange(full, ["a"], "2026-12-01", "2026-12-07")), { status: "ok", percent: -50 });
  assert.equal(comparePeriods({ known: 0, total: 0, gmv: 0 }, { known: 0, total: 0, gmv: 0 }).status, "incomplete");
});

test("a known zero-sales day is complete, a missing day is not", () => {
  const shops = [shop("a", "2026-12-01", 3, 0), shop("b", "2026-12-01", 3, 5, ["2026-12-02"])];
  const days = ["2026-12-01", "2026-12-02", "2026-12-03"];
  assert.deepEqual([...incompleteDays(shops, ["a"], days)], []);
  assert.deepEqual([...incompleteDays(shops, ["a", "b"], days)], ["2026-12-02"]);
});

test("help search finds the right guide for everyday questions", () => {
  const search = createHelpSearch();
  const cases = {
    "kenapa omset saya belum lengkap": /tanda \*/, "boost gagal terus": /gagal atau menunggu/, "cara sambung toko baru": /menghubungkan toko/,
    "toko malaysia tidak muncul": /luar negeri/, "download excel": /Excel/, "balas chat customer": /chat pembeli/, "upload csv meta": /diunggah/,
    "undang affiliate otomatis": /undangan affiliate/, "roas itu apa": /ROAS/, "pesanan batal dihitung?": /dihitung sebagai penjualan/,
  };
  for (const [query, title] of Object.entries(cases)) assert.match(search(query)[0]?.title ?? "", title, query);
  for (const query of ["", "   ", "yang di ke", "resep rendang"]) assert.deepEqual(search(query), [], query);
});

test("help topics cite existing README sections and existing tabs", () => {
  const readme = fs.readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  for (const topic of TOPICS) {
    assert.ok(new RegExp(`^#{1,2} ${topic.source.replace("README: ", "")}$`, "m").test(readme), topic.source);
    assert.ok(html.includes(`href="#${topic.tab}" data-tab=`), topic.tab);
  }
});

test("help states the boost interval the scheduler actually uses", () => {
  const minutes = BOOST_INTERVAL / 60000;
  const topic = TOPICS.find((item) => item.title.includes("menaikkan produk otomatis"));
  assert.ok(topic.text.includes(`setiap ${Math.floor(minutes / 60)} jam ${minutes % 60} menit`));
});
