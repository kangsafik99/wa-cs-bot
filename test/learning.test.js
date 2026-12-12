// Tes belajar: pembentukan pasangan, contoh dari chat live, pencarian contoh, panduan gaya.
import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { openDb, setDb, getDb } from '../src/db/index.js'
import { upsertContact, insertMessage } from '../src/db/repo.js'
import {
  buildPairs, learnFromLiveReply, searchExamples, listExamples, setStarred, setContactExcluded, exampleStats, insertExamples, deleteExample
} from '../src/core/learning/examples.js'
import { styleStats, generateStyleGuide, saveManualStyle, restoreStyleVersion, listStyleVersions, getStyleText } from '../src/core/learning/style.js'
import { saveLearningSettings, setAgentMode, getAgentMode, getModeLog, ensureModeLogStarted } from '../src/core/learning/settings.js'
import { setProviderFactory, setConfigSource, resetAiState } from '../src/core/ai/index.js'

beforeEach(() => {
  setDb(openDb(':memory:'))
  resetAiState()
})
afterEach(() => setConfigSource())

const c = (text, ts, id) => ({ role: 'customer', text, ts, id })
const b = (text, ts, id) => ({ role: 'business', text, ts, id })

test('buildPairs: gabung pesan pelanggan berturut-turut + balasan beberapa bubble', () => {
  const { pairs, skipped } = buildPairs([
    b('Promo hari ini!', 0, 1), // proaktif, tanpa pertanyaan → diabaikan
    c('Halo', 100, 2),
    c('Harga paket?', 110, 3),
    b('Halo kak', 200, 4),
    b('Paket Rp100rb', 210, 5),
    c('Oke', 300, 6)
  ])
  assert.equal(skipped, 0)
  assert.equal(pairs.length, 1)
  assert.equal(pairs[0].question, 'Halo\nHarga paket?')
  assert.equal(pairs[0].answer, 'Halo kak\nPaket Rp100rb')
  assert.equal(pairs[0].answerFirstId, 4)
  assert.equal(pairs[0].answerLastId, 5)
})

test('buildPairs: jeda > N jam diabaikan, pertanyaan lama tidak ikut, bot memutus urutan', () => {
  const H = 3600
  const r = buildPairs([c('Bisa COD?', 0, 1), b('Bisa kak', 13 * H, 2), c('Kak?', 20 * H, 3), c('Ada stok?', 40 * H, 4), b('Ada', 40 * H + 60, 5)], { maxGapHours: 12 })
  assert.equal(r.skipped, 1)
  assert.equal(r.pairs.length, 1)
  assert.equal(r.pairs[0].question, 'Ada stok?') // "Kak?" sudah > 12 jam sebelumnya
  const r2 = buildPairs([c('Halo', 0, 1), { role: 'other', text: 'balasan bot', ts: 5, id: 2 }, b('Iya kak', 10, 3)])
  assert.equal(r2.pairs.length, 0)
  const r3 = buildPairs([c('', 0, 1), b('Siap', 10, 2)])
  assert.equal(r3.pairs.length, 0)
  assert.equal(r3.skipped, 1)
})

function seedContact(name = 'Budi', phone = '628111') {
  return upsertContact({ id: `${phone}@s.whatsapp.net`, lid: null, pn: `${phone}@s.whatsapp.net`, phone, replyJid: `${phone}@s.whatsapp.net` }, { name }).contact
}
let seq = 0
const msg = (contactId, direction, sender, text, ts) =>
  insertMessage({ contactId, waId: `W${++seq}`, direction, sender, type: 'conversation', text, ts })

test('contoh live: balasan HP membentuk contoh, bubble berikutnya memperbarui contoh yang sama', () => {
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Kak, ongkir ke Bandung?', 1000)
  const a1 = msg(k.id, 'out', 'human_phone', 'Halo kak', 1100)
  let ex = learnFromLiveReply(k.id, a1.id)
  assert.equal(ex.answer, 'Halo kak')
  const a2 = msg(k.id, 'out', 'human_dashboard', 'Rp15rb ya kak', 1110)
  ex = learnFromLiveReply(k.id, a2.id)
  assert.equal(ex.answer, 'Halo kak\nRp15rb ya kak')
  assert.equal(ex.source, 'live')
  assert.equal(getDb().prepare('SELECT COUNT(*) n FROM examples').get().n, 1)

  // balasan bot bukan bahan belajar
  msg(k.id, 'in', 'customer', 'Bisa COD?', 2000)
  const bot = msg(k.id, 'out', 'bot', 'Bisa', 2010)
  assert.equal(learnFromLiveReply(k.id, bot.id), null)

  // jeda maksimal bisa diatur
  saveLearningSettings({ maxGapHours: 1 })
  msg(k.id, 'in', 'customer', 'Ada warna merah?', 3000)
  const late = msg(k.id, 'out', 'human_phone', 'Ada kak', 3000 + 2 * 3600)
  assert.equal(learnFromLiveReply(k.id, late.id), null)
})

