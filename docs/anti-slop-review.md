# Pemeriksaan dashboard dan login

## Pemulihan pemicu naikkan produk, 10 Desember 2026

- Temuan: GitHub Actions hanya mencatat dua pemanggilan manual sejak pemasangan; tidak ada event schedule pada pemeriksaan sekitar 17.47 WIB. Heartbeat dashboard masih 07.49 WIB. Riwayat Sambal Ibu membuktikan boost manual berhasil 5/5 pada 07.51 dan 17.46 WIB, bukan eksekusi otomatis 4 jam.
- Perubahan: pemicu Supabase per menit dipasang melalui aksi admin terlindungi login/CSRF. SQL job memakai referensi Vault, bukan secret mentah; nama stabil per Partner ID/lingkungan mencegah job ganda. Pemicu baru memakai endpoint dan reservasi produk yang sama. Tidak menghapus cooldown atau mengganti pilihan produk pengguna.
- Validasi lokal: 34 tes lulus dan 2 tes PostgreSQL opsional dilewati. Tes baru memeriksa namespace job, referensi Vault tanpa secret pada command/respons, create/update secret, rollback pemasangan, penolakan konfigurasi tidak aman dan proteksi endpoint. Validasi eksekusi Supabase produksi masih harus dilakukan setelah deployment.
- Penyelesaian produksi: ekstensi pg_cron dan pg_net diaktifkan melalui editor admin database pada integrasi Vercel Supabase yang benar. Akun aplikasi dapat menyiapkan Vault tetapi tidak mendaftarkan cron (42501); kunci dikomit terenkripsi dahulu, lalu SQL admin tanpa nilai kunci mendaftarkan job ID 4, `marketplace-product-boost-2056994-live`, setiap menit. Tidak ada GRANT yang memperluas izin aplikasi. Editor admin dikembalikan ke mode baca.
- Bukti berulang: cron.job_run_details mencatat succeeded otomatis pukul 18.01 dan 18.02 WIB pada 10 Desember; UI juga menerima heartbeat Supabase pukul 18.02 WIB. Lima toko memiliki jadwal aktif, nol toko jatuh tempo pada pemeriksaan, dan jadwal terdekat 21.45 WIB. Pilihan produk/cooldown pengguna tidak diubah. Riwayat proses baru membedakan Manual dan Otomatis; riwayat lama tanpa data pemicu tidak diberi label rekaan.
- Validasi akhir: 36 tes lulus, 2 tes PostgreSQL opsional dilewati. Tambahan tes membuktikan registrasi admin tetap mungkin setelah Vault dipersiapkan oleh akun terbatas, tanpa nilai kunci pada SQL admin/respons, serta pemisahan label proses manual dan otomatis. Heartbeat produksi membuktikan panggilan terjadwal Supabase mencapai aplikasi; satu siklus ulang 4 jam penuh setelah perbaikan belum diamati pada sesi ini.

## Akses Chat Toko, 10 Desember 2026

- Hard gate: daftar memakai toko API yang terhubung, tanpa percakapan atau jumlah pesan buatan. Label menyebut akses Webchat resmi dan API pembaca chat yang belum terverifikasi. Tautan wilayah berasal dari daftar domain tetap; tidak membawa token atau otomatis mengganti akun toko.
- Purpose gate: menu Chat Toko, pencarian dan nama/ID/wilayah memudahkan membuka chat toko. Modul dimuat saat tab dibuka, memakai status toko yang sudah tersedia, tanpa dependensi, gambar atau iframe baru.
- Liveliness: ENERGY 1 / RHYTHM 1 / MOTION 1 dipertahankan. Screenshot desktop tema terang/gelap diperiksa dengan gaya panel datar dan kontrol yang sama. Pengujian viewport ponsel untuk revisi ini belum terverifikasi; alat tetap melaporkan lebar desktop.
- Craftsmanship: login QA kembali ke #chat; pencarian tanpa hasil dan pencarian ID toko, dua tautan toko, serta log browser tanpa error diperiksa. Tombol membuka domain resmi `/webchat` dan terbukti diarahkan ke halaman `new-webchat/conversations` berjudul Chat Penjual Shopee. Tidak membuka percakapan, mengirim pesan, mengubah penugasan chat atau izin subaccount. Tiga tes auth/Vercel lulus.

