# WA CS Bot

Agen AI customer service WhatsApp untuk bisnis sendiri (Baileys v7, Node.js).
Spesifikasi lengkap dan urutan fase ada di [CLAUDE.md](CLAUDE.md).

**Status: Fase 9 selesai. Semua fase di CLAUDE.md sudah dibangun dan berjalan di Easypanel.**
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
- Fase 4: **belajar gaya chat**: contoh dari balasan CS (dashboard dan HP), import file ekspor chat
  WhatsApp (.txt/.zip), panduan gaya buatan AI dengan riwayat versi, mode **Belajar** dengan draf
  bayangan + skor, dan halaman **Kesiapan Agen**.
- Fase 5: **mode Persetujuan**: setiap pesan pelanggan dibuatkan draf yang tampil di percakapan
  (Kirim / Edit lalu kirim / Tolak) dan antrian "Draf menunggu". Status kedaluwarsa dan didahului,
  handover otomatis jika semua provider AI gagal. **Notifikasi Telegram** (draf baru, pengingat,
  handover, AI gagal/pulih, WA terputus, saran naik level) dan lonceng notifikasi di dashboard.
- Fase 6: **mode Otomatis** dengan **aturan pengecualian** (tidak berdasar knowledge, agen minta
  manusia, ambang keyakinan, kata kunci terlarang, tema sensitif, sentimen negatif, opsi hot lead).
  Draf yang kena aturan masuk antrian beserta alasannya. Penilaian jempol atas/bawah untuk balasan
  otomatis (koreksi jadi contoh), statistik "dinilai buruk". **Handover** lewat kata kunci, menu,
  atau laporan agen, dan kembali ke agen otomatis setelah N menit tanpa aktivitas CS. **Menu CS
  angka** (opsional) yang bisa diedit dari dashboard.
- Fase 7: **anti-spam & limit** (maks pesan per menit per nomor, maks balasan otomatis per nomor per
  hari, daftar blokir, whitelist), **deteksi hot lead** (kata kunci + skor minat beli dari AI, tab
  Leads di halaman Kontak, tandai/hapus manual, notifikasi dashboard + Telegram), dan **jam
  operasional** opsional (pesan "di luar jam kerja" sekali per periode tutup, agen diam sampai buka).
- Fase 8: **atribusi iklan Click-to-WhatsApp** (CTWA Click ID, ID iklan, headline, link iklan dari
  `externalAdReply`, diisi juga untuk kontak lama dari pesan tersimpan), **Tandai closing** dengan
  nilai transaksi (IDR), dan **Meta Conversions API**: LeadSubmitted otomatis saat pertama kali
  hot lead (atau manual), Purchase dari Tandai closing, antrian dengan coba ulang, **Log CAPI**
  (Kirim ulang, payload & respons Meta), **Kirim test event**, dan halaman **Analitik** (iklan vs
  organik: kontak, hot lead, pembeli, closing, omzet).
- Fase 9: image Docker pindah ke **Node 26** (LTS terbaru), panduan deploy Easypanel lengkap
  (volume, env, domain, update, backup, reset password, masalah umum). Healthcheck, shutdown rapi,
  dan data yang bertahan setelah restart sudah diuji di container.
- **Mode gelap**: pilih Terang / Gelap / Ikuti sistem dari menu admin (tombol **AD** di kanan
  atas). Default mengikuti pengaturan HP/komputer; pilihan disimpan per browser.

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

Satu container berisi backend + dashboard (hasil build Vite), satu domain. API di `/api`, Socket.IO
di origin yang sama, healthcheck di `/health`. Image berbasis `node:26-slim` (LTS terbaru), tanpa
Chromium dan tanpa build tools.

### 1. Buat service

1. Di project Easypanel: **+ Service → App**.
2. **Source → GitHub**: pilih repo ini dan branch yang akan dideploy.
3. **Build → Dockerfile**, path `Dockerfile`. Dashboard di-build di dalam image (tahap 1), jadi tidak
   perlu `npm run build` manual.

### 2. Volume (wajib)

**Mounts → Add Volume**, mount path **`/app/data`**. Isinya:

| Path | Isi |
| --- | --- |
| `data/bot.db` | database SQLite (chat, kontak, knowledge, contoh, pengaturan, log CAPI) |
| `data/auth/` | sesi WhatsApp (Baileys) |
| `data/uploads/` | file PDF/DOCX knowledge yang diupload |
| `data/raw-first-messages.log` | isi mentah pesan pertama kontak baru (cek metadata iklan) |

