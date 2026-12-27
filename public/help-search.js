// Pencarian panduan (retrieval BM25) di browser. Pertanyaan tidak dikirim ke server mana pun.
export const TOPICS = [
  { title: "Kenapa angka penjualan masih bertambah atau diberi tanda *?", keywords: "bintang sinkron loading lama kosong belum lengkap riwayat turun nol", tab: "penjualan", source: "README: Catatan data",
    text: "Tanda * berarti sebagian hari belum selesai diambil dari Shopee. Dashboard mengambil hari terbaru dahulu, maksimal 3 hari per toko setiap permintaan, lalu melanjutkan otomatis selama tab Penjualan terbuka. Persentase naik atau turun baru tampil setelah kedua periode lengkap." },
  { title: "Pesanan apa saja yang dihitung sebagai penjualan?", keywords: "omzet hitung rumus batal cancel unpaid belum bayar beda selisih", tab: "penjualan", source: "README: Catatan data",
    text: "Semua pesanan dihitung kecuali yang belum dibayar, dibatalkan, atau sedang dalam proses pembatalan. Nilainya memakai total pesanan dari Shopee pada tanggal pesanan dibuat dalam WIB. Pesanan yang lebih lama dari 14 hari dianggap final." },
  { title: "Bagaimana menghubungkan toko baru?", keywords: "tambah toko sambung otorisasi login subaccount konek integrasi", tab: "connections", source: "README: Menghubungkan toko asli",
    text: "Buka Koneksi API, lalu klik Buka halaman otorisasi Shopee. Masuk dengan akun penjual, pilih toko, dan tekan Confirm Authorization. Anda akan kembali ke dashboard dan toko muncul di daftar. Ulangi untuk setiap toko." },
  { title: "Kenapa toko luar negeri tidak muncul di Penjualan?", keywords: "malaysia thailand filipina mata uang kurs myr thb php hilang negara", tab: "penjualan", source: "README: Penyesuaian pemakaian API",
    text: "Dashboard menampilkan satu mata uang dalam satu waktu dan tidak mengonversi kurs. Ganti pilihan Mata uang di atas grafik untuk melihat toko negara lain. Jika wilayah toko belum diketahui, buka Koneksi API dan klik Perbarui info toko." },
  { title: "Bagaimana cara menaikkan produk otomatis?", keywords: "boost jadwal bump naik otomatis 5 produk aktifkan", tab: "produk", source: "README: Produk dan naikkan produk otomatis",
    text: "Buka Produk, pilih toko, lalu centang maksimal 5 produk aktif. Nyalakan jadwal otomatis dan tekan Simpan pengaturan. Produk yang sama dinaikkan paling cepat setiap 4 jam 2 menit. Tambahan 2 menit mencegah penolakan karena batas 240 menit dari Shopee." },
  { title: "Kenapa naikkan produk gagal atau menunggu?", keywords: "boost error ditolak 240 menit cooldown jeda gagal stok habis tidak jalan", tab: "produk", source: "README: Produk dan naikkan produk otomatis",
    text: "Shopee menolak produk yang sama sebelum 240 menit berlalu. Produk yang stoknya habis atau tidak aktif juga ditahan. Lihat alasannya di Riwayat proses. Jika tidak ada pemeriksaan jadwal dalam 45 menit, gunakan Perbaiki jadwal online." },
  { title: "Apakah angka terjual di tab Produk sama dengan penjualan 30 hari?", keywords: "terjual dilihat statistik produk rentang tanggal", tab: "produk", source: "README: Produk dan naikkan produk otomatis",
    text: "Tidak. Angka terjual dan dilihat berasal dari statistik produk Shopee yang tidak punya rentang tanggal. Urutan tabel hanya berlaku untuk halaman yang sedang dibuka, maksimal 50 produk." },
  { title: "Bagaimana membalas chat pembeli?", keywords: "pesan webchat customer balas percakapan", tab: "chat", source: "README: Akses Chat Toko",
    text: "Dashboard belum menampilkan isi chat. Buka Chat Toko, cari tokonya, lalu klik Buka Chat Shopee. Cocokkan nama dan ID toko di Webchat sebelum membalas, karena tautan tidak mengganti akun Shopee Anda." },
  { title: "Bagaimana arti ROAS dan evaluasi iklan?", keywords: "iklan ads roas target boros rugi evaluasi biaya kampanye 9", tab: "iklan", source: "README: Evaluasi iklan dan persetujuan rencana",
    text: "ROAS adalah omzet iklan dibagi biaya iklan. ROAS 9 berarti setiap Rp1 biaya iklan menghasilkan Rp9 omzet. Buka Evaluasi dan rencana perbaikan iklan di tab Iklan untuk mengatur target per toko. Evaluasi memakai data Iklan Shopee saja." },
  { title: "Apakah menyetujui rencana iklan mengubah kampanye di Shopee?", keywords: "setujui approve jeda pause kampanye otomatis seller centre", tab: "iklan", source: "README: Evaluasi iklan dan persetujuan rencana",
    text: "Tidak. Persetujuan hanya dicatat di dashboard. Terapkan perubahannya sendiri di Seller Centre." },
  { title: "Bagaimana mengunduh laporan bulanan ke Excel?", keywords: "download unduh excel xlsx rekap ekspor bulan", tab: "laporan", source: "README: Monitor Shopee",
    text: "Buka Laporan, pilih bulan terakhir dan jumlah bulan, lalu klik Unduh Excel. File berisi sheet Ringkasan, Per Toko, dan Data Bulanan." },
  { title: "File apa yang bisa diunggah?", keywords: "upload unggah csv xlsx meta ads cpas ekspor pesanan format tidak bisa", tab: "laporan", source: "README: Tanpa API: upload laporan",
    text: "Anda bisa mengunggah ekspor pesanan Shopee, ekspor Iklan Shopee, CSV Meta Ads, dan tabel rekap. Jenis file dikenali otomatis. Unggah file hanya tersedia di dashboard lokal, belum di versi online. Data baru menggantikan data lama pada periode yang sama." },
  { title: "Apakah undangan affiliate terkirim otomatis?", keywords: "ams afiliasi kreator invite undang antrean kandidat komisi", tab: "affiliate", source: "README: Pengelolaan Affiliate AMS",
    text: "Belum. Affiliate AMS hanya menyimpan kandidat dan menyiapkan antrean per hari. Unduh antrean sebagai CSV, lalu kirim undangan sendiri lewat Shopee." },
  { title: "Kenapa data iklan atau promosi menampilkan error izin?", keywords: "akses ditolak permission api error izin gagal otorisasi", tab: "connections", source: "README: Penyesuaian pemakaian API",
    text: "Setiap aplikasi Shopee punya izin sendiri. Buka Koneksi API dan lihat Akses API per toko. Untuk iklan, toko juga perlu diotorisasi di aplikasi Ads Monitoring. Belum diperiksa tidak berarti ditolak." },
];

