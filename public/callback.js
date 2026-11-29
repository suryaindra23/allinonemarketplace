const query = new URLSearchParams(location.search);
const code = query.get("code");
const shopId = query.get("shop_id");
const state = query.get("state");
if (code && code.length < 2048 && /^\d+$/.test(shopId ?? "") && /^[a-f0-9]{48}$/.test(state ?? "")) {
  const local = new URL("http://localhost:5173/auth/callback");
  local.search = new URLSearchParams({ code, shop_id: shopId, state });
  document.querySelector("#localCallback").href = local.href;
  document.querySelector("#callbackMessage").textContent = "Hasil otorisasi sudah diterima. Lanjutkan di dashboard lokal untuk menukar kode dan menyimpan koneksi toko.";
  document.querySelector("#callbackActions").hidden = false;
} else {
  document.querySelector("#callbackTitle").textContent = "Otorisasi belum lengkap";
  document.querySelector("#callbackMessage").textContent = "Kode otorisasi, Shop ID, atau penanda sesi tidak tersedia. Mulai kembali dari menu Kelola toko pada dashboard lokal.";
  document.querySelector("#callbackBack").hidden = false;
}
history.replaceState(null, "", location.pathname);