Tanpa volume, semua data dan sesi WA hilang setiap redeploy (harus scan QR lagi).

### 3. Environment

Salin dari `.env.example`:

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `PORT` | ya | `3000` (samakan dengan port domain) |
| `ADMIN_PASSWORD` | ya | password awal; hanya dipakai saat DB masih kosong |
| `SESSION_SECRET` | disarankan | string acak panjang, mis. `openssl rand -hex 32` |
| `PUBLIC_URL` | disarankan | `https://domain-anda`, untuk link di notifikasi Telegram |
| `TZ` | disarankan | `Asia/Jakarta` (sudah default di image) |
| `HISTORY_SYNC` | tidak | `true` untuk meminta riwayat chat penuh saat login pertama |
| `PING_PONG` | tidak | `false` di produksi |
| `LOG_LEVEL`, `BAILEYS_LOG_LEVEL` | tidak | default `info` / `warn` |

Kredensial AI, Telegram, dan Meta CAPI **tidak** ditaruh di env: semuanya diisi dari dashboard,
disimpan di DB, dan tampil tersamar.

### 4. Domain

**Domains → Add Domain**, arahkan ke port **3000**. HTTPS dibuat otomatis oleh Easypanel. Socket.IO
(WebSocket) berjalan di balik proxy Easypanel tanpa pengaturan tambahan; aplikasi memakai
`trust proxy` supaya cookie sesi `secure` di HTTPS.

### 5. Deploy & login

1. Klik **Deploy**. Cek `https://domain-anda/health`, hasilnya `{"ok":true,"wa":"...","uptime":...}`.
2. Buka domain, masuk dengan `ADMIN_PASSWORD`, lalu segera ganti password di **Pengaturan**.
3. **Pengaturan → Koneksi WhatsApp**: scan QR atau pakai pairing code (WhatsApp → Perangkat
   tertaut → Tautkan perangkat).
4. Lanjutkan pengaturan: Provider AI, Identitas bisnis + Knowledge, Telegram, lalu (opsional) Meta
   Conversions API. Mode agen mulai dari **Belajar**.

### Update, restart, dan backup

- **Update**: push ke branch yang dipakai lalu klik **Deploy** (atau aktifkan auto deploy). Migrasi
  database berjalan otomatis saat start. Sesi WA tetap tersimpan di volume.
- **Shutdown rapi**: container menerima SIGTERM, socket WA ditutup **tanpa logout**, lalu DB ditutup.
  Proses berjalan langsung dengan `node` (bukan `npm`) supaya sinyal sampai ke aplikasi.
- **Healthcheck**: image memanggil `/health` tiap 30 detik. `/health` tetap 200 walau WA terputus,
  supaya container tidak di-restart terus saat menunggu scan QR; status WA ada di field `wa`.
- **Backup**: salin folder volume `/app/data` (terutama `bot.db` dan `auth/`). Untuk backup saat
  aplikasi jalan, cukup `bot.db`, `bot.db-wal`, dan `bot.db-shm` disalin bersamaan, atau matikan
  service sebentar.
- **Pindah server**: pindahkan isi volume ke server baru sebelum service dijalankan. Jangan
  menjalankan dua instance dengan sesi WA yang sama sekaligus.

### Masalah umum

| Gejala | Penyebab / solusi |
| --- | --- |
| Harus scan QR setiap redeploy | volume `/app/data` belum dipasang |
| Login dashboard langsung keluar lagi | domain belum HTTPS, atau `SESSION_SECRET` berubah-ubah |
| Lupa password admin | lihat "Reset password admin" di bawah |
| WA "closed" setelah logout dari HP | sesi dihapus otomatis; scan QR baru di Pengaturan |
| Notifikasi Telegram berisi link `localhost` | isi `PUBLIC_URL` |

**Reset password admin.** Buka **Console** service di Easypanel, jalankan perintah di bawah, lalu
restart service. Password kembali ke nilai `ADMIN_PASSWORD` di env dan semua sesi login lama keluar.

```bash
node -e "const D=require('better-sqlite3');const d=new D('/app/data/bot.db');d.prepare(\"DELETE FROM settings WHERE key='admin_password_hash'\").run();d.prepare('DELETE FROM sessions').run()"
```

