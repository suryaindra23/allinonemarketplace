import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config, ROOT } from "../lib/config.js";

let account;
try { account = JSON.parse(fs.readFileSync(config.auth.file, "utf8")).account; } catch {}
if (!account?.email || !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(account.passwordHash)) {
  console.error("Buat akun admin terlebih dahulu di http://localhost:5173/login, kemudian jalankan perintah ini kembali.");
  process.exitCode = 1;
} else {
  const file = path.join(ROOT, ".env.vercel.local");
  if (fs.existsSync(file)) {
    console.error("File .env.vercel.local sudah tersedia. Gunakan file tersebut; hapus secara manual jika memang ingin mengganti seluruh sesi online.");
    process.exitCode = 1;
  } else {
    const env = [
      `DASHBOARD_ADMIN_EMAIL=${account.email}`,
      `DASHBOARD_PASSWORD_HASH=${account.passwordHash}`,
      `DASHBOARD_SESSION_SECRET=${crypto.randomBytes(32).toString("hex")}`,
    ];
    fs.writeFileSync(file, env.join("\n") + "\n", { flag: "wx", mode: 0o600 });
    console.log("Konfigurasi login disimpan di .env.vercel.local (dikecualikan dari Git). Masukkan ketiga nilainya ke Environment Variables Vercel lalu redeploy. Jangan membagikan file ini.");
  }
}
