# Monitor Shopee

Dashboard lokal untuk memantau semua toko/subaccount Shopee dalam satu layar:

- **Penjualan**: hari ini, 7 hari, 30 hari, 3 bulan, dan 1 tahun, dibandingkan dengan periode sebelumnya. Ada grafik omzet per toko (harian, atau mingguan untuk 6–12 bulan) dan tabel per toko.
- **Promosi**: diskon, voucher, paket diskon, kombo hemat/hadiah, dan flash sale toko, baik yang sedang berjalan maupun yang akan datang, lengkap dengan hitung mundur.
- **Iklan**: biaya, omzet iklan, ROAS, klik, CTR, CPC, dan saldo untuk periode apa pun (hari ini, 7/14/30 hari, bulan ini, bulan lalu, atau tanggal bebas), dirinci per toko dan per kampanye.

- **Laporan**: rekap bulanan per toko yang bisa diunduh sebagai Excel (sheet Ringkasan, Per Toko, dan Data Bulanan). Isinya omset, pesanan, biaya iklan (Iklan Shopee + Meta Ads), % iklan terhadap omset, ROAS, tren, kontribusi, dan insight otomatis.

## Tanpa API: upload laporan

Buka tab **Laporan → Upload laporan**, lalu tarik file ke kotak upload. Jenis file dikenali otomatis:

| File | Dari mana | Toko |
|---|---|---|
| Ekspor Pesanan (.xlsx) | Seller Centre → Pesanan Saya → Ekspor | pilih di menu "Toko" (file Shopee tidak mencantumkan nama toko) |
| Ekspor Iklan Shopee (.csv/.xlsx) | Iklan Shopee → Unduh data | otomatis dari baris "Nama Toko"/"Username", atau dipilih manual |
| CSV Meta Ads (CPAS) | Meta Ads Manager → Ekspor | dari nama file, mis. `Genxus-Official-Store-Iklan-...csv` |
| Tabel rekap (.xlsx/.csv) | rekap buatan sendiri | kolom Nama Toko / Username per baris |

Format tabel rekap: satu baris per toko per bulan, dengan kolom **Nama Toko** (dan/atau Username), **Bulan** (mis. `Agu 2026`), lalu angka seperti Omset, Pesanan, Pengunjung, Biaya Iklan, dan Penjualan Iklan. Contohnya sheet "Data Bulanan" di rekap 19 toko.

Kalau file baru periodenya tumpang tindih dengan file lama (toko, kanal, dan metrik yang sama), data lama digantikan. Data upload disimpan di `data/imports/` dan bisa dihapus per file dari tabel "File yang sudah di-upload". Laporan berperiode, seperti rekap bulanan atau laporan iklan mingguan, dibagi rata per hari untuk grafik harian. Total per periodenya tetap sama dengan file aslinya.

## Menjalankan

```bash
npm start
```

Buka http://localhost:5173. Jalankan `npm ci` sebelum menjalankan aplikasi untuk memasang dependensi PostgreSQL.

## Login dashboard

Saat pertama membuka http://localhost:5173/login, buat akun admin menggunakan email dan kata sandi minimal 12 karakter. Akun ini terpisah dari akun Shopee. Setelah akun dibuat, halaman tersebut menjadi formulir masuk biasa; pendaftaran admin berikutnya ditutup.

Dashboard, API data, upload, dan unduhan Excel memerlukan sesi masuk. Kata sandi disimpan sebagai hash scrypt, sesi lokal berlaku 8 jam, dan tombol Keluar mencabut sesi lokal. File akun serta sesi berada di `data/auth/account.json`, yang dikecualikan dari Git. Jangan membagikan atau mengunggah folder `data/`.

Untuk mengatur ulang akun lokal jika lupa kata sandi: hentikan server, pindahkan `data/auth/account.json` ke cadangan privat, jalankan ulang, lalu buat akun pengganti melalui `/login`. Langkah ini mengeluarkan seluruh sesi lokal. Data laporan di `data/imports/` tetap tersedia.