## Checklist uji Fase 9 (deploy)

- [ ] Service Easypanel memakai build **Dockerfile** dan volume di **`/app/data`**.
- [ ] `https://domain-anda/health` mengembalikan `ok: true`, dan `wa: "open"` setelah WA terhubung.
- [ ] Membuka `https://domain-anda/api/stats` tanpa login menghasilkan 401.
- [ ] Redeploy: setelah selesai, WA langsung terhubung lagi tanpa scan QR, dan chat/pengaturan
      lama masih ada.
- [ ] Notifikasi Telegram berisi link ke domain sendiri (`PUBLIC_URL`).
- [ ] Dashboard realtime: kirim pesan dari HP lain, pesan muncul di Inbox tanpa refresh.

## Checklist uji Fase 8

Butuh: Dataset ID (Events Manager), access token dengan izin `whatsapp_business_management` dan
`whatsapp_business_manage_events`, WhatsApp Business Account ID, dan Page ID.

- [ ] **Pengaturan → Meta Conversions API**: isi Dataset ID, access token, WABA ID, Page ID,
      aktifkan, lalu Simpan. Status berubah menjadi "Aktif" dan token hanya tampil tersamar.
- [ ] Isi `test_event_code` dari Events Manager → Test events, klik **Kirim test event**. Event
      LeadSubmitted percobaan muncul di Test events Meta. Setelah selesai, **kosongkan lagi**
      test_event_code (selama terisi, semua event dikirim sebagai test).
- [ ] Klik iklan Click-to-WhatsApp dari HP lain lalu kirim pesan. Chat berlabel **Iklan**, panel
      kontak menampilkan headline, CTWA Click ID, ID iklan, dan link iklan. Cek juga isi mentah di
      `data/raw-first-messages.log`.
- [ ] Dari chat iklan itu kirim "harganya berapa?". Kontak jadi hot lead dan **Event Meta →
      LeadSubmitted** berubah menjadi "Terkirim" (sekali saja per kontak).
- [ ] Klik **Tandai closing**, isi nilai (mis. 250.000) dan catatan. Purchase "Terkirim", riwayat
      closing tampil di panel kontak, chat masuk label **Closing**.
- [ ] Tandai closing di chat organik: closing tercatat, Purchase tidak dikirim (default hanya chat
      iklan) kecuali "Kirim juga untuk chat organik" diaktifkan.
- [ ] **Analitik**: angka iklan vs organik (kontak, hot lead, pembeli, closing, omzet) sesuai. **Log
      CAPI** menampilkan semua event; klik panah untuk melihat payload dan respons Meta. Event gagal
      bisa **Kirim ulang**.
- [ ] Kontak iklan yang sudah ada sebelum Fase 8 ikut terdeteksi sebagai "Iklan" (diisi sekali
      dari pesan tersimpan saat aplikasi pertama kali jalan).

## Checklist uji Fase 7

- [ ] **Pengaturan**: kartu **Deteksi hot lead**, **Jam operasional**, dan **Limit & anti-spam**
      tampil dengan default (kata kunci lead, skor AI 70, 15 pesan/menit, 20 balasan otomatis/hari).
- [ ] Kirim lebih dari 15 pesan dalam semenit dari satu nomor. Semua pesan tampil di inbox, yang
      berlebih berlabel "Diabaikan (spam)", dan agen tidak membalas/membuat draf untuknya.
- [ ] Masukkan satu nomor ke **Daftar blokir**, Simpan, lalu kirim pesan dari nomor itu: pesannya
      tidak muncul di dashboard sama sekali. Nomor di **Whitelist** bebas dari kedua limit.
- [ ] Kirim "cara bayarnya gimana?" dari nomor baru. Chat berlabel **Hot lead**, panel kontak
      menampilkan alasannya, lonceng dan Telegram memberi tahu (sekali per kontak).
- [ ] Setelah agen membuat draf, panel kontak menampilkan **Skor lead** dari AI. Skor ≥ 70 juga
      menandai hot lead. Tombol "Hapus tanda hot lead" / "Tandai hot lead" bisa dipakai kapan saja.
- [ ] **Kontak → Leads** dan kotak **Hot lead** di Ringkasan menampilkan jumlah yang sama.
- [ ] Mode Otomatis dengan limit harian diperkecil (mis. 1): balasan otomatis kedua untuk nomor yang
      sama tidak dikirim, tetapi masuk antrian dengan alasan "Limit balasan otomatis harian".
