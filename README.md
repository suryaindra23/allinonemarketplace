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

Buka http://localhost:5173. Tidak perlu `npm install` karena dashboard ini tanpa dependensi.

Selama kredensial Shopee belum diisi, dashboard berjalan dalam **mode DEMO** dengan data contoh.

## Menghubungkan toko asli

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