Tema terang menjadi bawaan. Tombol Mode gelap mengubah tema dan menyimpan pilihan pada browser. Menu Pilih toko mendukung pencarian nama dan username, dan Escape menutup pilihannya.

## Menjalankan pada server publik

Gunakan `NODE_ENV=production`. Pembuatan akun admin melalui browser akan dinonaktifkan. Siapkan environment berikut pada server, bukan pada kode atau Git:

```env
NODE_ENV=production
DASHBOARD_ADMIN_EMAIL=alamat_email_admin
DASHBOARD_PASSWORD_HASH=salt_dan_hash_scrypt
DASHBOARD_SESSION_SECRET=nilai_acak_minimal_32_karakter
```

Nilai `DASHBOARD_PASSWORD_HASH` menggunakan format `salt:hash`. Setelah membuat akun lokal, ambil nilai `account.passwordHash` dari file akun lokal dan masukkan ke pengaturan environment server. Untuk membuat session secret, jalankan `node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))'` sendiri, lalu simpan hasilnya sebagai secret. Jangan menyalin kata sandi mentah ke environment atau mengunggah file akun. ID/key Shopee dan callback juga harus dikonfigurasi pada server yang sama.

Sesi dengan konfigurasi environment menggunakan cookie bertanda tangan yang berlaku 8 jam. Keluar menghapus cookie pada browser; untuk mencabut seluruh cookie yang telah diterbitkan, ganti `DASHBOARD_SESSION_SECRET`. Pembatasan percobaan login berjalan per proses server; deployment dengan beberapa instance memerlukan rate limiter bersama di proxy atau penyimpanan bersama.

Kode server ini masih menggunakan penyimpanan file untuk laporan, toko, dan token Shopee. Hosting produksi memerlukan folder data persisten dan reverse proxy HTTPS. `DASHBOARD_DATA_DIR` dapat menunjuk folder laporan dan cache; `MCPSHOPEE_DIR` menunjuk folder kredensial serta token.

## Deployment Vercel

`vercel.json` mengarahkan rute ke `api/index.js`. Folder `public/` disertakan dalam bundel Function supaya halaman login dan asetnya dapat dibaca. Server hanya menjalankan `listen()` ketika dipanggil dengan `npm start`; handler Function diekspor terpisah.

1. Pastikan proyek Vercel terhubung ke repository ini, branch produksi `main`, dengan Root Directory pada akar repository. Konfigurasi framework, output dan routing diatur oleh `vercel.json`.
2. Buat akun admin lokal melalui http://localhost:5173/login jika belum ada.
3. Jalankan `npm run login:export`. Hasilnya `.env.vercel.local` berisi email admin, hash kata sandi, dan secret sesi. File ini tidak masuk Git.
4. Buka Vercel → Project → Settings → Environment Variables. Masukkan ketiga nilai dari file tersebut untuk environment Production. Jangan masukkan nilai placeholder.
5. Deploy commit terbaru atau redeploy setelah environment disimpan. Buka `/login` pada domain Anda dan masuk dengan akun yang dibuat pada langkah 2.

Jika environment login belum lengkap, halaman login tetap terbuka tetapi akses dashboard dinonaktifkan dengan pesan akun belum disiapkan. Tidak ada pendaftaran admin publik.

Koneksi toko pada Vercel mendukung PostgreSQL/Supabase. Selain konfigurasi login, isi environment Production berikut lalu redeploy:

- `DATABASE_URL` atau `POSTGRES_URL`: connection string PostgreSQL dari Supabase (gunakan pooler yang tersedia untuk Vercel).
- `SHOPEE_PARTNER_ID`, `SHOPEE_PARTNER_KEY`, dan `SHOPEE_HOST`: kredensial dan host dari lingkungan aplikasi Shopee yang sama.
- `SHOPEE_REDIRECT_URL=https://allinonemarketplace.vercel.app/auth/callback`. Daftarkan domain yang sama di console Shopee.
- `SHOPEE_TOKEN_ENCRYPTION_KEY`: secret acak minimal 32 karakter. Jika kosong, aplikasi memakai `DASHBOARD_SESSION_SECRET`. Simpan kunci ini tetap: menggantinya mengharuskan toko dihubungkan ulang.
- Pastikan `DEMO` tidak bernilai `true` untuk menampilkan toko asli.

