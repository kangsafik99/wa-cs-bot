# WhatsApp AI Customer Service Agent

Agen AI customer service WhatsApp untuk bisnis sendiri. Agen belajar dari knowledge base dan dari cara CS manusia membalas chat, lalu naik level bertahap: **Belajar → Persetujuan → Otomatis**. Ada juga dashboard admin realtime, handover ke CS manusia, notifikasi Telegram, dan atribusi iklan Meta + Conversions API.
Bahasa UI dan balasan default: **Bahasa Indonesia**.

## Keputusan yang sudah final

- **Stack backend:** Node.js 20+ (LTS), Express, Socket.IO, **Baileys**.
- **Stack dashboard (frontend):** **React + Vite + TypeScript + Tailwind CSS + shadcn/ui**, ikon `lucide-react`, realtime lewat `socket.io-client`, data lewat TanStack Query.
  - Kode frontend di folder `web/`. Express menyajikan hasil build (`web/dist`) secara statis: satu container, satu domain, API di `/api`, socket di origin yang sama. Saat development, dev server Vite mem-proxy `/api` dan `/socket.io` ke backend.
  - Sebelum setup, baca dokumentasi resmi terbaru shadcn/ui (instalasi Vite) dan Tailwind. Jangan mengandalkan ingatan.
  - **Acuan desain:** kanvas https://claude.ai/artifact/PCoWuSFuvCJNKSg78x4Guj (layar Inbox, Kesiapan Agen, Knowledge, Pengaturan).
  - **Aturan visual:** latar terang lembut, kartu putih bersudut membulat dengan border tipis atau bayangan halus, satu warna aksen (indigo ~#5046E5), tanpa gradasi mencolok, tanpa emoji sebagai ikon, font Inter. Status penting selalu terlihat di header: koneksi WA, mode agen, dan kesehatan provider AI. Waktu tunggu pelanggan ditampilkan dan berubah warna jika lama. Dark mode tersedia (Terang / Gelap / Ikuti sistem, dari menu admin).
  - **Navigasi:** rail ikon kiri (Ringkasan, Inbox + badge, Kontak, Agen, Knowledge, Analitik, Pengaturan di bawah) → panel antrian (Perlu dibalas, Draf menunggu, Ditangani manusia, Ditangani agen, Selesai; label Dari Iklan, Hot lead, Closing) → daftar chat (urut "Terlama", cari, avatar inisial, waktu tunggu, badge) → percakapan (Ambil alih, Tandai closing, kartu draf Kirim / Edit lalu kirim / Tolak, balas manual) → panel info kontak (skor lead, sumber iklan + CTWA Click ID, event Meta, status, "Kecualikan dari bahan belajar").
  - **Responsif:** di HP, panel ditumpuk atau berpindah halaman, tidak terpotong.
- **Koneksi WhatsApp: Baileys v7** (paket npm `baileys`, versi `7.2.0` dikunci tanpa `^`; dinaikkan dari 7.0.x atas persetujuan pemilik pada 10 Des 2026 karena ada perbaikan catch-up offline, QR refresh, dan pemetaan kode error). Tanpa browser/Chromium, langsung lewat WebSocket.
  - **JANGAN** memakai `@adiwajshing/baileys` (sudah deprecated) atau versi di bawah 6.7.22 (ada celah keamanan CVE-2026-48063).
  - v7 membawa banyak breaking change dan rilisnya sangat baru (Desember 2026). **Sebelum menulis kode WA, baca dokumentasi resmi di https://baileys.wiki dan panduan migrasi di https://whiskey.so/migrate-latest.** Jangan mengandalkan contoh kode lama atau ingatan tentang API v6.
  - v7 berbasis ESM, jadi seluruh proyek memakai `"type": "module"` (import/export).
  - **Catatan dari docs/source 7.2.0 (sudah diterapkan di Fase 1):**
    - Jangan mematikan semua jenis history sync lewat `shouldSyncHistoryMessage`, karena Baileys butuh sync awal untuk pemetaan LID↔PN. Toggle history sync cukup mengatur `syncFullHistory` dan apakah data `messaging-history.set` diproses.
    - Pesan yang dikirim bot sendiri muncul lagi di `messages.upsert` (type `append`). ID dibuat sebelum mengirim (`generateMessageIDV2` + opsi `messageId`) lalu dicatat, supaya bisa dibedakan dari `fromMe` yang diketik di HP.
    - Reconnect mengikuti tabel kode status di docs: 401 → hapus auth lalu QR baru; 440/403/411 → jangan reconnect otomatis; 515 → langsung reconnect; lainnya → backoff.
    - `requestPairingCode` bisa melempar error (misalnya `rate-overlimit`), jadi wajib di-catch.
    - Field iklan yang ada di proto `ContextInfo.ExternalAdReplyInfo`: `ctwaClid`, `sourceId`, `sourceUrl`, `sourceType`, `title`, dll. Tetap verifikasi dengan `data/raw-first-messages.log` dari chat iklan asli.
    - `useMultiFileAuthState` menurut docs "bukan untuk produksi". Tetap dipakai sesuai keputusan (single session), dengan `makeCacheableSignalKeyStore`.
  - Login lewat QR **dan** pairing code (masukkan nomor, lalu dapat kode 8 digit). Keduanya ditampilkan di dashboard.
  - Simpan auth state di `data/auth/` (pakai `useMultiFileAuthState`). Tangani reconnect otomatis saat koneksi putus, kecuali alasannya logout.
  - Tangani identitas LID dan nomor telepon (PN) dengan benar. Simpan kontak dengan JID yang konsisten (cek cara yang dianjurkan di docs v7).
  - **Pesan keluar dari HP (`fromMe`) juga diproses.** Balasan yang CS kirim langsung dari aplikasi WhatsApp adalah bahan belajar agen. Bedakan pesan yang dikirim oleh bot sendiri (simpan ID-nya saat mengirim) dari pesan yang diketik manusia di HP.
- **Database:** SQLite (`better-sqlite3`), satu file di `data/bot.db`.
- **Provider AI (chat)** bisa dipilih dari dashboard:
  - `openai`: SDK resmi OpenAI
  - `claude`: SDK resmi Anthropic (`@anthropic-ai/sdk`)
  - `custom`: endpoint kompatibel OpenAI (base URL + API key + nama model), misalnya OpenRouter, Groq, Gemini, DeepSeek, atau Ollama
  - Interface: `generate({ system, messages, json? }) → string | object`. Mode JSON wajib divalidasi. Jika tidak valid, coba ulang sekali, lalu anggap gagal.
  - **Rantai fallback provider.** Di dashboard, admin menyusun urutan provider/model (misalnya Claude → OpenAI → custom). Setiap entri punya kredensial, model, dan timeout sendiri (default 30 detik).
    - Pindah ke provider berikutnya jika: error jaringan/5xx, timeout, rate limit (429), kredensial/kuota bermasalah, atau JSON tetap tidak valid setelah dicoba ulang.
    - **Circuit breaker:** provider yang gagal dilewati sementara selama N menit (default 5), lalu dicoba lagi.
    - Catat provider/model yang akhirnya menjawab di setiap draf (tampil di dashboard dan log).
    - Kirim notifikasi Telegram saat provider utama mulai gagal dan saat pulih (jangan spam: maksimal sekali per kejadian).
    - Rantai yang sama dipakai untuk semua pemanggilan AI: draf, skor bayangan, panduan gaya, dan klasifikasi. Untuk embedding, fallback-nya adalah pencarian FTS5.
  - **Jika semua provider gagal: jangan kirim apa pun ke pelanggan.** Ubah status kontak menjadi `human` (handover), kirim notifikasi Telegram dan dashboard ("AI gagal, perlu ditangani manusia" + pesan pelanggan + link chat), lalu log error.
- **Embedding (untuk pencarian knowledge & contoh chat)** dikonfigurasi terpisah dari provider chat, karena Anthropic tidak menyediakan API embedding:
  - Opsi `openai` atau `custom` (endpoint `/embeddings` kompatibel OpenAI).
  - Jika embedding tidak dikonfigurasi, otomatis pakai **SQLite FTS5 (BM25)**. Jika keduanya tersedia, pakai pencarian hybrid (gabungan skor).
  - Vektor disimpan sebagai BLOB di SQLite, dengan pencarian cosine brute-force (cukup untuk skala satu bisnis). Tidak perlu database vektor terpisah.
  - Simpan nama model embedding per vektor. Jika model diganti, sediakan tombol "Bangun ulang index".
- **Deploy:** Easypanel, membangun dari repo GitHub memakai `Dockerfile`.
- **Penggunaan:** untuk bisnis sendiri, satu nomor WhatsApp (single session).

## Fitur

### 1. Knowledge base
- Sumber yang bisa ditambahkan dari dashboard:
  - teks bebas dan FAQ (pasangan tanya-jawab)
  - upload **PDF** (`unpdf` atau `pdf-parse`) dan **Word .docx** (`mammoth`)
  - **URL website**: ambil halaman lalu ekstrak isi utamanya (misalnya `@mozilla/readability` + `jsdom`, atau `cheerio`). Ada tombol "Ambil ulang".
- Setiap sumber dipecah menjadi potongan sekitar 500–800 token dengan sedikit overlap, lalu di-index (embedding dan/atau FTS5).
- Halaman Knowledge di dashboard: daftar sumber, status index, preview potongan, edit, hapus, aktif/nonaktif.
- Kolom **"Identitas bisnis"** (nama, jam buka, alamat, nada bicara umum) selalu disertakan di prompt.
- Fitur **"Uji tanya"**: admin mengetik pertanyaan, lalu dashboard menampilkan potongan knowledge yang ditemukan dan draf jawaban agen.

### 2. Belajar gaya chat
- **Bahan belajar** (pasangan "pesan pelanggan → balasan CS manusia"):
  - chat baru yang dibalas manusia, baik dari dashboard maupun langsung dari HP (`fromMe`)
  - **import file "Ekspor chat" WhatsApp** (.txt atau .zip) dari dashboard. Parser harus tahan variasi format tanggal/locale (termasuk Indonesia) dan baris sistem seperti "<Media tidak disertakan>". Admin memilih nama pengirim mana yang merupakan pihak bisnis.
  - **sinkronisasi riwayat dari Baileys** saat pertama kali login (opsional, toggle). Cek di docs v7 cara yang benar (opsi history sync dan event riwayat).
- Pembentukan pasangan: gabungkan beberapa pesan pelanggan berturut-turut sebagai satu "pertanyaan", lalu ambil balasan manusia berikutnya (bisa lebih dari satu bubble) sebagai "jawaban". Abaikan pasangan dengan jeda balasan lebih dari N jam (default 12).
- Pasangan disimpan sebagai **contoh** (tabel `examples`) dan di-index untuk dicari berdasarkan kemiripan.
- Halaman Contoh di dashboard: daftar, cari, hapus contoh buruk, tandai ⭐ sebagai contoh unggulan (diprioritaskan), dan kecualikan kontak tertentu dari bahan belajar.
- **Panduan gaya:** AI merangkum gaya CS (sapaan, panggilan ke pelanggan, panjang balasan, emoji, istilah khas, penutup) dari sampel contoh menjadi dokumen panduan gaya. Ada tombol "Perbarui dari contoh terbaru" dan bisa diedit manual. Simpan riwayat versinya.

### 3. Agen AI & tiga mode
- **Mode global** diatur di dashboard: `belajar`, `persetujuan`, atau `otomatis`.
- **Pembuatan draf.** Input ke model: identitas bisnis, panduan gaya, potongan knowledge yang relevan, 3–5 contoh paling mirip, 15 pesan terakhir percakapan, dan pesan baru. Output **JSON**:
  ```json
  { "reply": "...", "confidence": 0.0, "grounded": true, "sources": ["chunk_id"],
    "topics": ["..."], "sentiment": "positif|netral|negatif", "needs_human": false, "reason": "" }
  ```
  Instruksi wajib untuk agen: fakta (harga, stok, kebijakan, jadwal) **hanya boleh** berasal dari knowledge. Jika tidak ada, set `grounded: false` dan jangan mengarang.
- **Mode Belajar:**
  - Semua chat dijawab manusia. Bot tidak mengirim apa pun yang berasal dari AI.
  - Untuk setiap pesan pelanggan, agen diam-diam membuat **draf bayangan** (tidak dikirim).
  - Saat manusia membalas, draf bayangan dibandingkan dengan balasan asli. AI menilai skor 1–5 untuk *kesamaan isi/fakta* dan *kemiripan gaya*, ditambah cosine embedding jika tersedia. Simpan hasilnya.
  - Untuk menghemat biaya, ada toggle draf bayangan dan opsi sampling (misalnya hanya 30% pesan).
- **Mode Persetujuan:**
  - Draf muncul di dashboard (antrian "Menunggu persetujuan") dengan tombol **Kirim**, **Edit lalu Kirim**, dan **Tolak** (opsional isi alasan).
  - Draf yang dikirim tanpa diedit dicatat "disetujui". Draf yang diedit dicatat "diedit" dan versi editannya menjadi contoh baru. Draf yang ditolak dicatat "ditolak".
  - **Tidak ada batas waktu.** Draf menunggu manusia tanpa batas, tidak dikirim otomatis, dan tidak ada pesan penahan.
  - Jika pelanggan mengirim pesan baru sebelum draf diproses, draf lama ditandai `kedaluwarsa` dan draf baru dibuat.
  - Jika manusia membalas langsung dari HP saat draf menunggu, draf ditandai `didahului` dan balasan manusia dijadikan contoh.
- **Mode Otomatis:**
  - Agen mengirim balasan sendiri, kecuali kena **aturan pengecualian**. Chat yang kena aturan tidak dikirim, tapi dimasukkan ke antrian persetujuan disertai alasannya.
  - Aturan pengecualian (semua bisa diatur):
    - `grounded: false` atau `needs_human: true`
    - `confidence` di bawah ambang (default 0.75)
    - pesan pelanggan mengandung **kata kunci terlarang** (daftar, default: refund, komplain, kecewa, penipuan, lapor, polisi, nego)
    - `topics` mengandung **tema sensitif** (daftar, default: komplain, pengembalian dana, negosiasi harga, masalah hukum, kerusakan produk)
    - `sentiment` negatif
    - opsional: hot lead selalu butuh persetujuan (default nonaktif)
  - Setiap balasan otomatis bisa dinilai admin dengan 👍/👎 di dashboard. 👎 bisa disertai jawaban koreksi, dan koreksi itu menjadi contoh.
- **Statistik kesiapan & naik level:**
  - Dashboard menampilkan: jumlah contoh, rata-rata skor draf bayangan (Belajar), tingkat disetujui tanpa edit pada N draf terakhir (Persetujuan), dan tingkat 👎 (Otomatis).
  - Ambang bisa diatur. Default: Belajar → Persetujuan saat ≥ 100 contoh **dan** rata-rata skor bayangan ≥ 4.0 pada 30 draf terakhir. Persetujuan → Otomatis saat ≥ 90% disetujui tanpa edit pada 50 draf terakhir.
  - Saat ambang tercapai, sistem menampilkan **saran** naik level dan mengirim notifikasi. **Admin yang mengklik** untuk menaikkan level, tidak pernah otomatis. Turun level bisa kapan saja.
  - Simpan log perubahan mode (siapa dan kapan).

### 4. Handover ke CS manusia
- Status per kontak: `agent` atau `human`. Status `human` berarti agen tidak membuat draf atau membalas apa pun untuk kontak itu, di mode mana pun.
- Masuk `human` jika: pengguna mengetik kata kunci handover, memilih menu "Hubungi CS" (jika menu aktif), agen mengembalikan `needs_human` dengan alasan "pelanggan minta manusia", **semua provider AI gagal**, atau admin mengklik "Ambil alih".
- Kembali ke `agent` jika admin mengklik "Kembalikan ke agen" atau tidak ada aktivitas CS selama N menit (default 30).
- Saat masuk `human`, kirim notifikasi realtime ke dashboard dan Telegram.

### 5. Menu CS angka (opsional, default **nonaktif**)
- Jika aktif: kata kunci (default `menu`) menampilkan daftar bernomor, dan balasan angka mengirim jawaban tetap atau menjalankan aksi (misalnya "Hubungi CS" → handover).
- Menu bersifat deterministik (bukan AI), jadi berjalan di semua mode dan diproses sebelum agen.
- Isi menu bisa diedit di dashboard.

### 6. Notifikasi Telegram
- Config di dashboard: bot token (tersamar), satu atau lebih chat ID, toggle per jenis notifikasi, dan tombol **"Kirim tes"**.
- Tombol **"Deteksi chat ID"**: admin mengirim `/start` ke bot, lalu aplikasi membaca `getUpdates` dan menampilkan chat ID yang ditemukan.
- Jenis notifikasi:
  - draf baru menunggu persetujuan (nama/nomor pelanggan, pesan, draf, alasan jika kena pengecualian, link ke chat di dashboard)
  - pengingat jika draf masih menunggu setelah X menit (default 10, bisa diulang tiap X menit, maksimal N kali)
  - permintaan handover
  - hot lead baru
  - saran naik level
  - koneksi WhatsApp terputus atau logout
  - provider AI utama gagal/pulih, dan **semua provider AI gagal** (chat langsung di-handover ke manusia)
- Kirim lewat Bot API (`sendMessage`, parse mode HTML, escape teks). Gagal kirim tidak boleh mengganggu alur bot. Link dashboard memakai env `PUBLIC_URL`.

### 7. Deteksi hot lead
- Berbasis kata kunci (default: harga, order, pesan, transfer, cara bayar, rekening, beli), ditambah skor dari AI (0–100) yang bisa diambil dari analisis draf.
- Lead ditandai, tampil di tab Leads, dan memicu notifikasi dashboard dan Telegram.

### 8. Anti-spam & limit
- Maksimal X pesan per menit per nomor (pesan berlebih diabaikan).
- Maksimal Y balasan otomatis agen per nomor per hari. Setelah lewat, chat dialihkan ke antrian persetujuan.
- Abaikan grup, status/broadcast, dan newsletter.
- Sebelum mengirim balasan (dari agen atau hasil persetujuan): jeda acak 1–3 detik plus status "sedang mengetik".
- Daftar blokir/whitelist nomor.

### 9. Atribusi iklan Meta + Conversions API (CAPI)
- **Deteksi chat dari iklan Click-to-WhatsApp.** Di pesan masuk pertama, baca metadata iklan di `contextInfo` (misalnya `externalAdReply` dan field sejenis: ctwa click id, source id/ad id, source url, headline). Nama field persisnya **harus diverifikasi** di docs/source Baileys v7 dan dari log pesan asli, jangan ditebak.
- Simpan di tabel kontak: `source` (`ad` / `organic`), `ctwa_clid` (bisa kosong), `ad_id`, `ad_source_url`, `ad_headline`, `first_seen_at`.
- Dashboard: badge "Dari Iklan" di daftar chat dan detail kontak, plus filter chat dari iklan.
- **Event yang dikirim** (masing-masing maksimal sekali per kontak, kecuali Purchase yang boleh berulang untuk transaksi berbeda):
  - `LeadSubmitted`: otomatis saat kontak pertama kali terdeteksi hot lead (ada toggle on/off dan opsi "manual saja").
  - `Purchase`: saat admin mengklik **"Tandai Closing"** di dashboard dan mengisi nilai transaksi (IDR). Agen boleh memberi saran "kemungkinan closing", tapi **tidak boleh** mengirim Purchase secara otomatis.
- **Format pengiriman** (disesuaikan dengan dokumentasi resmi "Conversions API for Business Messaging", diperbarui 16 Nov 2026; disetujui pemilik pada Fase 8):
  - Semua event: `action_source: "business_messaging"`, `messaging_channel: "whatsapp"`.
  - Jika `ctwa_clid` ada: `user_data: { whatsapp_business_account_id, ctwa_clid }` (ctwa_clid tidak di-hash).
  - Jika `ctwa_clid` tidak ada (fallback): `user_data: { page_id, whatsapp_business_account_id, ph }`, dengan `ph` = nomor HP format E.164 tanpa `+`, di-hash SHA-256 (sesuai aturan normalisasi Meta). Menurut docs, atribusi jalur ini hanya 7 hari dan hanya di sebagian negara.
  - Meta **tidak** mendeduplikasi event business messaging, jadi aplikasi sendiri yang menjaga "maksimal sekali" (LeadSubmitted sekali per kontak).
  - `custom_data: { currency: "IDR", value }` untuk Purchase.
  - `event_id` unik per event untuk deduplikasi, dan `event_time` dalam detik.
  - Endpoint `POST https://graph.facebook.com/{versi}/{DATASET_ID}/events`. **Cek versi Graph API terbaru dan aturan field di dokumentasi resmi Conversions API for Business Messaging sebelum implementasi.**
- **Config di dashboard:** Dataset ID, CAPI access token (tersamar), WhatsApp Business Account ID, Facebook Page ID, versi Graph API (default `v27.0`), `test_event_code` (opsional), toggle aktif/nonaktif, toggle "kirim juga untuk chat organik" (default: hanya chat dari iklan), dan toggle LeadSubmitted otomatis/manual.
- **Log & retry:** tabel `capi_events` (kontak, event, payload, status, response Meta, waktu). Jika gagal, coba ulang dengan backoff. Halaman log CAPI punya tombol "Kirim ulang" dan "Kirim test event".
- Error dari Meta tidak boleh membuat bot crash.

### 10. Dashboard admin realtime (Socket.IO)
- **Login dengan password.** Hash bcrypt, express-session, password awal dari `.env` (`ADMIN_PASSWORD`), bisa diganti dari dashboard. Semua route API dan socket wajib terautentikasi.
- **Koneksi WA:** QR dan pairing code, status koneksi (connecting / qr / open / closed), tombol logout/restart sesi.
- **Chat:** daftar chat realtime, tampilan percakapan, dan kolom balas manual. Badge: mode `agent`/`human`, hot lead, Dari Iklan, dan draf menunggu.
- **Antrian persetujuan:** kirim, edit, dan tolak. Bisa juga langsung dari tampilan chat.
- Halaman: Knowledge, Contoh & Panduan Gaya, Kesiapan Agen (statistik + saran naik level), Leads, Log CAPI, dan Pengaturan.
- Statistik ringkas: pesan hari ini, draf menunggu, balasan otomatis, lead, dan chat dalam mode human.

### 11. Pengaturan lengkap
Provider chat AI dan kredensialnya, model, temperature, provider embedding, identitas bisnis, mode agen, ambang naik level, aturan pengecualian (kata kunci, tema, ambang confidence), menu, kata kunci handover dan lead, limit, timeout, Telegram, CAPI, serta jam operasional (opsional: di luar jam kerja, kirim pesan "di luar jam kerja"). Semua disimpan di DB, berlaku tanpa restart, dan secret ditampilkan tersamar.

## Alur pesan masuk (`core/router.js`)

```
pesan masuk
 → filter (grup/status/blokir) → ratelimit → simpan pesan
 → atribusi iklan (jika kontak baru) → deteksi hot lead
 → kontak berstatus human? → berhenti (notifikasi saja)
 → kata kunci handover? → handover
 → menu aktif & cocok? → balasan menu
 → di luar jam kerja? → pesan jam kerja
 → agen: buat draf → sesuai mode:
      belajar      → simpan sebagai draf bayangan
      persetujuan  → antrian + notifikasi Telegram
      otomatis     → cek pengecualian → kirim, atau antrian + notifikasi
pesan fromMe dari HP (bukan dari bot)
 → simpan → bentuk contoh → nilai draf bayangan/draf menunggu yang terkait
```

## Struktur folder

```
src/
  index.js                # bootstrap Express + Socket.IO + WA client
  config.js               # load .env + config dari DB, cache, event on-change
  wa/client.js            # Baileys: socket, auth state, event, reconnect, history sync
  wa/send.js              # kirim pesan + presence "mengetik", catat ID pesan bot
  core/router.js
  core/ai/index.js        # factory provider chat + rantai fallback + circuit breaker
  core/ai/openai.js
  core/ai/claude.js
  core/ai/custom.js
  core/ai/embeddings.js   # provider embedding + fallback
  core/knowledge/ingest.js   # teks, FAQ, PDF, DOCX, URL → potongan
  core/knowledge/search.js   # embedding / FTS5 / hybrid
  core/learning/examples.js  # bentuk pasangan, index, cari contoh mirip
  core/learning/import.js    # parser file ekspor chat WhatsApp
  core/learning/style.js     # buat & versi panduan gaya
  core/agent/draft.js        # rakit prompt, panggil model, validasi JSON
  core/agent/modes.js        # logika belajar / persetujuan / otomatis
  core/agent/guardrails.js   # aturan pengecualian
  core/agent/scoring.js      # nilai draf bayangan, statistik kesiapan
  core/menu.js
  core/handover.js
  core/leads.js
  core/ratelimit.js
  core/attribution.js
  core/capi.js
  notify/telegram.js
  db/index.js             # skema + migrasi sederhana
  routes/                 # auth, api (dipecah per fitur)
  socket.js
web/                      # dashboard React + Vite + TS + Tailwind + shadcn/ui
  src/components/ui/      # komponen shadcn/ui
  src/components/layout/  # shell: rail ikon, header status, kerangka halaman
  src/features/           # inbox, approval, readiness, knowledge, settings, leads, capi, ...
  src/lib/                # api, query hooks, socket realtime, format
data/                     # bot.db, auth/, uploads/ (di-gitignore, volume di Easypanel)
Dockerfile
.env.example
README.md
```

## Deploy (Easypanel)

- `Dockerfile` **multi-stage** berbasis `node:*-slim` (LTS terbaru): tahap 1 mem-build `web/` dengan Vite, tahap 2 runtime backend + salinan `web/dist`. Tidak perlu Chromium. Tambahkan build tools hanya jika `better-sqlite3` gagal di-install.
- Mount volume persisten ke `/app/data` supaya sesi WA, DB, dan file upload tidak hilang saat redeploy.
- Env: `PORT`, `ADMIN_PASSWORD`, `SESSION_SECRET`, `PUBLIC_URL`, `TZ=Asia/Jakarta`.
- Socket.IO harus jalan di balik proxy Easypanel (domain + HTTPS otomatis).
- Ada healthcheck endpoint `/health`.
- Shutdown yang rapi (SIGTERM → tutup socket WA tanpa logout, tutup DB).

## Aturan kerja

- Kerjakan per fase. Di akhir setiap fase, jalankan dan tes, lalu commit:
  1. **Bot hidup.** Baca baileys.wiki dulu, lalu QR di terminal, ping → pong, reconnect jalan, pesan `fromMe` dari HP terdeteksi dan bisa dibedakan dari pesan bot. Simpan isi mentah (JSON) setiap pesan pertama dari kontak baru ke `data/raw-first-messages.log` untuk mengecek metadata iklan.
  2. **Dashboard dasar.** Setup `web/` (React + Vite + TS + Tailwind + shadcn/ui) sesuai kanvas acuan, login, QR/pairing, layout navigasi lengkap, inbox realtime, balas manual, dan semua pesan tersimpan di DB. Halaman yang fiturnya belum dibuat cukup tampil sebagai kerangka.
  3. **Knowledge base.** Teks/FAQ, PDF, DOCX, URL, index (embedding + FTS5), dan "Uji tanya".
  4. **Belajar.** Pembentukan contoh dari chat live, import ekspor chat, history sync, panduan gaya, mode Belajar dengan draf bayangan + skor.
  5. **Mode Persetujuan + Telegram.** Antrian, kirim/edit/tolak, status kedaluwarsa/didahului, notifikasi + pengingat.
  6. **Mode Otomatis + handover + menu.** Aturan pengecualian, 👍/👎, statistik kesiapan, saran naik level.
  7. **Anti-spam, limit, hot lead, jam operasional.**
  8. **Atribusi iklan + CAPI.**
  9. **Dockerfile + README deploy Easypanel.** Boleh dibuat lebih awal jika ingin dites di server sejak fase 2.
- Kunci versi `baileys` di package.json (tanpa `^`). Update hanya dengan sengaja, setelah membaca changelog.
- Tangani error AI dengan aman: coba rantai fallback provider dulu. Jika semuanya gagal, **jangan kirim apa pun ke pelanggan**: handover ke manusia, notifikasi Telegram + dashboard, lalu log error. Jangan sampai crash. Tulis tes untuk rantai fallback dan circuit breaker (pakai provider tiruan yang sengaja gagal).
- Agen tidak boleh mengirim pesan ke pelanggan di mode Belajar, dan tidak boleh melewati aturan pengecualian di mode Otomatis. Tulis tes otomatis untuk logika mode dan pengecualian (`core/agent/modes.js`, `guardrails.js`) serta parser ekspor chat.
- Jangan pernah commit `.env` atau folder `data/` (berisi DB, sesi WA, dan upload).
- Komentar kode dan README dalam Bahasa Indonesia.
- Jika ada keputusan besar yang belum tercakup di sini, jelaskan pemahamanmu dulu dan konfirmasi ke saya sebelum mengeksekusi.