- [ ] Aktifkan **Jam operasional** dan matikan hari ini. Kirim pesan: pelanggan menerima pesan "di
      luar jam kerja" sekali saja, pesan berikutnya tidak dibalas, chat tetap di "Perlu dibalas".
      Setelah selesai, matikan lagi jam operasional jika tidak dipakai.

## Checklist uji Fase 6

- [ ] **Pengaturan → Aturan pengecualian / Handover / Menu CS angka**: ketiga kartu tampil dengan
      nilai default (kata kunci terlarang, tema sensitif, ambang 0,75, kata kunci handover, 30 menit).
- [ ] **Pengaturan → Mode agen**: pilih **Otomatis**. Jika syarat naik level belum tercapai, muncul
      dialog peringatan yang harus dikonfirmasi.
- [ ] Dari nomor lain, tanyakan hal yang ada di knowledge (mis. ongkir). Agen membalas sendiri
      setelah jeda 1–3 detik + "mengetik". Bubble berlabel "Agen · otomatis" dengan tombol jempol.
- [ ] Klik jempol atas, lalu jempol bawah dan isi koreksi. Koreksi muncul di **Knowledge → Contoh**.
- [ ] Kirim pesan berisi "refund" atau pertanyaan di luar knowledge. **Tidak ada balasan ke
      pelanggan**; kartu draf muncul dengan "Alasan masuk antrian: …" dan Telegram menerima draf
      beserta alasannya.
- [ ] Kirim "bisa ke admin?". Chat pindah ke **Ditangani manusia**, bot tidak membalas apa pun, panel
      kontak menampilkan alasannya, dashboard dan Telegram diberi tahu.
- [ ] Biarkan chat itu tanpa balasan CS selama 30 menit (atau kecilkan angkanya di Pengaturan):
      chat kembali ke agen sendiri. Tombol "Kembalikan ke agen" juga bisa dipakai kapan saja.
- [ ] Aktifkan **Menu CS angka**, isi jawaban pilihan 1, Simpan. Kirim "menu" → daftar bernomor,
      "1" → jawaban tetap, "2" → handover. Angka tanpa menu sebelumnya diproses agen seperti biasa.
- [ ] **Agen**: blok "Kualitas balasan otomatis" dan kotak "Balasan otomatis dinilai buruk" terisi.
      Jika terlalu banyak dinilai buruk (default > 10%), muncul saran turun ke Persetujuan.

## Checklist uji Fase 5

- [ ] Pastikan env `PUBLIC_URL` berisi domain dashboard (mis. `https://bot.domainanda.com`) supaya
      notifikasi Telegram punya link ke chat.
- [ ] **Pengaturan → Notifikasi Telegram**: tempel bot token dari @BotFather. Kirim `/start` ke bot
      dari akun Telegram Anda, klik **Deteksi chat ID**, lalu klik chat yang muncul. Klik **Kirim tes**
      (pesan tes masuk ke Telegram), lalu **Simpan**. Status berubah "Terhubung" dan token tampil tersamar.
- [ ] **Pengaturan → Mode agen & belajar**: pilih **Persetujuan**. (Tanpa provider AI, pilihan ini
      ditolak dengan pesan yang jelas.)
- [ ] Dari nomor lain, kirim pertanyaan ke WA bisnis. Dalam beberapa detik: chat berlabel "Draf
      menunggu", kartu draf oranye tampil di percakapan, lonceng dashboard bertambah, dan Telegram
      menerima draf + link chat. **Belum ada apa pun yang terkirim ke pelanggan.**
- [ ] Klik **Kirim**: balasan sampai di WA pelanggan, bubble berlabel "Agen · disetujui Admin".
- [ ] Pertanyaan berikutnya: **Edit lalu kirim**, ubah teksnya, kirim. Bubble berlabel "Agen · diedit
      Admin", dan teks editan muncul di **Knowledge → Contoh**.
- [ ] Pertanyaan berikutnya: **Tolak** (isi alasan). Tidak ada yang terkirim; draf tercatat "Ditolak".
- [ ] Kirim dua pesan berturut-turut dari pelanggan sebelum memproses draf: draf pertama jadi
      "Kedaluwarsa", draf baru dibuat.
- [ ] Saat draf menunggu, balas langsung dari HP bisnis: kartu draf hilang, draf tercatat "Didahului",
      dan balasan HP jadi contoh.