## Produk, statistik dan jadwal naikkan, 10 Desember 2026

- Hard gate: produk berasal dari API aplikasi Seller utama; data uji hanya pada server QA terpisah. Penjualan yang tidak tersedia tetap null, bukan nol. Statistik API tidak diberi label 7/30 hari atau peringkat global. Tidak mengaktifkan jadwal pada toko produksi selama QA.
- Purpose gate: tabel terjual, stok, dilihat, rating, harga dan SKU membantu memilih produk hero. Tidak menambahkan grafik, thumbnail, font atau dependensi. Modul Produk dimuat saat tab dibuka dan paginasi memakai 50 produk.
- Liveliness: tetap ENERGY 1 / RHYTHM 1 / MOTION 1 sesuai DESIGN.md; kontrol native, panel datar, warna dan tipografi yang sama. Kedua tema diperiksa dengan screenshot ponsel.
- Craftsmanship: browser QA membuktikan login kembali ke #produk, batas 5 pilihan, simpan aturan, hasil boost pada transport Shopee tiruan, jadwal berikutnya 4 jam, tombol manual ditahan selama cooldown, pilihan bertahan setelah reload, pagination 51 item, pencarian kosong, urutan terjual serta angka terjual/stok pada pilihan. Saat izin toko kedua ditolak, data toko pertama dikosongkan. Lebar dokumen sama dengan viewport 320/375 piksel. Eksekusi produksi belum diuji karena pemilik belum memilih produk.
- Integritas: tes mencakup reservasi sebelum efek eksternal, dua worker bersamaan, restart/crash, timeout tanpa kirim ulang, kegagalan sebagian, cooldown eksternal, validasi kepemilikan/status/stok, izin statistik yang ditolak, data hilang dan perlindungan login/worker. Penjadwal online memakai GitHub Actions; status heartbeat membedakan worker tersedia dan tidak terdeteksi. Jadwal paling cepat 4 jam, tanpa janji waktu eksekusi tepat.
- Verifikasi produksi: deployment 0bedc8f Ready; SARMON OFFICIAL menampilkan halaman 1–50 dari 58 produk dengan angka terjual/dilihat/rating dari Shopee tanpa peringatan statistik hilang. Jadwal toko tidak diaktifkan dan tidak ada produk asli yang dinaikkan saat pemeriksaan. Sebanyak 31 tes standar lulus, 2 tes PostgreSQL opsional dilewati. Worker GitHub sudah dipasang, tetapi pemanggilan pertama ditolak Bot Protection Vercel (HTTP 429 challenge). UI menahan aktivasi otomatis karena heartbeat belum ada. Draf pengecualian khusus endpoint, metode POST dan header berkunci disiapkan; penerapannya menunggu persetujuan pemilik.
- Penyelesaian worker: pemilik menyetujui pengecualian khusus tersebut. Rule `Authorized product boost worker` sudah dipublikasikan dengan syarat path sama persis, metode POST dan authorization berkunci yang cocok. Respons berkunci HTTP 200, tanpa challenge, dengan 0 pekerjaan karena belum ada produk yang dipilih. GitHub Actions run 48443048594 selesai success. Dashboard menunjukkan pemeriksaan terakhir 10 Desember 2026 07.49 WIB dan kontrol aktivasi siap dipakai; jadwal toko tetap tidak aktif. Autentikasi aplikasi tidak dihapus.

## Tampilan ringan, 6 Desember 2026

