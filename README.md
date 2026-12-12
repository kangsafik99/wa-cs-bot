# WA CS Bot

Agen AI customer service WhatsApp untuk bisnis sendiri (Baileys v7, Node.js).
Spesifikasi lengkap dan urutan fase ada di [CLAUDE.md](CLAUDE.md).

**Status: Fase 4 (Belajar).**
- Fase 1: koneksi WhatsApp (QR atau pairing code), reconnect otomatis, ping → pong, pemisahan
  pesan `fromMe` dari HP vs dari bot, log pesan mentah kontak baru, `/health`, Dockerfile.
- Fase 2: dashboard **React + Vite + TypeScript + Tailwind + shadcn/ui** di `web/`, mengikuti kanvas
  acuan: login (bcrypt + sesi di SQLite), rail navigasi + header status (WA, mode agen, AI), inbox
  realtime (antrian, daftar chat dengan waktu tunggu, percakapan, info kontak), balas manual, ambil
  alih/kembalikan ke agen, koneksi WA (QR, pairing code, restart, logout) di Pengaturan, ganti
  password. Halaman yang fiturnya belum dibangun tampil sebagai kerangka. Semua pesan tersimpan di
  `data/bot.db`.
- Fase 3: **knowledge base** (teks, FAQ, PDF, Word .docx, URL website dengan "Ambil ulang"),
  pemotongan ±500–800 token dengan overlap, index **SQLite FTS5** (+ embedding opsional → pencarian
  hybrid), preview potongan, edit/hapus/aktif-nonaktif, **Identitas bisnis**, dan **Uji tanya**
  (potongan yang ditemukan + draf JSON agen). **Provider AI** (Claude, OpenAI, custom kompatibel
  OpenAI) diatur dari Pengaturan dengan rantai cadangan, circuit breaker, tes koneksi, dan API key
  tersamar.

## Jalankan lokal

Butuh Node.js 20+.

```bash
npm install
```

```bash
npm --prefix web install
```

```bash
cp .env.example .env
```

Build dashboard sekali, lalu jalankan server:

```bash
npm run build
```

```bash
npm start
```

Saat mengembangkan dashboard, jalankan backend (`npm start`) dan dev server Vite bersamaan. Vite
(port 5173) mem-proxy `/api` dan `/socket.io` ke backend di port 3000:

```bash
npm run dev:web
```

QR muncul di terminal. Di HP buka **WhatsApp → Perangkat tertaut → Tautkan perangkat**, lalu scan.
Jika ingin login dengan pairing code, isi `PAIRING_NUMBER` di `.env` (contoh `6281234567890`).
Kode 8 digit akan muncul di log, lalu masukkan di **Tautkan dengan nomor telepon**.

Dashboard: buka `http://localhost:3000`, lalu masuk dengan `ADMIN_PASSWORD`. Halaman **Pengaturan**
menampilkan QR, pairing code, serta tombol restart dan logout sesi.

`ADMIN_PASSWORD` hanya dipakai saat aplikasi pertama kali jalan. Setelah itu, password disimpan
(dalam bentuk hash bcrypt) di DB dan bisa diganti dari halaman **Pengaturan**.

Tes:

```bash
npm test
```

## Deploy di Easypanel

1. Buat **App** baru, sumber **GitHub** → repo ini, build method **Dockerfile** (multi-stage: dashboard
   di-build di dalam image, tidak perlu build manual).
2. **Mounts**: tambahkan volume dengan mount path `/app/data`. Tanpa volume ini,
   sesi WA hilang dan Anda harus scan QR lagi setiap kali redeploy.
3. **Environment**: salin dari `.env.example` (minimal `PORT=3000`, `TZ=Asia/Jakarta`).
   Isi juga `ADMIN_PASSWORD` dan `SESSION_SECRET` (string acak panjang).
4. **Domains**: arahkan domain ke port `3000` (HTTPS otomatis). Cek `https://domain-anda/health`.
5. Deploy, buka domain, masuk dengan `ADMIN_PASSWORD`, lalu hubungkan WhatsApp dari halaman **Pengaturan**.

## Checklist uji Fase 3

- [ ] **Pengaturan → Provider AI**: tambah minimal satu provider (mis. Claude dengan API key), klik
      **Tes koneksi** sampai "Berhasil", lalu Simpan. Pill "AI" di header berubah hijau.
- [ ] API key hanya tampil tersamar (mis. `sk-••••abcd`) dan tidak muncul lagi setelah disimpan.
- [ ] **Knowledge → Tambah sumber**: tambahkan teks, FAQ, satu PDF, satu .docx, dan satu URL. Semua
      berstatus "Ter-index" dengan jumlah potongan.
- [ ] Klik sebuah sumber: preview potongan tampil; nonaktifkan lalu aktifkan lagi; edit isinya lalu
      "Simpan & index ulang". Untuk URL, coba **Ambil ulang**.
- [ ] Isi **Identitas bisnis** (nama, jam buka, alamat, nada bicara), lalu Simpan.
- [ ] **Uji tanya** dengan pertanyaan yang jawabannya ada di knowledge: potongan yang relevan tampil
      di atas, draf menjawab sesuai knowledge dengan label "Berdasar knowledge ✓".
- [ ] Uji tanya hal yang **tidak** ada di knowledge (mis. harga produk fiktif): draf tidak mengarang,
      label "Tidak berdasar knowledge", keyakinan rendah.