Aplikasi membuat tabel `marketplace_shopee_connections` dan `marketplace_shopee_sales_cache` secara otomatis; akun database harus memiliki izin membuat tabel. RLS aktif tanpa kebijakan untuk akses browser; gunakan koneksi backend pemilik tabel. Token dienkripsi AES-256-GCM dan refresh diserialkan dengan row lock. Callback menyimpan toko langsung di database sehingga bertahan setelah redeploy. Cache penjualan diperbarui bertahap per jendela tanggal pada permintaan dashboard. Upload laporan, data affiliate, dan aturan evaluasi iklan masih memerlukan penyimpanan produksi tersendiri; fitur tulis tersebut tetap dinonaktifkan di Vercel.

Callback online `/auth/callback` dapat digunakan sebagai perantara untuk dashboard lokal: mulai otorisasi dari tab Toko lokal, setujui akses di Shopee, lalu pilih **Selesaikan di dashboard lokal** pada halaman tujuan. Halaman perantara tidak menukar kode atau menyimpan token. Penanda sesi harus cocok dengan sesi admin lokal yang memulai proses. Perantara ini menggunakan port lokal bawaan 5173 dan memerlukan browser pada komputer yang sama.

Untuk aplikasi Test yang menggunakan sandbox baru, host `https://openplatform.sandbox.test-stable.shopee.sg` dapat diperlukan sebagai `SHOPEE_HOST`. Cocokkan lingkungan dengan console Shopee; jangan mengganti Partner ID Test ke host Live. Host lama `partner.test-stable.shopeemobile.com` dapat memberikan respons signature berbeda untuk kredensial sandbox baru. Pengujian aplikasi ini berhasil mencapai redirect otorisasi dengan host sandbox baru dan callback domain Vercel yang didaftarkan; persetujuan toko dan penukaran token tetap harus diselesaikan pemilik toko.

## Pemeriksaan

Jalankan `npm test` untuk memeriksa perlindungan dashboard/API, pembuatan akun pertama, penolakan kata sandi salah, CSRF, cookie, logout, pembatasan percobaan login, dan sesi hosting. Pengujian menggunakan folder sementara sehingga tidak mengubah laporan atau akun lokal.

## Pengelolaan Affiliate AMS

Menu **Affiliate AMS** menyediakan daftar kandidat dan rencana kolaborasi per toko. Tambahkan username kandidat, simpan ID produk, komisi dan pesan, lalu pilih **Siapkan antrean hari ini**. Target bawaan adalah 1.000 kandidat per toko per hari dan dapat diturunkan. Batas hari mengikuti `DASHBOARD_TZ` (bawaan Asia/Jakarta). Target ini adalah pengaturan pengguna, bukan kuota undangan Shopee yang sudah diverifikasi.

Username dideduplikasi per toko, termasuk normalisasi huruf besar dan awalan @. Kandidat yang sudah masuk antrean tidak dipilih ulang pada hari berikutnya. Pembatalan mengembalikannya menjadi kandidat baru; mengecualikan kandidat mencegahnya masuk antrean. Rencana pada setiap entri antrean disalin saat disiapkan agar perubahan komisi berikutnya tidak mengubah riwayat rencana.

CSV unduhan berisi antrean internal, **bukan format impor AMS yang telah diverifikasi**. Setiap baris menyatakan belum dikirim. Tidak ada API pengiriman, scheduler, retry pengiriman, atau status terkirim otomatis. Endpoint dan izin resmi undangan AMS belum tersedia atau terverifikasi pada akun ini; pengiriman otomatis belum dapat diaktifkan. Setelah API tersedia, pengiriman perlu mengikuti kuota aktual Shopee, idempotensi dan hasil pengiriman yang dikonfirmasi.