- Hard gate: login QA berhasil; data contoh tetap berlabel DEMO dan tidak memakai data produksi. Lebar dokumen sama dengan viewport 375 piksel pada Penjualan, Affiliate dan Koneksi API, serta 320 piksel pada Koneksi API. Log error browser kosong.
- Purpose gate: panel datar, login satu formulir, font sistem dan tanpa aset/dependensi baru. Info API serta evaluasi iklan dilipat untuk mengutamakan data utama.
- Liveliness: arah saat ini ENERGY 1 / RHYTHM 1 / MOTION 1 sesuai DESIGN.md. Screenshot desktop dan ponsel diperiksa pada tema terang; tema gelap tetap tersedia, tetapi screenshot gelap untuk revisi ini belum diperiksa ulang.
- Craftsmanship: login, perpindahan Penjualan/Iklan/Affiliate/Koneksi, empat profil koneksi, dan disclosure Info API/evaluasi diperiksa di browser. Catatan request server QA membuktikan modul affiliate, evaluasi, dan koneksi tidak dimuat saat Penjualan pertama dibuka; masing-masing dimuat saat dibutuhkan. Resize tidak menambah request API pada sesi ini.
- Ukuran: JavaScript awal Penjualan turun dari 79.709 menjadi 58.238 byte sebelum kompresi (sekitar 27%, tidak termasuk theme.js yang tidak berubah). Ini pengukuran ukuran sumber, bukan skor kecepatan jaringan atau LCP. Tiga tes auth/Vercel lulus.

Tanggal: 29 November 2026. Mode: during, pilihan sesi pengguna.
Lingkup: login, shell dashboard, filter toko, lima halaman operasional, dan proteksi server lokal.
Hasil: PASS untuk implementasi lokal yang diperiksa. Deployment Vercel dan keberhasilan otorisasi Shopee belum termasuk hasil ini.

## Hard gate

- R-02 PASS: teks UI yang diubah menggunakan titik atau pemisah tengah, tanpa em dash.
- R-03 PASS: pengukuran browser menunjukkan document width sama dengan viewport pada lebar CSS 320 piksel di semua lima halaman dan login; laporan diperiksa ulang pada kedua tema setelah perbaikan select.
- R-17 PASS: ringkasan toko berasal dari `/api/status`; angka penjualan berasal dari laporan impor yang sudah ada, dan periode tanpa catatan ditandai belum ada data.
- R-18 PASS: tidak ada testimoni atau profil orang pada halaman baru.
- R-23 PASS: tidak membuat logo, avatar, foto, atau ilustrasi; nama aplikasi tetap berupa teks. Navigasi memakai fitur aplikasi yang sudah ada.
- R-24 PASS: kelima tautan menu membuka section nyata dan judul halaman yang sesuai di browser.
- R-25 PASS: pemeriksaan 33 pasangan warna per tema tidak menemukan kegagalan; teks minimal 4.5 dan kontrol/seri minimal 3.0. Tombol oranye terang memiliki rasio 5.82, dan tombol pada tema gelap 10.08.
- R-26 PASS: login, tampilkan sandi, keluar, tema, filter, pencarian, rentang, laporan, unggahan, ubah nama, batal dan hapus diuji. Otorisasi Shopee dinonaktifkan dengan keterangan ketika callback belum diatur.
- R-27 PASS: login menampilkan pemeriksaan akses dan error; halaman data memiliki status memuat, error global, serta kondisi tanpa data. Kesalahan tanggal dan URL koneksi diuji.
- R-28 PASS: tidak menambahkan FAQ.
- R-32 PASS: kontrol memakai elemen native, skip link dan focus-visible tersedia; Escape menutup pilihan toko dan dialog, diuji di browser.
- R-33 PASS: perubahan ditulis pada HTML, CSS, JS dan server melalui patch sumber; tidak ada script penulis ulang CSS.
- R-34 PASS: login dan dashboard diperiksa visual dalam tema terang dan gelap; tombol tema dan penyimpanan pilihan berfungsi.
- R-35 PASS: aplikasi dijalankan pada server lokal; pengujian otomatis lulus dan interaksi browser direkam dalam catatan di bawah.
- R-36 PASS: tidak menambahkan klaim kepatuhan, jumlah pelanggan, atau skor performa.
- R-37 PASS: arah terang, rapi, aksen oranye dipilih pengguna sebelum perubahan UI; keputusan dicatat di DESIGN.md.
- R-38 PASS: tidak ada aktivitas atau metrik rekaan pada tampilan; akun dan laporan QA hanya digunakan pada salinan data sementara.
- R-39 PASS: field baru memiliki label terlihat, state disabled/loading, kontrol native dan fokus; tidak ada animasi berulang atau ARIA tab yang tidak lengkap.
- R-40 PASS: tidak ada media atau script pihak ketiga baru; grafik memiliki area minimum yang dicadangkan; tidak melaporkan skor performa.

