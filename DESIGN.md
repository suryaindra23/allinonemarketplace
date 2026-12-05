# All in One Marketplace

Audience: tim operasional yang mengelola beberapa toko Shopee.
Direction: terang, rapi, aksen oranye Shopee, dipilih pengguna pada 29 November 2026.
Dials: ENERGY 1 / RHYTHM 2 / MOTION 1.

## Keputusan desain

- Latar abu dingin dan bidang putih memisahkan ruang kerja dari tabel tanpa bayangan besar.
- Oranye gelap memberi kontras pada tombol utama; oranye muda menyediakan bidang penekanan untuk periode hari ini.
- Tema terang menjadi bawaan sesuai pilihan pengguna; tema gelap tersedia dan disimpan di browser.
- Huruf sistem mengikuti perangkat pengguna agar angka, email, dan nama toko mudah dibaca tanpa unduhan font.
- Navigasi mendatar memisahkan penjualan, promosi, iklan, laporan, pengelolaan kandidat Affiliate AMS, dan pengelolaan toko.
- Ringkasan sumber membedakan toko hasil unggahan dan toko API, sehingga keberadaan toko tidak disalahartikan sebagai otorisasi.
- Pilihan toko ditempatkan dalam disclosure dengan pencarian agar 20 nama toko tidak mendominasi halaman.
- Grafik diberi ruang terbesar untuk menjawab tren omzet; tabel menyediakan pembandingan nilai per toko.
- Lima periode penjualan menggunakan satu bidang dengan pemisah karena metriknya setara; hari ini ditekankan untuk pemantauan harian.
- Login menggunakan formulir tunggal dan daftar kemampuan yang sudah ada, tanpa testimoni atau angka buatan.
- Label dua baris All in One Marketplace merupakan nama produk dalam teks; tidak ada logo, avatar, atau ilustrasi baru.
- Jarak 8, 16, 24, dan 40 piksel membedakan hubungan field, kelompok kontrol, panel data, dan pengantar.
- Radius 5 sampai 6 piksel untuk kontrol dan 10 sampai 12 piksel untuk panel membedakan fungsi kontrol dari wadah.
- Warna seri grafik menggunakan variasi oranye dan slate untuk membedakan toko; nama seri dan tabel tetap menjadi acuan nilai.
- Penanda status memuat label sumber atau mode demo; tidak ada badge promosi.
- Hover dan active merespons tindakan; tidak ada animasi otomatis.
- Ponsel memakai navigasi yang bisa digeser, dua kolom ringkasan, serta tabel yang dapat digeser dengan keyboard.
- Affiliate AMS memakai pilihan satu toko agar rencana komisi dan target harian tidak tercampur antar toko.
- Status antrean affiliate menyatakan belum dikirim; kemampuan pengiriman otomatis tidak ditampilkan sebagai aktif sebelum API undangan tersedia.
- Tabel kandidat dan antrean memakai halaman 25 baris supaya daftar ribuan kandidat tetap mudah dipindai.
- Evaluasi iklan berada pada tab Iklan, dengan aturan per toko, temuan dan rencana persetujuan dipisahkan agar rencana tidak terbaca sebagai perubahan yang sudah dijalankan.
- ROAS 9 dan ketiadaan batas biaya berasal dari jawaban pengguna; bidang peringatan biaya tetap kosong dan minimum evaluasi 0.
- Filter mata uang mendahului pilihan toko agar total tidak mencampur IDR, MYR atau mata uang lainnya. Label biaya evaluasi mengikuti mata uang toko yang dipilih.
- Status API memakai tabel per toko dengan waktu pemeriksaan dan kategori hasil aktual; status belum diperiksa tidak digambarkan sebagai izin tersedia.

## UI/UX Pro Max, 3 Desember 2026

Design Read: dashboard operasional marketplace untuk tim pengelola toko, terang dengan aksen oranye, ENERGY 1 / RHYTHM 2 / MOTION 1.

Pencarian `marketplace analytics dashboard light` menghasilkan gaya Data-Dense Dashboard: hierarki data, filter terlihat, tabel mudah dipindai dan biaya visual rendah. Pola landing Enterprise Gateway pada hasil yang sama tidak digunakan karena bukan alur aplikasi ini. Palet biru dan font Fira yang disarankan tidak menggantikan pilihan oranye dan font sistem yang sudah ditetapkan pengguna. Panduan heading hierarchy dan font-size scale dipakai untuk menjaga urutan judul dan angka.

- Header dipadatkan; navigasi mendatar tetap terlihat saat menggulir, dengan offset fokus 72 piksel agar kontrol tidak tertutup.
- Kondisi koneksi normal ditunjukkan pada ringkasan sumber, bukan banner peringatan. Keterbatasan unggahan dijelaskan di tempat unggahan.
- Mata uang dan pilihan toko disatukan dalam bidang filter putih; disclosure memiliki batas kontrol dan target sentuh 44 piksel.
- KPI mempertahankan pengelompokan periode, angka tabular dan penekanan hari ini; tidak menambahkan metrik atau ilustrasi contoh ke produksi.
- Pada ponsel, formulir login tampil lebih dulu, diikuti pengantar singkat. Font input 16 piksel menghindari zoom otomatis dan tombol tampilkan sandi memiliki target 44 piksel.
- Formulir, tombol dan navigasi memakai transisi warna 160 ms, tanpa perpindahan posisi saat ditekan. Reduced motion menghapus transisi.
- Integrasi tambahan ditampilkan sebagai dua baris terstruktur di Kelola toko, dengan Partner ID, kesiapan kredensial, jumlah toko terotorisasi dan hasil pembacaan API dipisahkan. Formulir key dilipat dan tidak pernah diisi ulang dari server.
- Sumber koneksi pada tabel iklan membedakan API toko utama dari Ads Monitoring; kredensial tersedia dan toko diotorisasi tidak dilabeli sebagai API berhasil terbaca.

## Pemetaan kategori, 6 Desember 2026

- Koneksi API menampilkan empat aplikasi dengan nama, kategori, fungsi modul, Partner ID dan status aktual. Tautan modul membawa pengguna ke alur kerja yang sesuai.
- Penjualan/promosi/laporan mengikuti Seller In House, iklan menjelaskan sumber Ads Service, dan Affiliate membedakan toko AMS terotorisasi dari toko rencana manual.
- Brand Portal memiliki halaman kesiapan sendiri; tidak menampilkan grafik atau data Seller dengan label brand. Keterbatasan integrasi ditulis di dekat kontrol yang belum tersedia.
- Nama kategori pada konteks modul berfungsi sebagai keterangan sumber, bukan badge promosi. Tetap memakai ENERGY 1 / RHYTHM 2 / MOTION 1 dan font sistem.
- Draft formulir hanya ditahan di memori halaman saat pembaruan status, tidak disimpan di browser storage dan tidak diisi ulang dari key server.
