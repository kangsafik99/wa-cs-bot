// Tes parser file "Ekspor chat" WhatsApp dan import menjadi contoh.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { zipSync, strToU8 } from 'fflate'
import { openDb, setDb, getDb } from '../src/db/index.js'
import { parseChatExport, detectDateOrder, previewImport, commitImport, isMediaOrSystemText } from '../src/core/learning/import.js'

beforeEach(() => setDb(openDb(':memory:')))

const local = (y, mo, d, h, mi, s = 0) => Math.floor(new Date(y, mo - 1, d, h, mi, s).getTime() / 1000)

test('Android Indonesia: tanggal D/M/YY, jam pakai titik, pesan multi-baris, media & sistem', () => {
  const txt = [
    '12/03/24 14.05 - Pesan dan panggilan terenkripsi end-to-end. Tidak seorang pun di luar chat ini, termasuk WhatsApp, yang dapat membaca atau mendengarkannya. Ketuk untuk info selengkapnya.',
    '12/03/24 14.05 - Budi Santoso: Halo kak, mau tanya',
    'paket Pro harganya berapa?',
    '12/03/24 14.06 - Budi Santoso: <Media tidak disertakan>',
    '12/03/24 14.10 - Toko Maju: Halo kak Budi 😊',
    '12/03/24 14.10 - Toko Maju: Paket Pro Rp250.000 ya kak <Pesan ini diedit>',
    '13/03/24 09.00 - Budi Santoso: Pesan ini telah dihapus'
  ].join('\n')
  const r = parseChatExport(txt)
  assert.equal(r.format.dateOrder, 'DMY')
  assert.equal(r.messages.length, 5)
  assert.equal(r.messages[0].text, 'Halo kak, mau tanya\npaket Pro harganya berapa?')
  assert.equal(r.messages[0].ts, local(2024, 3, 12, 14, 5))
  assert.equal(r.messages[1].media, true)
  assert.equal(r.messages[1].text, '')
  assert.equal(r.messages[3].text, 'Paket Pro Rp250.000 ya kak')
  assert.equal(r.messages[4].media, true)
  assert.deepEqual(r.participants, [
    { name: 'Budi Santoso', count: 3 },
    { name: 'Toko Maju', count: 2 }
  ])
  assert.equal(r.systemLines, 1)
})

test('Android Inggris (AS): M/D/YY, AM/PM dengan narrow no-break space', () => {
  const txt = ['3/12/24, 2:05 PM - Ani: Hi, is it in stock?', '3/12/24, 12:15 AM - Shop: Yes!'].join('\n')
  const r = parseChatExport(txt)
  assert.equal(r.format.dateOrder, 'MDY')
  assert.equal(r.format.hour12, true)
  assert.equal(r.messages[0].ts, local(2024, 3, 12, 14, 5))
  assert.equal(r.messages[1].ts, local(2024, 3, 12, 0, 15))
})

test('Android Eropa: DD/MM/YYYY, HH:MM dengan koma', () => {
  const r = parseChatExport('25/12/2023, 08:30 - Rina: Selamat pagi\n25/12/2023, 08:31 - CS: Pagi kak')
  assert.equal(r.format.dateOrder, 'DMY')
  assert.equal(r.messages[0].ts, local(2023, 12, 25, 8, 30))
})

test('iPhone Indonesia: [D/M/YY HH.MM.SS], penanda U+200E untuk lampiran', () => {
  const txt = [
    '‎[12/03/24 14.05.33] Toko Maju: ‎Pesan dan panggilan terenkripsi end-to-end.',
    '[12/03/24 14.06.01] Sari: Kak, ongkir ke Bandung?',
    '‎[12/03/24 14.06.10] Sari: ‎gambar tidak disertakan',
    '[12/03/24 14.07.00] Toko Maju: Ongkir ke Bandung Rp15.000 kak',
    'Estimasi 2 hari'
  ].join('\n')
  const r = parseChatExport(txt)
  assert.equal(r.messages.length, 4)
  assert.equal(r.messages[0].media, true) // baris sistem iPhone
  assert.equal(r.messages[1].ts, local(2024, 3, 12, 14, 6, 1))
  assert.equal(r.messages[2].media, true)
  assert.equal(r.messages[3].text, 'Ongkir ke Bandung Rp15.000 kak\nEstimasi 2 hari')
})

test('iPhone Inggris: [M/D/YY, H:MM:SS AM]', () => {
  const r = parseChatExport('[1/5/24, 9:03:12 AM] Joe: hello\n[1/5/24, 9:04:00 AM] Store: hi there')
  assert.equal(r.messages[0].ts, local(2024, 1, 5, 9, 3, 12))
  assert.equal(r.messages[1].sender, 'Store')
})