## Purpose gate

- R-01 PASS: tidak memakai gradient atau glow.
- R-04 PASS: tidak menambahkan pustaka ikon; dot grafik mengidentifikasi seri toko dengan label teks.
- R-06 PASS: font sistem dipilih untuk pembacaan tabel dan angka tanpa unduhan font, alasannya dicatat di DESIGN.md.
- R-07 PASS: tidak ada pola grid dekoratif pada latar; garis dalam grafik adalah sumbu data.
- R-08 PASS: tidak menambahkan panah dekoratif ke tombol.
- R-09 PASS: badge hanya untuk mode contoh, sumber data, dan status promosi; semuanya menyatakan status.
- R-10 PASS: tidak menggunakan backdrop blur atau glassmorphism.
- R-12 PASS: bidang utama rata tanpa bayangan besar; tooltip memakai elevasi karena muncul di atas grafik.
- R-13 PASS: tidak ada glow.
- R-14 PASS: ringkasan periode memakai satu bidang pembanding, dengan penekanan hari ini; bukan kartu fitur pemasaran.
- R-19 PASS: tidak ada animasi masuk atau gerakan otomatis; hanya state hover, fokus dan active.
- R-22 PASS: tidak ada ilustrasi generik.

## Liveliness

- Dials PASS: ENERGY 1 / RHYTHM 2 / MOTION 1 tercantum di DESIGN.md dan diumumkan sebelum implementasi UI.
- Konsistensi PASS: layout operasional tenang, form login terpisah dari daftar kemampuan, ringkasan diikuti grafik dan tabel sesuai tugas.
- Fokus PASS: formulir adalah fokus login; isi pekerjaan aktif adalah fokus dashboard.
- Spasi PASS: kelompok field, ringkasan, panel grafik dan tabel memiliki jarak yang berbeda sesuai hubungan.
- Aksen PASS: oranye dipakai untuk aksi utama, navigasi aktif dan ringkasan hari ini.
- Motif PASS: nama produk dua baris, pembanding periode dan kosakata sumber laporan/API dipakai konsisten.
- Design Read PASS: audiens tim operasional, arah visual dan ketiga dial ditetapkan sebelum pembuatan.

## Craftsmanship dan quality locks

- C-1 PASS: keputusan warna, huruf, navigasi, jarak, radius dan grafik memiliki alasan pada DESIGN.md.
- C-2 PASS: kontrol baru memakai handler nyata dan API; tidak ada login yang hanya menyimpan flag di browser.
- C-3 PASS: halaman mengikuti penjualan, promosi, iklan, laporan dan toko yang memang sudah diimplementasikan.
- C-4 PASS: tampilan 320 piksel dan desktop diperiksa; pembatalan dialog, filter tanpa hasil, input salah dan sesi keluar diuji.
- C-5 PASS: statistik toko berasal dari data aplikasi; data QA dipisahkan dari data lokal pengguna.
- R-05 PASS: tidak menambahkan hero pemasaran, pricing, logo pelanggan, atau feed aktivitas ke dashboard.
- R-11 PASS: kontrol memakai radius 5–6 piksel, panel 10–12, tanpa menjadikan semua elemen kapsul.
- R-15 PASS: CTA menyebut aksi: Masuk ke dashboard, Simpan nama, Unduh Excel, Hapus laporan.
- R-16 PASS: tidak menambahkan slogan AI atau klaim pemasaran generik.
- R-20 PASS: sumber API/impor, pemilihan multi toko, perbandingan periode dan metrik Shopee membentuk isi workspace.
- R-21 PASS: terang menjadi bawaan sesuai permintaan, tema gelap tetap tersedia.
- R-29 PASS: oranye dan slate menjadi kelompok warna utama; hijau/merah menyatakan delta data dengan simbol dan label.
- R-30 PASS: tidak meniru tampilan produk lain atau memakai template produk tertentu.
- R-31 PASS: alasan setiap keputusan visual utama tersimpan pada DESIGN.md.

