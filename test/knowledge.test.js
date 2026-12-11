// Tes knowledge base: pemotongan, ingest, pencarian FTS5 / hybrid, ekstraksi HTML, prompt draf.
import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { openDb, setDb } from '../src/db/index.js'
import { chunkText, chunkFaq, estimateTokens } from '../src/core/knowledge/chunk.js'
import { createSource, updateSource, deleteSource, getChunks, getSource, listSources, waitForIndexing, knowledgeStats, rebuildIndex } from '../src/core/knowledge/ingest.js'
import { searchKnowledge, buildFtsQuery, stem } from '../src/core/knowledge/search.js'
import { htmlToText } from '../src/core/knowledge/extract.js'
import { setEmbeddingSource } from '../src/core/ai/embeddings.js'
import { buildSystemPrompt, historyToMessages, normalizeDraft } from '../src/core/agent/draft.js'

beforeEach(() => setDb(openDb(':memory:')))
afterEach(() => setEmbeddingSource())

const para = (n, word) => Array.from({ length: n }, (_, i) => `${word} kalimat nomor ${i} berisi informasi.`).join(' ')

test('chunkText: teks pendek jadi satu potongan', () => {
  assert.deepEqual(chunkText('  Halo   dunia.\n\n\n\nBaris dua.  '), ['Halo dunia.\n\nBaris dua.'])
  assert.deepEqual(chunkText(''), [])
})

test('chunkText: teks panjang dipotong ~500–800 token dengan overlap', () => {
  const text = Array.from({ length: 30 }, (_, i) => para(8, `Paragraf${i}`)).join('\n\n')
  const chunks = chunkText(text)
  assert.ok(chunks.length > 2)
  for (const c of chunks) assert.ok(estimateTokens(c) <= 800, `terlalu besar: ${estimateTokens(c)}`)
  for (const c of chunks.slice(0, -1)) assert.ok(estimateTokens(c) >= 400, `terlalu kecil: ${estimateTokens(c)}`)
  // Overlap: awal potongan kedua mengulang akhir potongan pertama.
  const tail = chunks[0].slice(-60)
  assert.ok(chunks[1].includes(tail.slice(tail.indexOf(' ') + 1)))
})

test('chunkText: paragraf/kata raksasa tetap dipecah di bawah batas', () => {
  const chunks = chunkText('x'.repeat(10_000) + ' ' + para(200, 'Panjang'))
  for (const c of chunks) assert.ok(c.length <= 3200)
})

test('chunkFaq: pasangan tidak terpotong dan dikelompokkan', () => {
  const pairs = Array.from({ length: 40 }, (_, i) => ({ q: `Pertanyaan ${i}?`, a: `Jawaban ${i}. ${para(3, 'Isi')}` }))
  const chunks = chunkFaq(pairs)
  assert.ok(chunks.length > 1)
  const all = chunks.join('\n\n')
  for (let i = 0; i < 40; i++) assert.ok(all.includes(`T: Pertanyaan ${i}?\nJ: Jawaban ${i}.`))
})

test('buildFtsQuery: buang stopword, aman dari sintaks FTS', () => {
  assert.equal(buildFtsQuery('Kak, bisa bayar pakai cicilan?'), '"bayar" OR "pakai" OR "cicil"')
  assert.equal(buildFtsQuery('apa ya kak'), null)
  assert.equal(buildFtsQuery('harga "NEAR" OR NOT*'), '"harga" OR "near" OR "not"')
  assert.equal(stem('pengirimannya'), 'irim') // k luluh setelah peng-; trigram tetap cocok dengan "kirim"
  assert.equal(stem('pembayaran'), 'bayar')
  assert.equal(stem('harga'), 'harga')
})

test('ingest teks + FAQ → ter-index → bisa dicari (FTS5)', async () => {
  createSource({ type: 'text', title: 'Kebijakan Pembayaran', content: 'Pembayaran bisa dicicil 3x tanpa bunga untuk paket Pro ke atas.\n\nTransfer ke rekening BCA.' })
  createSource({ type: 'faq', title: 'FAQ pengiriman', faq: [{ q: 'Berapa lama pengiriman?', a: 'Pengiriman 2–3 hari kerja ke seluruh Indonesia.' }] })
  await waitForIndexing()
  const list = listSources()
  assert.equal(list.length, 2)
  assert.ok(list.every((s) => s.status === 'indexed' && s.chunk_count === 1))

  const r = await searchKnowledge('Bisa bayar pakai cicilan?')
  assert.equal(r.mode, 'fts')
  assert.equal(r.results[0].sourceTitle, 'Kebijakan Pembayaran')
  assert.ok(r.results[0].score > 0 && r.results[0].score <= 1)

  const r2 = await searchKnowledge('pengirimannya berapa hari')
  assert.equal(r2.results[0].sourceTitle, 'FAQ pengiriman')
})

test('sumber nonaktif tidak ikut dicari; edit isi → index ulang; hapus → potongan hilang', async () => {
  const s = createSource({ type: 'text', title: 'Promo', content: 'Promo diskon akhir tahun 20 persen.' })
  await waitForIndexing()
  assert.equal((await searchKnowledge('diskon promo')).results.length, 1)

  updateSource(s.id, { enabled: false })
  assert.equal((await searchKnowledge('diskon promo')).results.length, 0)

  updateSource(s.id, { enabled: true, content: 'Promo gratis ongkir untuk semua pesanan.' })
  await waitForIndexing()
  assert.equal((await searchKnowledge('diskon')).results.length, 0)
  assert.equal((await searchKnowledge('ongkir')).results.length, 1)
  assert.equal(getChunks(s.id).length, 1)

  deleteSource(s.id)
  assert.equal(getSource(s.id), null)
  assert.equal((await searchKnowledge('ongkir')).results.length, 0)
})