test('kontak dikecualikan: tidak membentuk contoh, contoh lamanya disembunyikan', () => {
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Harga paket Pro?', 1000)
  const a = msg(k.id, 'out', 'human_phone', 'Rp250rb kak', 1010)
  assert.ok(learnFromLiveReply(k.id, a.id))
  assert.equal(exampleStats().total, 1)
  setContactExcluded(k.id, true)
  assert.equal(exampleStats().total, 0)
  assert.equal(listExamples().items.length, 0)
  msg(k.id, 'in', 'customer', 'Bisa dicicil?', 2000)
  const a2 = msg(k.id, 'out', 'human_phone', 'Bisa', 2010)
  assert.equal(learnFromLiveReply(k.id, a2.id), null)
  setContactExcluded(k.id, false)
  assert.equal(exampleStats().total, 1)
  assert.equal(exampleStats().excludedContacts, 0)
})

test('cari contoh mirip: FTS5 + prioritas unggulan, list/filter/hapus', async () => {
  insertExamples(
    [
      { question: 'Berapa ongkir ke Bandung?', answer: 'Ongkir ke Bandung Rp15rb kak' },
      { question: 'Ongkir ke Surabaya berapa ya?', answer: 'Rp20rb kak' },
      { question: 'Jam buka toko?', answer: 'Buka jam 9 pagi kak' }
    ],
    { source: 'import' }
  )
  let r = await searchExamples('ongkir ke surabaya')
  assert.equal(r[0].question, 'Ongkir ke Surabaya berapa ya?')
  assert.ok(!r.some((x) => x.question.startsWith('Jam buka')))
  const band = getDb().prepare("SELECT id FROM examples WHERE question LIKE '%Bandung%'").get().id
  setStarred(band, true)
  r = await searchExamples('ongkir')
  assert.equal(r[0].id, band)
  assert.equal(r[0].starred, true)

  assert.equal(listExamples({ filter: 'unggulan' }).total, 1)
  assert.equal(listExamples({ search: 'buka' }).total, 1)
  assert.equal(listExamples({ filter: 'live' }).total, 0)
  deleteExample(band)
  assert.equal(listExamples().total, 2)
})

test('styleStats: panjang, emoji, panggilan', () => {
  const s = styleStats([
    { answer: 'Halo kak 😊 siap' },
    { answer: 'Baik kak, ditunggu ya\nTerima kasih' }
  ])
  assert.equal(s.count, 2)
  assert.equal(s.emojiPct, 50)
  assert.equal(s.multiBubblePct, 50)
  assert.ok(s.address[0].startsWith('kak'))
})

test('panduan gaya: butuh contoh minimal, dibuat AI, versi manual & pulihkan', async () => {
  await assert.rejects(generateStyleGuide(), /minimal 5 contoh/)
  insertExamples(
    Array.from({ length: 6 }, (_, i) => ({ question: `Tanya ${i}`, answer: `Halo kak, jawaban ${i} 😊` })),
    { source: 'import' }
  )
  let prompt = null
  setConfigSource({ providers: () => [{ id: 'x', type: 'claude', label: 'Tiruan', model: 'm', enabled: true }], options: () => ({ temperature: 0.3, breakerMinutes: 5 }) })
  setProviderFactory(() => ({
    async complete(req) {
      prompt = req
      return { text: '## Sapaan\n- Selalu buka dengan "Halo kak"\n## Penutup\n- Akhiri dengan emoji 😊', model: 'm' }
    }
  }))
  const v1 = await generateStyleGuide()
  assert.equal(v1.source, 'ai')
  assert.equal(v1.example_count, 6)
  assert.match(prompt.messages[0].content, /Rata-rata panjang jawaban/)
  assert.match(getStyleText(), /Halo kak/)

  const v2 = saveManualStyle('## Sapaan\n- Pakai "Kak"')
  assert.equal(v2.source, 'manual')
  assert.equal(listStyleVersions().length, 2)
  const v3 = restoreStyleVersion(v1.id)
  assert.equal(v3.source, 'restore')
  assert.equal(getStyleText(), v1.content)
  assert.equal(listStyleVersions().length, 3)
  assert.throws(() => saveManualStyle('   '), /kosong/)
})

test('mode agen: default belajar, log awal, mode yang belum dibangun ditolak', () => {
  assert.equal(getAgentMode(), 'belajar')
  ensureModeLogStarted()
  ensureModeLogStarted()
  const log = getModeLog()
  assert.equal(log.length, 1)
  assert.equal(log[0].to_mode, 'belajar')
  assert.equal(log[0].actor, 'sistem')
  assert.throws(() => setAgentMode('otomatis'), /belum tersedia/)
  assert.throws(() => setAgentMode('ngawur'), /tidak dikenal/)
  assert.equal(setAgentMode('belajar').changed, false)
})
