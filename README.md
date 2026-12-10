# WA CS Bot

Agen AI customer service WhatsApp untuk bisnis sendiri (Baileys v7, Node.js).
Spesifikasi lengkap dan urutan fase ada di [CLAUDE.md](CLAUDE.md).

**Status: Fase 1 (Bot hidup).** Koneksi WhatsApp (QR atau pairing code), reconnect otomatis,
ping → pong, pemisahan pesan `fromMe` dari HP vs dari bot, log pesan mentah kontak baru,
`/health`, dan Dockerfile. Dashboard menyusul di fase 2.

## Jalankan lokal

Butuh Node.js 20+.

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm start
```

QR muncul di terminal. Di HP buka **WhatsApp → Perangkat tertaut → Tautkan perangkat**, lalu scan.
Jika ingin login dengan pairing code, isi `PAIRING_NUMBER` di `.env` (contoh `6281234567890`).
Kode 8 digit akan muncul di log, lalu masukkan di **Tautkan dengan nomor telepon**.

Saat berjalan, QR juga bisa dibuka sebagai gambar di `http://localhost:3000/qr` (otomatis refresh).

Tes:

```bash
npm test
```

## Deploy di Easypanel

1. Buat **App** baru, sumber **GitHub** → repo ini, build method **Dockerfile**.
2. **Mounts**: tambahkan volume dengan mount path `/app/data`. Tanpa volume ini,
   sesi WA hilang dan Anda harus scan QR lagi setiap kali redeploy.
3. **Environment**: salin dari `.env.example` (minimal `PORT=3000`, `TZ=Asia/Jakarta`).
   Untuk login QR, buka `https://domain-anda/qr`. Aktifkan **Basic Auth** di Easypanel supaya halaman ini tidak bisa dibuka orang lain.
   QR di log juga bisa dipakai, tapi kadang terpotong di tampilan log.
4. **Domains**: arahkan domain ke port `3000` (HTTPS otomatis). Cek `https://domain-anda/health`.
5. Deploy, lalu buka **Logs**.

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