## Bukti pengujian

`npm test` lulus tiga skenario integrasi dengan puluhan assertion: pembuatan akun pertama, penolakan setup publik dan berulang, kata sandi salah, hash tanpa password mentah, cookie HttpOnly/SameSite/Secure, penolakan API dan file Excel tanpa login, CSRF, state callback, upload CSV, ganti nama, hapus laporan, logout lokal, limit login, dan penolakan tanda tangan cookie yang dimodifikasi. Skenario Vercel mengimpor entry point Function tanpa membuka listener tambahan, memeriksa HTML dan aset login, menerima body JSON yang sudah diparse, dan menolak penulisan data pada filesystem sementara.

Pemeriksaan browser menggunakan akun QA terpisah: login salah dan benar; tampilkan sandi; logout dan login ulang; kelima menu; pencarian Genxus dan pencarian tanpa hasil; pilihan satu toko; Escape; seluruh lima periode penjualan; seluruh enam preset iklan; tanggal khusus serta tanggal terbalik; periode laporan dan batas iklan; unduhan Excel; unggahan CSV; perubahan nama toko QA; pembatalan serta penghapusan laporan QA; dialog Escape; URL koneksi tanpa code/shop_id; tema terang dan gelap; serta pemeriksaan lebar halaman.

Unggah, ubah nama dan hapus melalui UI memakai salinan data di folder sementara. Akun pengguna pada port 5173 belum dibuat oleh agent. Halaman `/login` disiapkan agar pengguna menentukan kredensialnya sendiri.

## Batas hasil

Keberhasilan penukaran token Shopee belum diuji karena persetujuan toko belum dilakukan pemiliknya. Tindak lanjut menemukan host sandbox baru berhasil mengarahkan pasangan kredensial Test ke halaman otorisasi Shopee (HTTP 302); selisih jam server adalah nol detik. Callback Vercel kini berfungsi sebagai perantara menuju callback lokal dengan penanda sesi yang sama, tanpa menukar kode atau menyimpan token di serverless.

Perantara callback diperiksa dengan kode QA buatan: tujuan link lokal, penghapusan query sensitif dari address bar, keadaan hasil lengkap/tidak lengkap, tema terang/gelap, dan lebar CSS 320 piksel tanpa overflow. Teks, warna, font dan kontrol memakai sistem desain yang telah diperiksa di atas.

Pratinjau Vercel memakai data contoh, menampilkan keterangan penyimpanan belum diaktifkan, dan memerlukan environment admin untuk login. Arsitektur data berbasis file memerlukan adaptasi penyimpanan untuk memakai data asli pada serverless, sebagaimana dijelaskan di README.

## Tindak lanjut Affiliate AMS

