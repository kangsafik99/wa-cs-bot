# WA CS Bot

Agen AI customer service WhatsApp untuk bisnis sendiri (Baileys v7, Node.js).
Spesifikasi lengkap dan urutan fase ada di [CLAUDE.md](CLAUDE.md).

**Status: Fase 2 (Dashboard dasar).**
- Fase 1: koneksi WhatsApp (QR atau pairing code), reconnect otomatis, ping → pong, pemisahan
  pesan `fromMe` dari HP vs dari bot, log pesan mentah kontak baru, `/health`, Dockerfile.
- Fase 2: dashboard **React + Vite + TypeScript + Tailwind + shadcn/ui** di `web/`, mengikuti kanvas
  acuan: login (bcrypt + sesi di SQLite), rail navigasi + header status (WA, mode agen, AI), inbox
  realtime (antrian, daftar chat dengan waktu tunggu, percakapan, info kontak), balas manual, ambil
  alih/kembalikan ke agen, koneksi WA (QR, pairing code, restart, logout) di Pengaturan, ganti
  password. Halaman yang fiturnya belum dibangun tampil sebagai kerangka. Semua pesan tersimpan di
  `data/bot.db`.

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