- [ ] Biarkan satu draf menunggu lebih dari 10 menit: Telegram menerima **pengingat** (maksimal 3 kali,
      tiap 10 menit). Draf tetap menunggu tanpa batas waktu.
- [ ] **Agen → Draf terakhir → tab Persetujuan**: semua draf dengan statusnya. Kotak "Tingkat
      disetujui tanpa edit" mulai terisi.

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
- Anti-spam (keputusan Fase 7): pesan yang melebihi limit per menit tetap disimpan dan tampil di
  dashboard (kolom `messages.ignored = 'spam'`), tetapi tidak memicu agen, hot lead, menu, maupun
  notifikasi, dan tidak ikut membentuk contoh belajar. Hitungan memakai waktu terima server, hanya
  untuk pesan realtime. Daftar blokir membuang pesan sebelum disimpan. Nomor ditulis bebas (08…,
  +62…, spasi/strip) dan disimpan sebagai 62…. Whitelist bebas dari limit per menit dan limit
  harian; nomor lain tetap dilayani.
- Limit balasan otomatis harian dihitung per kontak sejak tengah malam (TZ server, `Asia/Jakarta`
  di produksi). Draf yang melewati limit masuk antrian persetujuan, tidak hilang.
- Hot lead: kata kunci dicek di setiap pesan pelanggan (juga untuk kontak berstatus human, karena
  hanya notifikasi). Skor AI `lead_score` (0–100) diminta di setiap draf, termasuk draf bayangan
  mode Belajar, dan disimpan di kontak; jika model tidak mengisinya, skor dibiarkan kosong. Skor
  dihitung sebelum aturan pengecualian dicek, jadi opsi "hot lead selalu butuh persetujuan" ikut
  berlaku pada pesan yang sama. Kontak ditandai sekali; notifikasi hanya saat pertama kali.
- Jam operasional (keputusan Fase 7): di luar jam, pesan "di luar jam kerja" dikirim sekali per
  periode tutup (dikirim lagi hanya jika bisnis sempat buka sejak pesan terakhir). Pesan itu
  ditandai `ignored = 'hours'`, tidak dihitung sebagai balasan: chat tetap di "Perlu dibalas", dan
  saat jam buka pesan pelanggan sebelum dan sesudahnya dijawab sebagai satu blok. Jam tutup lebih
  kecil dari jam buka berarti lewat tengah malam (mis. 20:00–02:00). Menu tetap jalan di luar jam.
- Pesan keluar dicatat di database **sebelum** jeda "sedang mengetik". Pesan pelanggan yang masuk
  selama jeda itu tetap dianggap belum dibalas, jadi agen membuat draf baru untuknya (perbaikan
  Fase 7; sebelumnya pertanyaan kedua bisa terlewat).
- Atribusi iklan (Fase 8): field dibaca dari `contextInfo.externalAdReply` (proto Baileys 7.2.0:
  `ctwaClid`, `sourceId`, `sourceUrl`, `sourceType`, `title`, `body`). Pratinjau tautan biasa juga
  memakai `externalAdReply`, jadi chat dianggap dari iklan hanya jika ada `ctwaClid` atau
  `sourceType = "ad"`. Jika kontak lama mengklik iklan lagi, `ctwa_clid` diperbarui ke klik
  terbaru (yang relevan untuk event berikutnya); sumber tetap "iklan" sekali terdeteksi. Saat
  pertama kali jalan, kontak organik diperiksa ulang dari kolom `messages.raw` (sekali saja).
- CAPI mengikuti dokumentasi resmi "Conversions API for Business Messaging" (Graph API `v27.0`):
  semua event memakai `action_source: "business_messaging"` dan `messaging_channel: "whatsapp"`.
  Dengan Click ID: `user_data { whatsapp_business_account_id, ctwa_clid }`. Tanpa Click ID:
  `user_data { page_id, whatsapp_business_account_id, ph: [sha256(nomor 62…)] }` (atribusi hanya 7
  hari, sebagian negara). Meta tidak mendeduplikasi event ini, jadi LeadSubmitted dijaga sekali
  per kontak di aplikasi. Purchase hanya dari tombol Tandai closing (agen tidak pernah mengirimnya).