Data lokal disimpan di `data/affiliates/workspace.json` dengan izin file 0600, dan dikecualikan dari Git. Pada Vercel, perubahan data dinonaktifkan sampai tersedia penyimpanan permanen. Toko contoh tidak dapat dipakai untuk menyimpan kandidat.

## Evaluasi iklan dan persetujuan rencana

Di tab **Iklan → Evaluasi dan rencana perbaikan**, pilih toko dan buka **Atur evaluasi toko**. Target awal mengikuti permintaan pengguna: ROAS 9×, tanpa peringatan batas biaya harian dan minimum biaya 0. Periode awal 7 hari penuh sebelum hari ini, dapat diubah menjadi 14 atau 30 hari. Batas peringatan biaya tidak mengubah atau membatasi anggaran kampanye Shopee.

Aktifkan checkbox evaluasi otomatis dan simpan aturan. Selama server lokal berjalan, penjadwal memeriksa pekerjaan setiap menit dan mengevaluasi toko yang aktif paling sering sekali setiap 60 menit. Saat server dimulai ulang, toko yang sudah waktunya dievaluasi akan diproses kembali. **Evaluasi sekarang** dapat dipakai tanpa menunggu jadwal.

Evaluator menggunakan kanal Shopee Ads, bukan jumlah gabungan dengan Meta Ads. Data biaya dan omzet harus lengkap pada semua hari evaluasi. Laporan berperiode yang dibagi rata, metrik yang hilang, atau error performa API menahan evaluasi ROAS dan persiapan perubahan. Hari ini dibaca terpisah hanya jika peringatan biaya harian dikonfigurasi, sehingga data kampanye hari ini tidak tercampur dalam periode hari penuh.

Rencana jeda kampanye disiapkan hanya untuk kampanye API dengan status ongoing, biaya positif yang memenuhi minimum konfigurasi, dan ROAS di bawah target. Data kampanye dari file impor tidak dipakai untuk membuat rencana perubahan. Rencana bukan jaminan peningkatan performa; usia kampanye, atribusi dan kebutuhan bisnis tetap harus diperiksa sebelum keputusan.

Tombol Setujui rencana atau Tolak mencatat keputusan, waktu dan akun peninjau. Keputusan hanya dapat dicatat sekali untuk snapshot yang masih berusia kurang dari satu jam dan aturannya belum berubah. Mengubah aturan membuang hasil evaluasi aktif sehingga diperlukan evaluasi ulang. **Persetujuan belum menerapkan perubahan ke Shopee**; implementasi perubahan kampanye melalui API belum terverifikasi, jadi penerapannya masih manual di Seller Centre.

Aturan, snapshot dan keputusan disimpan di `data/ads-review/workspace.json`, diabaikan Git, dengan izin file 0600. Vercel belum menyimpan aturan atau menjalankan evaluasi terjadwal sampai database dan worker/cron produksi disiapkan.

Selama kredensial Shopee belum diisi, dashboard berjalan dalam **mode DEMO** dengan data contoh.

## Menghubungkan toko asli

Tautan otorisasi menggunakan `/auth` pada Shopee Open Platform dengan `auth_type=seller`, `response_type=code` dan penanda sesi `state`. Signature HMAC tetap digunakan untuk panggilan API dan penukaran token. Perubahan format tautan tidak menjamin perbaikan pesan `no supported resources available`: pesan tersebut muncul pada sisi Shopee dan memerlukan pemeriksaan akun penjual, hak akses toko, jenis aplikasi dan cakupannya jika tetap terjadi setelah login.

Kredensial dan daftar toko dipakai bersama dengan server MCP di `~/mcpshopee`. Toko yang terhubung lewat dashboard ini juga muncul di MCP, begitu pula sebaliknya.