- Hard gate PASS untuk modul pengelolaan lokal: tidak membuat profil atau data affiliate rekaan di workspace pengguna; daftar dimulai kosong. Target 1.000 diberi label target pengguna, bukan kuota terverifikasi. Status antrean selalu belum dikirim.
- Purpose gate PASS: menggunakan warna, tipografi dan kontrol yang sudah diperiksa; pilihan satu toko memisahkan komisi dan target per toko; tidak menambahkan ikon atau ilustrasi.
- Liveliness PASS: tetap ENERGY 1 / RHYTHM 2 / MOTION 1; isi berfokus pada rencana, kandidat dan antrean, dengan tabel berhalaman 25 baris.
- Craftsmanship PASS untuk lingkup pengelolaan lokal: simpan rencana, duplikat username, kecualikan/sertakan kembali, siapkan antrean, batalkan, pencarian tanpa hasil, pagination kedua tabel, ganti toko dan unduh CSV diuji di browser dengan data QA terpisah.
- Resilience PASS: lebar dokumen 320 sama dengan viewport pada tema terang dan gelap; form input dan fokus terlihat; log browser pada pengujian modul tidak mengandung error runtime.
- Integritas antrean PASS: pengujian otomatis membuktikan batas 1.000 berlaku terpisah untuk dua toko, bertahan saat store dibuat ulang, dan hanya kandidat yang belum pernah masuk antrean dipilih pada hari berikutnya. Input invalid tidak ditulis, snapshot komisi tetap, dan ekspor melindungi sel teks dari formula CSV.
- Batas kemampuan: pengiriman otomatis dan penjadwalan belum diimplementasikan karena endpoint/izin AMS belum terverifikasi. Ini tidak dianggap hasil pengujian pengiriman. Tidak ada undangan yang dikirim ke affiliate.

## Tindak lanjut evaluasi iklan

- Hard gate PASS untuk evaluasi dan pencatatan persetujuan: metrik bersumber dari data, estimasi/missing/API error menahan rencana, target 9× dan tanpa batas berasal dari pengguna, keputusan tidak dilabeli sebagai eksekusi.
- Purpose gate PASS: komponen menggunakan token warna dan huruf yang telah diperiksa, tanpa aset baru. Form aturan dilipat agar grafik tetap dapat dipindai.
- Liveliness PASS: tetap ENERGY 1 / RHYTHM 2 / MOTION 1, dengan hierarki aturan, temuan dan rencana perubahan di dalam pekerjaan Iklan.
- Craftsmanship PASS: simpan aturan tanpa batas, evaluasi sekarang, aktif/nonaktif jadwal, hasil data tidak lengkap, dan perubahan toko diuji melalui UI; persetujuan dan penolakan diuji dengan dua kampanye QA pada data sementara terpisah.
- Resilience PASS: formulir dan tabel diperiksa pada kedua tema di lebar CSS 320 piksel tanpa overflow; focus field terlihat; log runtime modul kosong.
- Integritas PASS: tes membuktikan kanal Meta tidak masuk metrik evaluasi, jadwal tidak berjalan berulang sebelum satu jam, periode kampanye berhenti kemarin, data estimasi/missing menahan rekomendasi, impor tidak menghasilkan rencana kampanye, keputusan duplikat dan kedaluwarsa ditolak, serta keputusan selalu applied=false.
- Batas hasil: tidak ada perubahan bid, anggaran atau status kampanye yang dikirim ke Shopee. Penjadwal memerlukan server lokal berjalan; penjadwal Vercel dan penyimpanan aturan online belum aktif.

## Koneksi toko online — 1 Desember 2026

Status penyimpanan membedakan koneksi toko PostgreSQL dari upload laporan, affiliate dan aturan iklan yang masih lokal. Toko kosong tidak diganti data contoh bila database aktif. Tombol otorisasi mengikuti kesiapan konfigurasi; nama variabel yang belum tersedia ditampilkan tanpa nilai secret. Perubahan mempertahankan layout dan arah visual pada DESIGN.md.

## Penyesuaian API toko, 2 Desember 2026