const STOP = new Set("yang di ke dari dan atau itu ini apa apakah kenapa mengapa bagaimana cara saya anda untuk dengan pada adalah tidak bisa ada kok gimana caranya nya sih the".split(" "));
const SYNONYMS = { boost: "naik", bump: "naik", afiliasi: "affiliate", ads: "iklan", omset: "omzet", upload: "unggah", download: "unduh", pesan: "chat", konek: "hubung", sambung: "hubung", order: "pesanan", cancel: "batal", export: "ekspor", invite: "undang" };

function stem(word) {
  let out = word.replace(/(nya|lah|kah)$/, "");
  if (out.length > 5) out = out.replace(/(kan|an|i)$/, "");
  if (out.length > 5) out = out.replace(/^(meng|men|mem|me|peng|pen|pem|ber|ter|di)/, "");
  return out;
}
export function tokenize(text) {
  return (String(text).toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((word) => !STOP.has(word)).map((word) => stem(SYNONYMS[word] ?? word)).filter((word) => word.length > 1 || /\d/.test(word));
}

const K1 = 1.4;
const B = 0.6;
export function createHelpSearch(topics = TOPICS) {
  const docs = topics.map((topic) => {
    // Judul dan kata kunci diberi bobot lebih dari isi.
    const tokens = [...tokenize(topic.title), ...tokenize(topic.title), ...tokenize(topic.keywords), ...tokenize(topic.keywords), ...tokenize(topic.text)];
    const counts = new Map();
    for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
    return { topic, counts, length: tokens.length };
  });
  const average = docs.reduce((sum, doc) => sum + doc.length, 0) / docs.length;
  const idf = (token) => {
    const n = docs.filter((doc) => doc.counts.has(token)).length;
    return n ? Math.log(1 + (docs.length - n + 0.5) / (n + 0.5)) : 0;
  };
  return (query, limit = 3) => {
    const tokens = [...new Set(tokenize(query))];
    if (!tokens.length) return [];
    const ranked = docs.map((doc) => ({ topic: doc.topic, score: tokens.reduce((sum, token) => {
      const tf = doc.counts.get(token) ?? 0;
      return sum + (tf ? idf(token) * (tf * (K1 + 1)) / (tf + K1 * (1 - B + B * doc.length / average)) : 0);
    }, 0) })).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);
    // Buang hasil yang jauh lebih lemah daripada hasil teratas.
    return ranked.filter((item) => item.score >= ranked[0].score * 0.35).slice(0, limit).map((item) => item.topic);
  };
}

export function createHelpPanel() {
  const search = createHelpSearch();
  const dialog = document.getElementById("helpDialog");
  const input = document.getElementById("helpQuery");
  const results = document.getElementById("helpResults");
  const status = document.getElementById("helpStatus");
  const node = (tag, text, className) => Object.assign(document.createElement(tag), { textContent: text, className: className ?? "" });
  function article(topic) {
    const box = node("article", "", "help-result");
    const link = node("a", "Buka halaman terkait");
    link.href = `#${topic.tab}`;
    link.addEventListener("click", () => dialog.close());
    const foot = node("p", "", "small muted");
    foot.append(link, ` · Sumber: ${topic.source}`);
    box.append(node("h3", topic.title), node("p", topic.text), foot);
    return box;
  }
  function render() {
    const query = input.value.trim();
    if (!query) {
      status.textContent = "Contoh pertanyaan:";
      results.replaceChildren(...[0, 5, 3, 9].map((index) => {
        const button = node("button", TOPICS[index].title, "btn help-example");
        button.type = "button";
        button.addEventListener("click", () => { input.value = TOPICS[index].title; render(); input.focus(); });
        return button;
      }));
      return;
    }
    const found = search(query);
    status.textContent = found.length ? `${found.length} panduan ditemukan` : "Tidak ada panduan yang cocok. Coba kata lain, misalnya nama tab atau pesan error.";
    results.replaceChildren(...found.map(article));
  }
  input.addEventListener("input", render);
  document.getElementById("helpClose").addEventListener("click", () => dialog.close());
  return { open() { render(); if (!dialog.open) dialog.showModal(); input.focus(); } };
}