- Pengiriman CAPI lewat antrian `capi_events`: 429, 5xx, error jaringan/timeout, dan error Meta
  yang ditandai sementara dicoba ulang setelah 1 mnt, 5 mnt, 30 mnt, 2 jam; error 4xx lain
  langsung "gagal" dan bisa dikirim ulang dari Log CAPI. Access token hanya dikirim di URL request
  ke Meta, tidak disimpan di log/payload. `test_event_code` ikut di semua event selama terisi.
  Untuk uji lokal, `META_GRAPH_BASE` bisa diarahkan ke server tiruan.
- Mode gelap: semua warna dashboard berasal dari variabel CSS di `web/src/index.css` (`:root` untuk
  terang, `.dark` untuk gelap). Saat menambah komponen, pakai kelas token (`bg-card`,
  `text-muted-foreground`, `text-ink-3`, `bg-good-bg`, dst.), bukan warna hex langsung. Kelas
  `.dark` dipasang oleh skrip kecil di `web/index.html` sebelum halaman digambar, supaya tidak
  ada kilatan tema terang. Gambar QR tetap berlatar putih agar mudah dipindai.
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
- Mode Persetujuan dan Otomatis bisa dipilih admin kapan saja (butuh minimal satu provider AI).
  Memilih Otomatis sebelum syarat naik level tercapai memunculkan peringatan (keputusan Fase 6).
  Saran naik level tampil di halaman Agen dan dikirim ke Telegram sekali per kejadian, tetapi tidak
  pernah mengubah mode secara otomatis.
- Mode Otomatis: setiap draf dicek aturan pengecualian (`src/core/agent/guardrails.js`) sebelum
  dikirim. Draf yang kena aturan, atau saat WA tidak tersambung, atau gagal kirim, masuk antrian
  persetujuan dengan alasannya, tidak pernah hilang dan tidak pernah dikirim diam-diam.
  Kata kunci dicocokkan per kata utuh. Tema sensitif dicocokkan satu arah: topik "komplain
  pengiriman" kena tema "komplain", tetapi topik umum "harga" tidak kena "negosiasi harga".
- Handover (keputusan Fase 6): bot **tidak** mengirim pesan konfirmasi ke pelanggan. Kata kunci
  default: admin, cs, operator, manusia, orang asli, hubungi cs, bicara dengan cs, customer service.
  Jika agen melapor pelanggan minta manusia (Persetujuan/Otomatis), chat juga dialihkan. Draf yang
  belum diputuskan ditutup saat handover. "Ambil alih" oleh admin tidak dikirim ke Telegram.
- Kembali ke agen otomatis dihitung dari waktu handover atau balasan CS terakhir (dari HP maupun
  dashboard), dicek tiap menit. Isi 0 menit untuk mematikannya.
- Menu CS angka: angka hanya dianggap pilihan jika menu ditampilkan ke kontak itu dalam N menit
  terakhir (default 30), supaya balasan seperti "2" (jumlah pesanan) tidak dibajak menu. Menu bukan
  AI, jadi tetap jalan di mode Belajar.
- Draf persetujuan **tidak punya batas waktu**: tidak dikirim otomatis dan tidak ada pesan penahan.
  Pesan baru dari pelanggan membuat draf lama "Kedaluwarsa"; balasan dari HP membuatnya "Didahului".
- Saat admin klik Kirim, draf dikunci (status "mengirim") supaya tidak terkirim dua kali. Jika WA
  gagal mengirim, draf kembali "menunggu" dengan pesan error dan bisa dicoba lagi.
- Jika semua provider AI gagal saat membuat draf persetujuan, tidak ada yang dikirim ke pelanggan:
  kontak dialihkan ke CS manusia, lalu notifikasi dashboard + Telegram dikirim.
- Notifikasi Telegram memakai Bot API `sendMessage` (HTML, teks di-escape). Gagal kirim hanya dicatat
  di log. Pengingat draf dicek tiap menit dan hanya dikirim ke Telegram. WA terputus baru
  dinotifikasikan setelah 60 detik tidak tersambung (reconnect singkat tidak memicu notifikasi);
  logout langsung dinotifikasikan.
- "Deteksi chat ID" memakai `getUpdates`. Ini tidak jalan jika bot sedang memakai webhook di aplikasi
  lain; hapus webhook-nya dulu atau isi chat ID manual.
- "Kecualikan dari bahan belajar" menyembunyikan contoh lama kontak itu dari pencarian dan daftar,
  tanpa menghapusnya.