- [ ] (Opsional) Tambah provider kedua, lalu isi API key yang salah di provider utama. Uji tanya tetap
      dijawab oleh cadangan dan provider utama berstatus "Diistirahatkan N mnt".
- [ ] (Opsional) Atur embedding OpenAI, klik **Bangun ulang index**. Label pencarian berubah menjadi
      "embedding + kata kunci".

## Checklist uji Fase 2

- [ ] Membuka `/inbox` tanpa login diarahkan ke halaman login. Password salah ditolak, password benar
      masuk ke Inbox.
- [ ] Header menampilkan "WhatsApp terhubung", "Mode agen: Belajar", dan status AI.
- [ ] Pesan masuk muncul di daftar chat **tanpa refresh**, dengan badge belum dibaca dan waktu tunggu
      (abu-abu < 5 mnt, oranye 5–29 mnt, merah ≥ 30 mnt).
- [ ] Antrian **Perlu dibalas** hanya berisi chat yang pesan terakhirnya dari pelanggan, urut terlama.
- [ ] Balas dari kolom dashboard. Pesan sampai di HP pelanggan dan berlabel "Admin (dashboard)".
- [ ] Balas langsung dari HP bisnis. Pesan muncul di dashboard dengan label "Admin (dari HP)".
- [ ] **Ambil alih** memberi badge "Manusia" di daftar chat; **Kembalikan ke agen** menghapusnya.
- [ ] Di HP (layar kecil), daftar chat dan percakapan tampil bergantian, tidak terpotong.
- [ ] Ganti password di **Pengaturan**, lalu masuk dengan password baru.
- [ ] Redeploy. Chat lama masih ada, dan WhatsApp tersambung lagi tanpa scan ulang.

## Checklist uji Fase 1

- [ ] Login lewat QR atau pairing code, dan log menampilkan `WhatsApp terhubung`.
- [ ] Dari nomor lain, kirim `ping`. Bot membalas `pong` (dengan status "sedang mengetik").
- [ ] Log pesan bot menampilkan `pesan keluar (dari bot)`.
- [ ] Ketik balasan langsung dari HP bisnis. Log menampilkan `pesan keluar (diketik manusia di HP)`.
- [ ] Restart/redeploy app. Bot tersambung lagi **tanpa** scan ulang.
- [ ] Hapus perangkat tertaut dari HP. Bot menghapus sesi lama dan menampilkan QR/kode baru.
- [ ] Chat dari nomor baru tercatat di `data/raw-first-messages.log`. Paling berguna jika dicoba dari
      **iklan Click-to-WhatsApp**, untuk memastikan field metadata iklan (dipakai di fase 8).

## Catatan teknis

- Baileys dikunci di `7.2.0` (tanpa `^`). Update hanya setelah membaca changelog di baileys.wiki.
- Kontak diidentifikasi dengan LID jika diketahui, dengan nomor (PN) disimpan berdampingan.
  Balasan dikirim ke JID persis seperti yang diterima.
- `markOnlineOnConnect: false` supaya HP bisnis tetap menerima notifikasi.
- Grup, status/broadcast, dan newsletter diabaikan.
- Jangan commit `.env` atau folder `data/`.
- Index kata kunci memakai FTS5 dengan tokenizer **trigram** ditambah stemming ringan Bahasa
  Indonesia pada pertanyaan, supaya "cicilan" cocok dengan "dicicil" dan "bayar" dengan "pembayaran".
- Provider Claude memakai SDK resmi `@anthropic-ai/sdk` dengan structured output (skema JSON draf).
  Untuk model yang mendukungnya (mis. `claude-opus-5-5`), fallback sisi server Anthropic saat model
  menolak (`fallbacks: "default"`) juga aktif; rantai cadangan aplikasi tetap berlaku di atasnya.
  Temperature tidak dikirim ke Claude karena model Claude terbaru menolaknya.
- Ambil URL menolak alamat internal (localhost/IP privat) dan membatasi ukuran halaman 8 MB.
- File upload asli disimpan di `data/uploads/knowledge/`.
- **History sync dimatikan** (keputusan Fase 4): bahan belajar diambil dari chat baru dan file
  ekspor chat. Sinkronisasi awal yang dibutuhkan Baileys untuk pemetaan LID↔PN tetap berjalan.
- Pasangan contoh: pesan pelanggan berturut-turut digabung jadi satu pertanyaan, balasan CS
  berikutnya (bisa beberapa bubble) jadi jawaban. Balasan yang datang lebih dari N jam (default 12)
  setelah pertanyaan dilewati. Contoh duplikat (teks sama) disimpan sekali.
- Draf bayangan dibuat ±5 detik setelah pesan pelanggan terakhir (beberapa bubble digabung), lalu
  dinilai ±45 detik setelah balasan CS terakhir. Jika pelanggan menulis lagi sebelum CS membalas,
  draf lama jadi "Kedaluwarsa" dan draf baru dibuat. Tanpa balasan CS dalam 48 jam → kedaluwarsa.
- Di mode Belajar, jika semua provider AI gagal saat membuat draf bayangan, draf ditandai "Gagal"
  dan dicatat di log saja. Tidak ada handover karena semua chat memang sudah dijawab manusia.
- Mode Persetujuan dan Otomatis belum bisa dipilih (dibangun di Fase 5 dan 6). Saran naik level
  tampil di halaman Agen, tetapi tidak pernah mengubah mode secara otomatis.
- "Kecualikan dari bahan belajar" menyembunyikan contoh lama kontak itu dari pencarian dan daftar,
  tanpa menghapusnya.
