const query = new URLSearchParams(location.search);
const code = query.get("code");
const identityKeys = ["shop_id", "main_account_id"];
const validIds = identityKeys.every((key) => !query.has(key) || /^[1-9]\d*$/.test(query.get(key)));
const state = query.get("state");
if (code && code.length < 2048 && validIds && /^[a-f0-9]{48}$/.test(state ?? "")) {
  const local = new URL("http://localhost:5173/auth/callback");
  const params = new URLSearchParams({ code, state });
  for (const key of identityKeys) if (query.has(key)) params.set(key, query.get(key));
  local.search = params;
  document.querySelector("#localCallback").href = local.href;
  document.querySelector("#callbackMessage").textContent = "Hasil otorisasi sudah diterima. Lanjutkan di dashboard lokal untuk menukar kode dan menyimpan koneksi toko.";
  document.querySelector("#callbackActions").hidden = false;
} else {
  document.querySelector("#callbackTitle").textContent = "Otorisasi belum lengkap";
  document.querySelector("#callbackMessage").textContent = "Kode otorisasi atau penanda sesi tidak tersedia, atau identitas akun tidak valid. Mulai kembali dari menu Kelola toko pada dashboard lokal.";
  document.querySelector("#callbackBack").hidden = false;
}
history.replaceState(null, "", location.pathname);