- Hard gate PASS untuk perubahan ini: data nyata dari 16 toko tetap terhubung; wilayah ID/TH/MY/PH berasal dari metadata Shopee. Undangan dan perubahan kampanye tidak dinyatakan terkirim/diterapkan. Label mata uang mengikuti sumber; agregasi campuran ditolak oleh tes backend.
- Purpose gate PASS: memakai kontrol, warna dan tipografi yang sudah ada. Filter mata uang mencegah total lintas negara terbaca sebagai rupiah; tabel akses menyatakan hasil panggilan aktual dan keadaan belum diperiksa.
- Liveliness PASS: mempertahankan ENERGY 1 / RHYTHM 2 / MOTION 1 pada DESIGN.md, aksen oranye dan hierarki pekerjaan toko, tanpa aset atau animasi baru.
- Craftsmanship PASS: di produksi, filter IDR/MYR, buka pengaturan evaluasi, pembaruan metadata dan muat status API dijalankan. Data Ads dua toko terpilih serta Ads MYR terbaca. Form affiliate dan aturan online aktif; tidak menambahkan kandidat uji atau mengubah aturan produksi. Operasi tulis, rollback dan konkurensi workspace dibuktikan dengan PostgreSQL 17 terpisah.
- Resilience PASS: lebar dokumen sama dengan viewport 320 piksel pada tema terang dan gelap; fokus keyboard pada pilihan toko memiliki outline solid. Screenshot desktop memperlihatkan label filter dan ringkasan tanpa tumpang tindih. Log error runtime browser kosong pada pemeriksaan modul.
- Validasi PASS: 18 tes standar lolos; 2 tes PostgreSQL opsional dijalankan terpisah dan lolos bersama tes enkripsi. Pengujian mencakup cache, batas konkurensi, isolasi toko, mata uang laporan/Excel dan evaluasi online saat panel dibuka. Tidak ada klaim worker/cron produksi berjalan ketika dashboard ditutup.

## Tindak lanjut timeout sinkronisasi, 3 Desember 2026

Pemeriksaan browser lanjutan menemukan HTTP 504 pada riwayat penjualan dan laporan untuk pilihan banyak toko. Catatan log kosong di atas hanya berlaku pada pemeriksaan awal modul, bukan seluruh sesi. Anggaran API 35 detik, penyimpanan harian bertahap, serta pengurangan endpoint laporan ditambahkan untuk menangani temuan ini. Tes membuktikan anggaran permintaan terisolasi, pekerjaan yang ditunda tidak dijalankan, satu hari yang sudah selesai tetap tersimpan dan pemeriksaan berikutnya melanjutkan hari lain tanpa menulis hari tertunda sebagai nol.

## UI/UX Pro Max, 3 Desember 2026

- Hard gate PASS untuk lingkup perubahan: login dan enam menu diuji pada server QA lokal terpisah dengan label DEMO. Tidak ada data, kandidat atau aturan produksi yang ditambahkan. Lebar dokumen sama dengan viewport 320, 375, 768, 1024 dan 1440 piksel pada pemeriksaan dashboard; enam menu juga diperiksa di 375 piksel. Log error browser kosong.
- Purpose gate PASS: komposisi tetap berfokus pada pilihan toko, periode dan perbandingan; hasil gaya Data-Dense Dashboard dipakai, pola landing Enterprise Gateway tidak diterapkan. Oranye dan font sistem dipertahankan sesuai DESIGN.md. Tidak menambah font unduhan, ikon, gambar atau dependensi.
- Liveliness PASS: ENERGY 1 / RHYTHM 2 / MOTION 1 dipertahankan; angka hari ini menjadi fokus, header lebih ringkas, filter menjadi satu bidang kontrol, dan formulir login muncul sebelum pengantar di ponsel. Tombol masuk berada pada posisi bawah 564 piksel dalam viewport 375×812.
- Craftsmanship PASS: login QA berhasil; tampil/sembunyikan sandi, tema terang/gelap, pencarian toko kosong, buka/tutup pilihan toko, enam tautan menu dan muat ulang data dijalankan. Fokus keyboard pada summary terlihat dengan outline solid. Kontrol yang diperbesar mempunyai tinggi minimal 44 piksel; input ponsel 16 piksel. Transisi hanya warna dan dinonaktifkan lewat prefers-reduced-motion pada CSS.
- Kontras teks PASS untuk pasangan token yang dipakai: teks utama/latar 14,38:1 terang dan 16,15:1 gelap; teks sekunder/bidang putih 6,25:1 dan bidang gelap 8,41:1; teks tombol utama 5,82:1 terang dan 10,08:1 gelap. Tema gelap juga diperiksa dengan screenshot ponsel, bukan hanya diasumsikan dari tema terang.