test('format tanggal: deteksi urutan & tahun 4 digit di depan', () => {
  assert.equal(detectDateOrder([['2024', '03', '12']]), 'YMD')
  assert.equal(detectDateOrder([['5', '1', '24'], ['13', '1', '24']]), 'DMY')
  assert.equal(detectDateOrder([['1', '13', '24']]), 'MDY')
  assert.equal(detectDateOrder([['1', '2', '24']], false), 'DMY')
  assert.equal(detectDateOrder([['1', '2', '24']], true), 'MDY')
  const r = parseChatExport('2024-03-12 14:05 - A: x\n2024-03-12 14:06 - B: y')
  assert.equal(r.messages[0].ts, local(2024, 3, 12, 14, 5))
})

test('penanda media/sistem dikenali (ID & EN)', () => {
  for (const t of ['<Media omitted>', 'image omitted', 'Stiker tidak disertakan', 'This message was deleted', 'Anda menghapus pesan ini', 'IMG-20240312-WA0001.jpg (file terlampir)', '<attached: 00000012-PHOTO.jpg>', 'null', 'Panggilan suara tak terjawab']) {
    assert.ok(isMediaOrSystemText(t), t)
  }
  assert.equal(isMediaOrSystemText('Harga paket berapa?'), false)
})

const SAMPLE = [
  '01/02/24 10.00 - Budi: Halo, paket Basic berapa?',
  '01/02/24 10.01 - Budi: sama ongkirnya',
  '01/02/24 10.05 - Toko Maju: Halo kak 🙏',
  '01/02/24 10.05 - Toko Maju: Basic Rp100rb, ongkir menyesuaikan kak',
  '01/02/24 11.00 - Budi: Oke makasih',
  // dibalas setelah > 12 jam → diabaikan
  '02/02/24 08.00 - Budi: Kak bisa COD?',
  '03/02/24 09.00 - Toko Maju: Maaf baru balas kak, bisa',
  '04/02/24 10.00 - Budi: <Media tidak disertakan>',
  '04/02/24 10.01 - Toko Maju: Siap kak'
].join('\n')

test('import .txt: pilih nama bisnis → pasangan dibentuk, jeda > 12 jam dan media diabaikan', () => {
  const p = previewImport({ buffer: Buffer.from(SAMPLE), originalname: 'WhatsApp Chat dengan Budi.txt' })
  assert.equal(p.messages, 9)
  assert.deepEqual(p.participants.map((x) => x.name).sort(), ['Budi', 'Toko Maju'])

  assert.throws(() => commitImport(p.token, []), /minimal satu/)
  assert.throws(() => commitImport(p.token, ['Budi', 'Toko Maju']), /pelanggan/)
  assert.throws(() => commitImport(p.token, ['Orang Lain']), /minimal satu/)

  const dry = commitImport(p.token, ['Toko Maju'], { dryRun: true })
  assert.equal(dry.pairs, 1)
  assert.equal(dry.samples[0].question, 'Halo, paket Basic berapa?\nsama ongkirnya')
  assert.equal(dry.samples[0].answer, 'Halo kak 🙏\nBasic Rp100rb, ongkir menyesuaikan kak')
  assert.equal(dry.skipped, 2)

  const r = commitImport(p.token, ['Toko Maju'])
  assert.equal(r.inserted, 1)
  const rows = getDb().prepare('SELECT * FROM examples').all()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].source, 'import')
  assert.equal(getDb().prepare('SELECT examples FROM imports').get().examples, 1)
  // token sudah dipakai
  assert.throws(() => commitImport(p.token, ['Toko Maju']), /kedaluwarsa/)

  // import ulang file yang sama → duplikat dilewati
  const p2 = previewImport({ buffer: Buffer.from(SAMPLE), originalname: 'chat.txt' })
  const r2 = commitImport(p2.token, ['Toko Maju'])
  assert.equal(r2.inserted, 0)
  assert.equal(r2.duplicates, 1)
})

test('import .zip: hanya file .txt yang dibaca', () => {
  const zip = zipSync({ '_chat.txt': strToU8(SAMPLE), 'IMG-001.jpg': new Uint8Array([1, 2, 3]) })
  const p = previewImport({ buffer: Buffer.from(zip), originalname: 'WhatsApp Chat - Budi.zip' })
  assert.equal(p.files.length, 1)
  assert.equal(p.messages, 9)
})

test('import: file bukan ekspor chat ditolak dengan pesan jelas', () => {
  assert.throws(() => previewImport({ buffer: Buffer.from('halo ini bukan ekspor'), originalname: 'a.txt' }), /Tidak ada pesan/)
  assert.throws(() => previewImport({ buffer: Buffer.from('x'), originalname: 'a.pdf' }), /Format tidak didukung/)
  const empty = zipSync({ 'a.jpg': new Uint8Array([1]) })
  assert.throws(() => previewImport({ buffer: Buffer.from(empty), originalname: 'a.zip' }), /Tidak ada file .txt/)
})
