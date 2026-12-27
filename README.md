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

Data lokal disimpan di `data/affiliates/workspace.json` dengan izin file 0600, dan dikecualikan dari Git. Pada Vercel dengan PostgreSQL aktif, kandidat dan antrean disimpan dalam database. Toko contoh tidak dapat dipakai untuk menyimpan kandidat.

## Akses Chat Toko

Menu **Chat Toko** menampilkan toko API yang terhubung, pencarian nama/username/ID, serta tombol **Buka Chat Shopee** dan **Seller Centre** sesuai wilayah. Tautan membuka situs resmi Shopee di tab baru, tanpa mengirim token API atau menyimpan isi percakapan. Masuk dengan akun utama atau subaccount yang memiliki izin chat. Nama dan ID toko pada daftar hanya sebagai acuan: pengguna tetap harus memilih akun/toko yang benar di Webchat. Tautan tidak otomatis mengganti sesi toko.

Isi chat dan jumlah pesan belum dibaca belum ditampilkan langsung di dashboard. Dokumen `v2.sellerchat.get_conversation_list` dan `v2.sellerchat.get_message` pada Open Platform memerlukan akses terverifikasi; izin aplikasi belum dipastikan, sehingga fitur tidak mengklaim integrasi Seller Chat aktif. Panduan Shopee untuk akses resmi: [Webchat Indonesia](https://cdngarenanow-a.akamaihd.net/shopee/seller/seller_cms/15504c403610cf5ae2adaec0ea0bc82e/Berjualan%20di%20Shopee.pdf) dan [Webchat Malaysia](https://cdngarenanow-a.akamaihd.net/shopee/seller/seller_cms/ff64afb5d13054e04ee69deed6222864/%5BMY%5D%20Webchat%20User%20Guide.pdf).

## Produk dan naikkan produk otomatis

Buka **Produk**, pilih toko Seller utama, lalu periksa nama, angka terjual, stok, dilihat, rating, harga dan SKU. Angka terjual/dilihat berasal dari `v2.product.get_item_extra_info`, yang tidak menyediakan parameter rentang tanggal; angka tersebut **bukan penjualan 7/30 hari**. Nilai yang tidak tersedia tidak diganti nol. Urutan dan pencarian berlaku pada halaman aktif (maksimal 50 produk), bukan peringkat global seluruh katalog. Pilih produk hero sendiri; aplikasi tidak otomatis mengganti pilihan berdasarkan angka terjual.

Centang maksimal 5 produk aktif, aktifkan jadwal dan tekan **Simpan pengaturan**. Jadwal pertama masuk pemeriksaan worker berikutnya. Produk pilihan yang sama dinaikkan paling cepat setiap 4 jam 2 menit (2 menit adalah jeda aman agar tidak ditolak batas 240 menit Shopee); cooldown Shopee dapat menunda proses. **Naikkan sekarang** memakai pilihan yang sudah disimpan dan tetap menaati jeda yang sama. Menonaktifkan jadwal menghentikan pengiriman berikutnya, tetapi tidak membatalkan boost yang sudah diterapkan Shopee. Validasi kepemilikan/status dan stok nol diperiksa lagi sebelum pengiriman.

Hasil hanya disebut berhasil untuk ID yang dikonfirmasi melalui `success_list.item_id_list`; kegagalan sebagian dicatat per ID. POST boost tidak dicoba ulang otomatis. Reservasi jadwal disimpan sebelum panggilan Shopee, sehingga timeout atau proses mati tidak langsung mengirim ulang. Riwayat menyimpan 10 proses terakhir per toko. Izin aplikasi dan toko tetap menentukan apakah endpoint produk bisa dipakai.

Pengaturan online memakai workspace PostgreSQL yang sama dengan aplikasi Seller, dengan penguncian transaksi saat mengambil jadwal. Panggilan Shopee dilakukan setelah transaksi reservasi selesai. Lokal memakai `data/product-boost/workspace.json` dan memerlukan satu proses server tetap berjalan, dengan pemeriksaan setiap menit.

Online menyediakan tombol **Perbaiki jadwal online** untuk memasang pemicu Supabase `pg_cron` setiap menit. Pemicu memakai `pg_net` untuk memanggil POST `/api/cron/product-boost`, maksimal 2 toko jatuh tempo per permintaan. Nama job tetap per Partner ID/lingkungan; perbaikan memperbarui job yang sama. Secret disimpan terenkripsi di Supabase Vault dan hanya direferensikan oleh SQL job. Akun database memerlukan izin memasang ekstensi `pg_cron`, `pg_net`, `supabase_vault` serta mengelola job. Pemicu tidak menunggu dashboard dibuka dan tidak menghapus atau mempercepat jeda produk yang sudah disimpan.

Jika akun aplikasi dibatasi untuk mendaftarkan cron, kunci disiapkan dan dikomit ke Vault terlebih dahulu. Dashboard lalu menyediakan **SQL pemasangan untuk admin Supabase**, tanpa nilai kunci. Jalankan SQL itu satu kali melalui editor admin database yang benar. Tidak perlu memberikan izin cron kepada akun aplikasi. Setelah panggilan otomatis Supabase pertama diterima, UI menghapus status menunggu admin dan menampilkan sumber/waktu heartbeat aktual. Status “job aktif” saja belum membuktikan HTTP ke aplikasi berhasil; periksa heartbeat setelah pemasangan.

Workflow [product-boost.yml](.github/workflows/product-boost.yml) tetap tersedia sebagai pemicu cadangan. Pemeriksaan 10 Desember menemukan GitHub hanya mengeksekusi pemanggilan manual dan tidak mengirim event jadwal selama beberapa jam; satu run manual yang berhasil bukan bukti cron berjalan. Setiap worker tetap memakai reservasi database yang sama sehingga dua pemicu tidak menggandakan boost. Status dashboard mengikuti waktu dan sumber heartbeat aktual. Jika worker tidak terdeteksi selama 45 menit, UI menampilkan status tersebut dan menolak aktivasi jadwal baru. Pemrosesan tetap paling cepat 4 jam, dapat terlambat mengikuti antrean, konektivitas, dan cooldown Shopee.

Secret repository `PRODUCT_BOOST_CRON_SECRET` harus sama dengan `CRON_SECRET` server. Jika `CRON_SECRET` tidak diatur, server memakai HMAC-SHA256 dari `DASHBOARD_SESSION_SECRET` dengan pesan `product-boost-worker-v1` sebagai kunci khusus worker. Password, hash login dan session secret mentah tidak diberikan kepada worker. Perubahan session secret memerlukan pembaruan secret worker. Jangan menyimpan nilainya dalam Git atau log.

Bot Protection Vercel semula menolak worker dengan HTTP 429 challenge. Atas persetujuan pemilik, rule `Authorized product boost worker` meloloskan hanya path tepat `/api/cron/product-boost`, metode POST dan header authorization yang sama dengan bearer credential worker. Pemeriksaan secret di server tetap berlaku. Saat mengganti kunci, perbarui secret GitHub dan nilai kondisi header rule tersebut. Proteksi untuk permintaan lain tetap berlaku. Workflow sudah diverifikasi sukses pada 10 Desember 2026, tanpa jadwal toko aktif.

Referensi resmi: [daftar produk](https://open.shopee.com/documents/v2/v2.product.get_item_list?module=89&type=1), [statistik produk](https://open.shopee.com/documents/v2/v2.product.get_item_extra_info?module=89&type=1), [naikkan produk](https://open.shopee.com/documents/v2/v2.product.boost_item?module=89&type=1), dan [cooldown](https://open.shopee.com/documents/v2/v2.product.get_boosted_list?module=89&type=1).

## Evaluasi iklan dan persetujuan rencana

Di tab **Iklan**, buka **Evaluasi dan rencana perbaikan iklan**, pilih toko lalu buka **Atur evaluasi toko**. Modul evaluasi dimuat saat bagian ini dibuka. Target awal mengikuti permintaan pengguna: ROAS 9×, tanpa peringatan batas biaya harian dan minimum biaya 0. Periode awal 7 hari penuh sebelum hari ini, dapat diubah menjadi 14 atau 30 hari. Batas peringatan biaya tidak mengubah atau membatasi anggaran kampanye Shopee.

Aktifkan checkbox evaluasi otomatis dan simpan aturan. Selama server lokal berjalan, penjadwal memeriksa pekerjaan setiap menit dan mengevaluasi toko yang aktif paling sering sekali setiap 60 menit. Saat server dimulai ulang, toko yang sudah waktunya dievaluasi akan diproses kembali. **Evaluasi sekarang** dapat dipakai tanpa menunggu jadwal.

Evaluator menggunakan kanal Shopee Ads, bukan jumlah gabungan dengan Meta Ads. Data biaya dan omzet harus lengkap pada semua hari evaluasi. Laporan berperiode yang dibagi rata, metrik yang hilang, atau error performa API menahan evaluasi ROAS dan persiapan perubahan. Hari ini dibaca terpisah hanya jika peringatan biaya harian dikonfigurasi, sehingga data kampanye hari ini tidak tercampur dalam periode hari penuh.

Rencana jeda kampanye disiapkan hanya untuk kampanye API dengan status ongoing, biaya positif yang memenuhi minimum konfigurasi, dan ROAS di bawah target. Data kampanye dari file impor tidak dipakai untuk membuat rencana perubahan. Rencana bukan jaminan peningkatan performa; usia kampanye, atribusi dan kebutuhan bisnis tetap harus diperiksa sebelum keputusan.

Tombol Setujui rencana atau Tolak mencatat keputusan, waktu dan akun peninjau. Keputusan hanya dapat dicatat sekali untuk snapshot yang masih berusia kurang dari satu jam dan aturannya belum berubah. Mengubah aturan membuang hasil evaluasi aktif sehingga diperlukan evaluasi ulang. **Persetujuan belum menerapkan perubahan ke Shopee**; implementasi perubahan kampanye melalui API belum terverifikasi, jadi penerapannya masih manual di Seller Centre.

Aturan, snapshot dan keputusan lokal disimpan di `data/ads-review/workspace.json`, diabaikan Git, dengan izin file 0600. Vercel dengan PostgreSQL aktif menyimpannya dalam database. Evaluasi otomatis online berjalan saat panel dibuka, maksimal sekali per jam jika aturan diaktifkan. Ini tidak menjalankan pekerjaan berkala ketika dashboard ditutup; worker/cron belum dipasang.

Selama kredensial Shopee belum diisi, dashboard berjalan dalam **mode DEMO** dengan data contoh.

## Menghubungkan toko asli

Tautan otorisasi menggunakan `/auth` pada Shopee Open Platform dengan `auth_type=seller`, `response_type=code` dan penanda sesi `state`. Signature HMAC tetap digunakan untuk panggilan API dan penukaran token. Perubahan format tautan tidak menjamin perbaikan pesan `no supported resources available`: pesan tersebut muncul pada sisi Shopee dan memerlukan pemeriksaan akun penjual, hak akses toko, jenis aplikasi dan cakupannya jika tetap terjadi setelah login.

Kredensial dan daftar toko dipakai bersama dengan server MCP di `~/mcpshopee`. Toko yang terhubung lewat dashboard ini juga muncul di MCP, begitu pula sebaliknya.

1. Di [open.shopee.com](https://open.shopee.com), buat App lalu aktifkan izin **Order**, **Discount / Voucher / Bundle / Add-on / Shop Flash Sale**, dan **Ads**.
2. Isi `SHOPEE_PARTNER_ID` dan `SHOPEE_PARTNER_KEY` di `~/mcpshopee/.env`.
3. (Disarankan) Atur Redirect URL App dan `SHOPEE_REDIRECT_URL` ke `http://localhost:5173/auth/callback`.
4. Jalankan ulang `npm start`, buka tab **Koneksi API**, klik **Buka halaman otorisasi Shopee**, lalu login dengan setiap subaccount. Ulangi untuk setiap toko.

## Catatan data

- Penjualan dihitung dari order **selain** UNPAID, CANCELLED, dan IN_CANCEL, dengan nilai `total_amount` berdasarkan waktu order dibuat (WIB).
- Riwayat 1 tahun diambil sekali saat pertama dibuka (bisa beberapa menit untuk toko yang ramai), lalu disimpan di `data/cache/`. Hari-hari terbaru diperbarui setiap 10 menit, sedangkan order yang lebih lama dari 14 hari dianggap final.
- Jika suatu izin API belum aktif, errornya ditampilkan per jenis data dan bagian lain tetap jalan.
- Server hanya mendengarkan di `127.0.0.1`, jadi token toko tidak terbuka ke jaringan.

Otorisasi akun utama/subaccount: callback menerima `code` dengan `main_account_id`, `shop_id`, atau kode saja sesuai respons Shopee. Aplikasi menukar kode satu kali dan menyimpan seluruh `shop_id_list` dalam satu operasi PostgreSQL. Pengambilan nama toko dibatasi waktunya; token tetap tersimpan bila nama belum berhasil diambil. Parameter `auth_code` pada halaman login internal Shopee bukan kode penukaran token aplikasi. Selesaikan pemilihan toko dan **Confirm Authorization** sebelum kembali ke dashboard.

## Penyesuaian pemakaian API

- Filter mata uang membatasi pilihan toko dan agregasi ke satu mata uang. Wilayah berasal dari `get_shop_info`; toko yang belum diketahui wilayahnya harus diperbarui lewat **Koneksi API → Perbarui info toko**. Aplikasi tidak mengonversi kurs. API laporan juga menolak agregasi campuran.
- Penjualan, promosi dan iklan hanya meminta toko yang dipilih. Pemeriksaan progres penjualan berhenti saat tab penjualan tidak aktif atau jendela disembunyikan. Rata-rata tahunan menunggu riwayat lengkap.
- Pembacaan Ads dan promosi disimpan selama 5 menit, info toko 1 jam. Permintaan identik yang berjalan bersamaan digabung dalam proses dan koneksi API dibatasi 6 sekaligus per proses. Penolakan izin dibatasi ulang sementara; perubahan data dan detail pesanan tidak masuk cache ini.
- **Koneksi API → Status akses API** menunjukkan hasil endpoint yang benar-benar pernah dipanggil, bukan semua izin yang mungkin dimiliki aplikasi. Belum diperiksa tidak berarti akses ditolak. Perbarui status hanya membaca catatan; buka tab terkait untuk menguji pembacaan datanya.
- Penyimpanan PostgreSQL menambahkan tabel `marketplace_api_cache`, `marketplace_api_health`, dan `marketplace_workspaces`, dengan RLS dan pemisahan Partner ID/lingkungan. Cache tidak menyimpan token. Workspace menggunakan transaksi dan penguncian baris untuk mencegah perubahan aturan atau kandidat saling menimpa.
- Integrasi tetap untuk toko penjual. Dashboard memakai penjualan, promosi dan Ads sesuai respons API; tidak meminta data pribadi pembeli. Pengiriman undangan AMS dan penerapan perubahan kampanye tetap tidak aktif sampai endpoint, izin dan batas operasinya terverifikasi.

Pada Vercel, satu permintaan memiliki anggaran kerja API 35 detik. Panggilan yang masih mengantre tidak dimulai setelah anggaran habis. Penjualan mengambil maksimal 3 hari per toko per permintaan, terbaru dahulu, dan menyimpan setiap hari yang sudah lengkap; pemeriksaan berikutnya melanjutkan hari yang tersisa. Hari yang terputus tidak ditulis sebagai omzet nol. Laporan bulanan membaca performa iklan harian tanpa meminta saldo atau rincian kampanye, dan pembacaan penjualan/iklan berjalan bersamaan.

## API Affiliate dan Ads Monitoring

**Koneksi API → Integrasi tambahan** menampilkan dua aplikasi tambahan: Affiliate Marketing Solution Management dan Ads Service. Simpan Live Partner ID/Key pada aplikasi yang sesuai, lalu pilih **Otorisasi Affiliate** atau **Otorisasi Ads Monitoring**. Setiap aplikasi memerlukan persetujuan toko sendiri; otorisasi toko utama tidak otomatis berlaku pada kedua aplikasi ini.

Partner Key yang disimpan melalui formulir dienkripsi AES-256-GCM di workspace `integrations`, menggunakan kunci enkripsi server yang sudah tersedia. Respons dashboard hanya mengembalikan Partner ID, kesiapan kredensial, daftar toko dan hasil pembacaan endpoint; key dan token tidak dikirim kembali. PostgreSQL memakai namespace Partner ID/lingkungan masing-masing untuk token, cache dan kesehatan API. Koneksi utama tidak ditimpa. File lokal berada di `data/integrations/` dengan izin 0600 dan diabaikan Git. Alternatif konfigurasi tersedia melalui variabel pada `.env.example`; pengaturan tersimpan lewat dashboard memiliki prioritas.

Callback memakai `/auth/callback?integration=affiliate` atau `integration=ads`, dengan state yang terikat ke sesi dan jenis aplikasi. Daftarkan domain HTTPS dashboard pada kedua aplikasi Shopee. Tidak perlu menempelkan URL redirect secara manual.

Untuk toko yang sudah diotorisasi pada Ads Monitoring, pembacaan Ads menggunakan Partner ID/Key dan token aplikasi Ads Service. Tabel iklan menunjukkan sumber koneksinya. Toko lainnya tetap menggunakan API toko utama. Pembacaan memakai cache 5 menit, penggabungan permintaan identik dan batas waktu API yang sama. Integrasi ini hanya dapat memanggil endpoint GET pembacaan Ads; perubahan kampanye tidak diaktifkan.

Integrasi Affiliate pada tahap ini menyimpan kredensial dan otorisasi toko. Pengiriman undangan AMS tetap belum diaktifkan sampai endpoint, izin dan kuota pengiriman yang sebenarnya terverifikasi; memiliki Partner Key atau menyelesaikan otorisasi tidak dianggap bukti undangan sudah bisa dikirim.

## Bantuan di dashboard

Tombol **Bantuan** mencari jawaban di panduan singkat dalam `public/help-search.js`. Pencarian memakai BM25 di browser, tanpa model AI, kunci API, atau pengiriman pertanyaan ke server. Setiap hasil menyebut bagian README yang menjadi sumbernya. Jika perilaku aplikasi berubah, perbarui juga topik terkait di file tersebut.

## Kategori aplikasi Shopee

Pusat **Koneksi API** tersedia di `/#connections` (alamat lama `/#toko` tetap berlaku). `GET /api/applications` mengembalikan katalog empat aplikasi tanpa key atau token:

| Aplikasi | Kategori | Modul dashboard |
| --- | --- | --- |
| Sunrise Ads APP, 2056994 | Seller In House System | Penjualan, pesanan, promosi, laporan toko |
| Sunrise App Ads Monitoring, 2057260 | Ads Service | Performa harian, saldo, kampanye, evaluasi iklan |
| Sunrise Ads Affiliate, 2057261 | Affiliate Marketing Solution Management | Toko yang diotorisasi AMS, kandidat dan rencana kolaborasi |
| Sunrise App, 2056721 | Brand Portal Service | Halaman kesiapan integrasi brand, terpisah dari toko penjual |

Kategori merupakan pemetaan fungsi aplikasi, bukan bukti setiap endpoint sudah mendapat izin. Tiap modul menampilkan sumber API; laporan menggabungkan penjualan Seller dan pembacaan iklan sesuai koneksi Ads per toko. Katalog AMS memasukkan toko turunan yang dikembalikan otorisasi Affiliate dan membedakannya dari toko untuk rencana manual. Kandidat dan antrean lama tetap tersimpan pada workspace dan ID toko yang sama.

Partner ID pada formulir mengikuti profil konfigurasi agar kategori tidak tertukar. Untuk mengganti aplikasi pada kategori yang sama, pengelola memperbarui variabel Partner ID profil terlebih dahulu. Penyimpanan token dan key tetap terpisah per aplikasi. Brand Portal dapat dicatat dengan profil sendiri, tetapi pembuatan tautan otorisasi dan penukaran token ditolak (409) sampai alur dan endpoint Brand Portal terverifikasi. Modul ini tidak menggunakan data Seller sebagai analitik Brand Portal dan tidak menampilkan laporan contoh sebagai data brand asli. Pembacaan performa AMS dan pengiriman undangan masih belum diimplementasikan.