## Integrasi Affiliate dan Ads Monitoring, 3 Desember 2026

- Hard gate PASS: kedua kategori aplikasi dan domain redirect diperiksa di console Shopee. Panel tidak menyatakan koneksi berhasil hanya karena key tersimpan; kesiapan kredensial, otorisasi toko dan pembacaan endpoint merupakan status berbeda. Key tidak diisi ulang atau dikirim kembali pada respons.
- Purpose gate PASS: menggunakan bahasa visual dan token yang sudah ada. Dua integrasi memakai bagian terstruktur dengan formulir disclosure; tidak menambah aset, font, animasi atau dependensi.
- Liveliness PASS: tetap ENERGY 1 / RHYTHM 2 / MOTION 1; tombol otorisasi hanya ditekankan ketika kredensial tersedia tetapi toko belum diotorisasi. Partner ID dan status menjadi isi utama setiap integrasi.
- Craftsmanship PASS: pada server QA terpisah, validasi key invalid, simpan kredensial uji kedua integrasi, muat ulang status, buka/tutup formulir, input key kosong setelah simpan, dan fokus keyboard diuji. Lebar dokumen sama dengan viewport 320 dan 375 piksel; screenshot formulir menunjukkan field dan bantuan tetap terbaca; tema gelap diperiksa dan log error browser kosong.
- Integritas PASS: tes otomatis memeriksa enkripsi key, penolakan penggantian aplikasi utama, state silang integrasi, pemisahan token, signature Ads Service, cache pembacaan, penolakan endpoint tulis dan callback PostgreSQL terpisah dari koneksi utama. Otorisasi toko asli tetap memerlukan persetujuan pemilik di Shopee. Tidak ada undangan atau perubahan kampanye yang dikirim saat pengujian.

## Pemetaan kategori Shopee, 6 Desember 2026

- Hard gate PASS: pusat Koneksi API menampilkan empat nama/kategori/Partner ID sesuai screenshot pengguna. Brand Portal menampilkan keadaan belum terintegrasi, tanpa grafik atau angka brand buatan. Backend menolak otorisasi/token Brand Portal melalui alur Seller. Tidak ada key, token atau otorisasi produksi yang diubah pada pengujian.
- Purpose gate PASS: konteks sumber API menjelaskan fungsi kategori pada Penjualan, Iklan, Affiliate dan Brand Portal. Tautan modul dan tombol koneksi utama membawa ke tujuan yang benar. Kategori tidak ditampilkan sebagai jaminan izin endpoint.
- Liveliness PASS: ENERGY 1 / RHYTHM 2 / MOTION 1 dan palet oranye/terang dipertahankan; tema gelap diperiksa. Tidak menambah font, aset dekoratif atau library frontend.
- Craftsmanship PASS: login QA, navigasi #connections, tautan modul, halaman Brand Portal, fokus ke koneksi utama, disclosure kredensial, muat koneksi, dan batasan tombol Brand Portal dijalankan di browser. Screenshot sesudah pembaruan masih memperlihatkan draft key QA dalam bentuk tersamar. Halaman diuji pada lebar 320/375/768/1440 tanpa overflow dokumen; log error browser kosong.
- Integritas PASS: 24 tes utama lolos. Dua tes PostgreSQL opsional dijalankan terpisah dan lolos, termasuk katalog empat aplikasi, pemisahan toko/Partner ID, perlindungan secret dan pencegahan penguncian saat profil lain dibuka dari transaksi workspace. Skema diinisialisasi sekali per pool agar ALTER TABLE tidak dijalankan ulang di tengah transaksi profil lain.
- Tautan langsung PASS: login ulang dari `/login#connections` pada QA kembali ke halaman Koneksi API dan menampilkan empat profil; daftar tujuan redirect dibatasi ke hash modul yang dikenal.
