# All in One Marketplace

Audience: tim operasional pengelola beberapa toko Shopee.
Direction: tampilan seringan mungkin, sesuai permintaan 6 Desember 2026. Terang, ringkas, aksen oranye hanya untuk tindakan utama, pilihan aktif dan angka hari ini.
Dials: ENERGY 1 / RHYTHM 1 / MOTION 1.

## Prinsip tampilan ringan

- Font sistem, tanpa font unduhan, ilustrasi, ikon dekoratif, gradient, bayangan panel atau animasi otomatis.
- Header dan navigasi padat. Satu judul halaman; penjelasan API dilipat di Info API dan dimuat saat dibuka.
- Bagian data dipisahkan garis tipis, bukan kotak berlapis. KPI menggunakan satu bidang tabel dan angka tabular.
- Form login berdiri sendiri, tanpa pengantar pemasaran atau daftar fitur.
- Evaluasi dan rencana iklan dilipat. JavaScript serta data evaluasi dimuat saat pengguna membukanya.
- Modul Affiliate dan Koneksi memakai dynamic import. Halaman Penjualan tidak memuat atau mengambil katalog aplikasi yang belum dibuka.
- Resize hanya menggambar ulang grafik yang tampil, tanpa memuat ulang data API atau formulir.
- Produk dimuat per 50 item, hanya saat tab Produk dibuka. Tabel memuat terjual, stok dan statistik produk dari API; tanpa thumbnail agar pemuatan tetap ringan. Urutan terjual hanya berlaku untuk halaman aktif, bukan peringkat semua produk toko. Pilihan naikkan produk tetap manual, maksimal 5 per toko.
- Chat Toko memberi akses ke Webchat resmi sesuai wilayah, dengan nama dan ID toko untuk dicocokkan di Shopee. Tidak menampilkan percakapan atau jumlah pesan buatan. Membuka Webchat tidak berarti berpindah akun otomatis; API pembaca chat belum terverifikasi.
- Tema gelap tetap tersedia. Fokus keyboard, label field, target sentuh dan keadaan loading/error dipertahankan.
- Ponsel memakai dua kolom KPI, dengan periode hari ini memenuhi satu baris; tabel dapat digeser secara terpisah.

## Fungsi dan sumber

- Seller In House System untuk penjualan, promosi dan laporan operasional toko. Ads Service untuk monitoring dan evaluasi iklan.
- Affiliate Marketing Solution Management memasukkan toko AMS terotorisasi dan toko turunan. Kandidat serta antrean tetap rencana internal, bukan undangan terkirim.
- Brand Portal merupakan profil dan halaman kesiapan tersendiri. Tidak memakai data Seller sebagai analitik brand, dan belum memakai alur otorisasi Seller.
- Partner ID, kredensial tersedia, toko terotorisasi dan endpoint berhasil dibaca adalah keadaan berbeda. Katalog tidak menjamin seluruh izin API.
- Kredensial tidak ditampilkan kembali. Draft formulir hanya ditahan di memori halaman saat status diperbarui, bukan di browser storage.
- Target evaluasi ROAS 9, tanpa batas biaya, berasal dari pengguna. Persetujuan rencana belum mengeksekusi perubahan kampanye.

## Bukti desain

Pencarian UI/UX Pro Max `minimal dashboard efficiency` cocok dengan Minimalism & Swiss Style: elemen esensial, hierarki jelas, kontras tinggi, tanpa dekorasi berat. Rekomendasi diterapkan pada teknologi HTML/CSS/JavaScript native yang sudah ada; tidak menambahkan framework atau dependensi frontend.