1. Di [open.shopee.com](https://open.shopee.com), buat App lalu aktifkan izin **Order**, **Discount / Voucher / Bundle / Add-on / Shop Flash Sale**, dan **Ads**.
2. Isi `SHOPEE_PARTNER_ID` dan `SHOPEE_PARTNER_KEY` di `~/mcpshopee/.env`.
3. (Disarankan) Atur Redirect URL App dan `SHOPEE_REDIRECT_URL` ke `http://localhost:5173/auth/callback`.
4. Jalankan ulang `npm start`, buka tab **Toko**, klik **Buka halaman otorisasi Shopee**, lalu login dengan setiap subaccount. Ulangi untuk setiap toko.

## Catatan data

- Penjualan dihitung dari order **selain** UNPAID, CANCELLED, dan IN_CANCEL, dengan nilai `total_amount` berdasarkan waktu order dibuat (WIB).
- Riwayat 1 tahun diambil sekali saat pertama dibuka (bisa beberapa menit untuk toko yang ramai), lalu disimpan di `data/cache/`. Hari-hari terbaru diperbarui setiap 10 menit, sedangkan order yang lebih lama dari 14 hari dianggap final.
- Jika suatu izin API belum aktif, errornya ditampilkan per jenis data dan bagian lain tetap jalan.
- Server hanya mendengarkan di `127.0.0.1`, jadi token toko tidak terbuka ke jaringan.


## Mode Brand Portal Service

Set `SHOPEE_APP_TYPE=brand_portal` untuk mengaktifkan dashboard analisis brand. Gunakan Partner ID dan Partner Key aplikasi **Brand Portal Service**, bukan Seller In House. Mode seller tetap tersedia dengan `SHOPEE_APP_TYPE=seller`.

Alur resmi: [Brand Portal Service API Integration Guide](https://open.shopee.com/developer-guide/733).

- Otorisasi memakai `auth_type=principal`. Administrator Brand Portal menyetujui akses dan callback menerima `code` serta `state`; `shop_id` tidak diperlukan.
- Penukaran kode menerima `principal_id_list`. Seluruh principal dan token terenkripsi disimpan dalam satu transaksi. Refresh memakai `principal_id`, dengan row lock PostgreSQL.
- Pada PostgreSQL, scope environment memakai `live:principal`/`test:principal` sehingga token seller dan principal tidak tercampur. Kolom internal `shop_id` pada tabel koneksi menyimpan ID resource (principal ID dalam mode ini); metadata memuat `principalId`.
- Lokal: data di `data/brandportal/<partner-id>-<lingkungan>.json`, token terenkripsi AES-256-GCM, izin file 0600. Isi `SHOPEE_TOKEN_ENCRYPTION_KEY` minimal 32 karakter, atau `DASHBOARD_SESSION_SECRET`. Jangan mengganti kunci setelah koneksi disimpan kecuali siap mengotorisasi ulang.
- Penjualan memakai POST `/api/v2/principal/get_principal_sales_performance_detail`, `principal_id` dan signature principal. Filter: wilayah, mata uang lokal/USD, periode 7/30/90 hari, timezone GMT+7. Periode berakhir kemarin dan dibandingkan dengan periode sebelumnya yang sama panjang.
- Metrik: sales, orders, units sold, average basket size, items per order, average selling price, product views, unique visitors, item conversion rate. Nilai yang hilang ditampilkan sebagai tidak tersedia; mata uang berbeda tidak dijumlahkan.
- Gross Data mengikuti definisi API Brand Portal, termasuk pesanan belum dibayar, batal, dan retur/refund. Data dapat terlambat tersedia; error Shopee ditampilkan tanpa menggantinya dengan nol.
- Grafik membandingkan dua periode, bukan mengklaim tren harian dari respons agregat. Rincian ditampilkan per wilayah; ekspor CSV berisi metrik yang benar-benar tersedia.
- Endpoint operasional seller, pengiriman undangan AMS, dan perubahan iklan tidak dijalankan menggunakan token principal. API Brand Portal untuk affiliate/live/video memerlukan implementasi analisis tersendiri.

Pengujian: `npm test`. Untuk uji PostgreSQL nyata, gunakan database khusus pengujian: `TEST_DATABASE_URL=... node --test tests/postgres-shop-store.test.js`. Tes membersihkan data uji, jangan menunjuk database produksi.
