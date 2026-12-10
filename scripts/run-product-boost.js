const origin = process.env.PRODUCT_BOOST_ORIGIN || "https://allinonemarketplace.vercel.app";
const secret = process.env.CRON_SECRET;
if (!secret || secret.length < 32) throw new Error("CRON_SECRET belum dikonfigurasi.");
if (!origin.startsWith("https://")) throw new Error("Worker memerlukan origin HTTPS.");
let remaining = 0;
let failed = false;
for (let batch = 0; batch < 12; batch++) {
  const response = await fetch(new URL("/api/cron/product-boost", origin), { method: "POST", redirect: "error",
    headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(55000) });
  if (!response.ok) throw new Error(`Worker HTTP ${response.status}. Periksa log server tanpa membagikan secret.`);
  const result = await response.json();
  console.log(JSON.stringify({ batch: batch + 1, processed: result.processed, remaining: result.remaining }));
  if (result.results?.some((entry) => entry.error || ["error", "failed", "partial"].includes(entry.result?.status))) failed = true;
  remaining = result.remaining;
  if (!remaining) break;
}
if (remaining) throw new Error("Masih ada jadwal tertunda. Worker berikutnya akan melanjutkan.");
if (failed) throw new Error("Ada produk yang gagal dinaikkan. Periksa riwayat toko di dashboard.");
