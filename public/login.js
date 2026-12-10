const $ = (selector) => document.querySelector(selector);
let setup = false;
const dashboardDestination = () => /^#(connections|toko|brand|penjualan|produk|chat|promosi|iklan|laporan|affiliate)$/.test(location.hash) ? `/${location.hash}` : "/";

async function initialize() {
  $("#loginRetry").hidden = true;
  $("#loginPanel").setAttribute("aria-busy", "true");
  try {
    const response = await fetch("/api/session");
    if (!response.ok) throw new Error("Akses belum dapat diperiksa. Coba lagi.");
    const session = await response.json();
    if (session.authenticated) return location.replace(dashboardDestination());
    setup = session.needsSetup;
    if (!session.configured && !setup) {
      $("#loginDescription").textContent = "Akun admin belum disiapkan. Hubungi pengelola untuk mengaktifkan akses dashboard.";
      $("#loginRetry").hidden = false;
      return;
    }
    $("#loginTitle").textContent = setup ? "Buat akun admin Anda" : "Masuk ke ruang kerja";
    $("#loginDescription").textContent = setup ? "Siapkan akun pertama untuk mengakses data toko. Pembuatan akun ini hanya tersedia di komputer pengelola." : "Gunakan akun admin untuk melanjutkan ke dashboard toko.";
    $("#loginSubmit").textContent = setup ? "Buat akun dan buka dashboard" : "Masuk ke dashboard";
    $("#confirmField").hidden = $("#passwordHelp").hidden = !setup;
    $("#confirmPassword").required = setup;
    $("#password").minLength = setup ? 12 : 1;
    $("#password").autocomplete = setup ? "new-password" : "current-password";
    if (setup) $("#password").setAttribute("aria-describedby", "passwordHelp");
    $("#loginHelp").textContent = setup ? "Simpan email dan kata sandi Anda. Akun ini digunakan untuk masuk kembali." : "Akses dikelola oleh pemilik dashboard. Hubungi pengelola jika Anda lupa kata sandi.";
    $("#loginForm").hidden = false;
  } catch (error) {
    $("#loginDescription").textContent = error.message || "Tidak dapat menghubungi server. Coba lagi.";
    $("#loginRetry").hidden = false;
  } finally { $("#loginPanel").setAttribute("aria-busy", "false"); }
}

$("#showPassword").addEventListener("click", () => {
  const show = $("#password").type === "password";
  $("#password").type = show ? "text" : "password";
  $("#showPassword").textContent = show ? "Sembunyikan" : "Tampilkan";
  $("#showPassword").setAttribute("aria-pressed", String(show));
});
$("#loginRetry").addEventListener("click", initialize);
$("#loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = $("#loginMessage");
  const button = $("#loginSubmit");
  const label = button.textContent;
  message.textContent = "";
  if (setup && $("#password").value !== $("#confirmPassword").value) {
    message.textContent = "Konfirmasi kata sandi belum sama.";
    $("#confirmPassword").focus();
    return;
  }
  button.disabled = true;
  button.textContent = setup ? "Membuat akun…" : "Memeriksa akun…";
  $("#loginPanel").setAttribute("aria-busy", "true");
  try {
    const response = await fetch(setup ? "/api/setup" : "/api/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(new FormData(event.target))),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Belum berhasil masuk. Coba lagi.");
    location.replace(dashboardDestination());
  } catch (error) {
    message.textContent = error.message || "Server tidak dapat dihubungi. Coba lagi.";
  } finally {
    button.disabled = false;
    button.textContent = label;
    $("#loginPanel").setAttribute("aria-busy", "false");
  }
});
initialize();