test('validasi input sumber', () => {
  assert.throws(() => createSource({ type: 'text', content: '   ' }), /kosong/)
  assert.throws(() => createSource({ type: 'faq', faq: [{ q: 'a', a: '' }] }), /minimal/)
  assert.throws(() => createSource({ type: 'url', url: 'ftp://x' }), /URL/)
  assert.throws(() => createSource({ type: 'exe' }), /tidak dikenal/)
})

// Embedding tiruan: vektor 3 dimensi berdasarkan kata kunci tema.
const fakeEmbed = (texts) =>
  texts.map((t) => {
    const s = t.toLowerCase()
    return [/(bayar|cicil|kredit|transfer)/.test(s) ? 1 : 0, /(kirim|ongkir|kurir)/.test(s) ? 1 : 0, 0.1]
  })

test('hybrid: embedding aktif → vektor tersimpan & dipakai; gagal → kembali ke FTS5', async () => {
  setEmbeddingSource({ config: () => ({ type: 'openai', model: 'fake-3', apiKey: 'x', baseUrl: '' }), embedder: fakeEmbed })
  createSource({ type: 'text', title: 'Bayar', content: 'Metode pembayaran: transfer dan kartu kredit.' })
  createSource({ type: 'text', title: 'Kirim', content: 'Kurir JNE dan SiCepat.' })
  await waitForIndexing()
  assert.ok(getChunks(1).every((c) => c.embed_model === 'fake-3'))
  assert.equal(knowledgeStats().searchMode, 'hybrid')

  // "cicilan" tidak ada di teks (FTS tidak cocok) tapi embedding menangkap maknanya.
  const r = await searchKnowledge('boleh cicil?')
  assert.equal(r.mode, 'embedding')
  assert.equal(r.results[0].sourceTitle, 'Bayar')

  const r2 = await searchKnowledge('kurir apa saja untuk kirim')
  assert.equal(r2.mode, 'hybrid')
  assert.equal(r2.results[0].sourceTitle, 'Kirim')

  setEmbeddingSource({ config: () => ({ type: 'openai', model: 'fake-3', apiKey: 'x' }), embedder: () => { throw new Error('down') } })
  const r3 = await searchKnowledge('kurir')
  assert.equal(r3.mode, 'fts')
  assert.match(r3.warning, /Embedding gagal/)
  assert.equal(r3.results[0].sourceTitle, 'Kirim')
})

test('ganti model embedding → perlu bangun ulang index → vektor diperbarui', async () => {
  setEmbeddingSource({ config: () => ({ type: 'openai', model: 'fake-3', apiKey: 'x' }), embedder: fakeEmbed })
  createSource({ type: 'text', title: 'Bayar', content: 'Transfer bank.' })
  await waitForIndexing()
  setEmbeddingSource({ config: () => ({ type: 'openai', model: 'fake-4', apiKey: 'x' }), embedder: fakeEmbed })
  assert.equal(knowledgeStats().needsReindex, true)
  rebuildIndex()
  for (let i = 0; i < 50 && knowledgeStats().reindex.running; i++) await new Promise((r) => setTimeout(r, 5))
  assert.equal(knowledgeStats().needsReindex, false)
  assert.equal(getChunks(1)[0].embed_model, 'fake-4')
})

test('htmlToText: ambil isi utama, buang script/nav, jaga paragraf', () => {
  const html = `<html><head><title>Syarat</title><script>alert(1)</script></head><body>
    <nav>Menu Beranda Produk</nav>
    <article><h1>Syarat &amp; Ketentuan</h1>
      <p>${para(6, 'Garansi')}</p><p>${para(6, 'Retur')}</p><ul><li>Poin satu</li><li>Poin dua</li></ul>
    </article><footer>Hak cipta</footer></body></html>`
  const { title, text } = htmlToText(html, 'https://contoh.id/syarat')
  assert.match(title, /Syarat/)
  assert.match(text, /Garansi kalimat nomor 0/)
  assert.match(text, /Retur kalimat/)
  assert.match(text, /Poin satu\n\nPoin dua/)
  assert.doesNotMatch(text, /alert\(1\)/)
})

test('prompt draf: identitas, knowledge, aturan tidak mengarang', () => {
  const sys = buildSystemPrompt({
    identity: { name: 'Toko Maju', hours: '08–17', address: '', tone: '', extra: '' },
    style: '',
    chunks: [{ chunkId: 7, sourceTitle: 'Harga', text: 'Paket Pro 100rb' }],
    examples: []
  })
  assert.match(sys, /Nama bisnis: Toko Maju/)
  assert.match(sys, /<knowledge id="7" sumber="Harga">/)
  assert.match(sys, /JANGAN mengarang/)
  assert.match(sys, /"grounded": false/)

  const m = historyToMessages([{ direction: 'out', text: 'Halo' }, { direction: 'in', text: 'harga?' }], 'yang pro')
  assert.deepEqual(m.map((x) => x.role), ['user', 'user'])

  const d = normalizeDraft({ reply: ' ok ', confidence: 1.4, grounded: true, sources: ['7', '99'], topics: ['harga'], sentiment: 'netral', needs_human: false, reason: '' }, [7])
  assert.equal(d.reply, 'ok')
  assert.equal(d.confidence, 1)
  assert.deepEqual(d.sources, ['7'])
})
