// Tes logika mode agen (fase 4: mode Belajar). Agen tidak boleh mengirim apa pun
// ke pelanggan di mode Belajar; draf bayangan dibuat lalu dinilai terhadap balasan manusia.
import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { openDb, setDb, getDb } from '../src/db/index.js'
import { upsertContact, insertMessage, setContactStatus } from '../src/db/repo.js'
import { decideAction, mayAutoSend, runForContact, onCustomerMessage, setDebounce, pendingConversation } from '../src/core/agent/modes.js'
import { sweepShadowDrafts, readinessStats, listDrafts, humanReplyAfter } from '../src/core/agent/scoring.js'
import { saveLearningSettings, saveReadinessThresholds } from '../src/core/learning/settings.js'
import { insertExamples } from '../src/core/learning/examples.js'
import { setProviderFactory, setConfigSource, resetAiState } from '../src/core/ai/index.js'
import { AiError } from '../src/core/ai/errors.js'

let calls
let providers
let failDraft
const DRAFT = { reply: 'Ongkir ke Bandung Rp15rb kak', confidence: 0.8, grounded: true, sources: [], topics: ['ongkir'], sentiment: 'netral', needs_human: false, reason: '' }

beforeEach(() => {
  setDb(openDb(':memory:'))
  resetAiState()
  calls = []
  failDraft = false
  providers = [{ id: 'x', type: 'claude', label: 'Tiruan', model: 'm', enabled: true }]
  setConfigSource({ providers: () => providers, options: () => ({ temperature: 0.3, breakerMinutes: 5 }) })
  setProviderFactory(() => ({
    async complete(req) {
      const scoring = req.system.includes('menilai draf')
      calls.push({ scoring, req })
      if (scoring) return { text: JSON.stringify({ content: 4, style: 5, notes: 'mirip' }), model: 'm' }
      if (failDraft) throw new AiError('server', 'down')
      return { text: JSON.stringify(DRAFT), model: 'm' }
    }
  }))
})
afterEach(() => setConfigSource())

let seq = 0
function seedContact() {
  return upsertContact({ id: '628111@s.whatsapp.net', lid: null, pn: '628111@s.whatsapp.net', phone: '628111', replyJid: '628111@s.whatsapp.net' }, { name: 'Budi' }).contact
}
const msg = (contactId, direction, sender, text, ts) => insertMessage({ contactId, waId: `W${++seq}`, direction, sender, type: 'conversation', text, ts })
const botMessages = () => getDb().prepare(`SELECT COUNT(*) n FROM messages WHERE sender = 'bot'`).get().n
const drafts = () => getDb().prepare('SELECT * FROM drafts ORDER BY id').all()

test('decideAction: mode belajar tidak pernah menghasilkan kirim, untuk input apa pun', () => {
  for (const contactStatus of ['agent', 'human']) {
    for (const shadowEnabled of [true, false]) {
      for (const sampleRate of [0, 0.3, 1]) {
        for (const r of [0, 0.29, 0.5, 0.999]) {
          const d = decideAction({ mode: 'belajar', contactStatus, shadowEnabled, sampleRate, random: () => r })
          assert.notEqual(d.action, 'send')
          assert.notEqual(d.action, 'queue')
          assert.equal(mayAutoSend('belajar', d.action), false)
        }
      }
    }
  }
  assert.equal(decideAction({ mode: 'belajar', contactStatus: 'agent', random: () => 0.1 }).action, 'shadow')
  assert.equal(decideAction({ mode: 'belajar', contactStatus: 'human' }).action, 'none')
  assert.equal(decideAction({ mode: 'belajar', contactStatus: 'agent', shadowEnabled: false }).action, 'none')
  // sampling 30%: hanya angka acak < 0.3 yang masuk
  assert.equal(decideAction({ mode: 'belajar', contactStatus: 'agent', sampleRate: 0.3, random: () => 0.29 }).action, 'shadow')
  assert.equal(decideAction({ mode: 'belajar', contactStatus: 'agent', sampleRate: 0.3, random: () => 0.3 }).action, 'none')
  // mode yang belum dibangun: aman, tidak melakukan apa pun
  assert.equal(decideAction({ mode: 'otomatis', contactStatus: 'agent' }).action, 'none')
  assert.equal(mayAutoSend('belajar', 'send'), false)
})

test('belajar: draf bayangan dibuat dengan konteks lengkap, tidak dikirim, lalu dinilai terhadap balasan manusia', async () => {
  insertExamples([{ question: 'Ongkir ke Bandung?', answer: 'Rp15rb kak 🙏' }], { source: 'import' })
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Halo kak', 1000)
  msg(k.id, 'out', 'human_phone', 'Halo, ada yang bisa dibantu?', 1010)
  msg(k.id, 'in', 'customer', 'Mau tanya', 1100)
  const q = msg(k.id, 'in', 'customer', 'ongkir ke Bandung berapa?', 1101)

  const id = await runForContact(k.id)
  assert.ok(id)
  let d = drafts()[0]
  assert.equal(d.kind, 'shadow')
  assert.equal(d.status, 'menunggu')
  assert.equal(d.trigger_msg_id, q.id)
  assert.equal(d.question, 'Mau tanya\nongkir ke Bandung berapa?')
  assert.equal(d.reply, DRAFT.reply)
  assert.equal(d.provider, 'Tiruan')
  assert.equal(botMessages(), 0, 'mode belajar tidak boleh mengirim pesan')

  const req = calls[0].req
  assert.match(req.system, /Contoh balasan CS sebelumnya/)
  assert.match(req.system, /Rp15rb kak/)
  assert.equal(req.messages.at(-1).content, 'Mau tanya\nongkir ke Bandung berapa?')
  assert.equal(req.messages[0].content, 'Halo kak')

  // dipicu lagi untuk pesan yang sama → tidak membuat draf ganda
  assert.equal(await runForContact(k.id), null)

  // belum ada balasan manusia → belum dinilai
  assert.equal(await sweepShadowDrafts({ delaySec: 0 }), 0)
  msg(k.id, 'out', 'human_phone', 'Ke Bandung Rp15rb kak', 1200)
  msg(k.id, 'out', 'human_phone', 'Estimasi 2 hari', 1201)
  // bubble terakhir masih baru → tunggu dulu
  assert.equal(await sweepShadowDrafts({ delaySec: 3600 }), 0)
  assert.equal(await sweepShadowDrafts({ delaySec: 0 }), 1)
  d = drafts()[0]
  assert.equal(d.status, 'dinilai')
  assert.equal(d.human_reply, 'Ke Bandung Rp15rb kak\nEstimasi 2 hari')
  assert.equal(d.score_content, 4)
  assert.equal(d.score_style, 5)
  assert.equal(d.score, 4.5)
  assert.match(calls.at(-1).req.messages[0].content, /<draf_agen>\nOngkir ke Bandung Rp15rb kak/)
  assert.equal(botMessages(), 0)

  const stats = readinessStats()
  assert.equal(stats.shadow.count, 1)
  assert.equal(stats.shadow.avg, 4.5)
  assert.equal(stats.mode, 'belajar')
  assert.equal(listDrafts()[0].confidence, 0.8)
})

test('belajar: pelanggan menulis lagi sebelum dibalas → draf lama kedaluwarsa, draf baru dibuat', async () => {
  setDebounce(0)
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Ada stok warna merah?', 1000)
  await runForContact(k.id)
  msg(k.id, 'in', 'customer', 'Ukuran L ya', 1050)
  onCustomerMessage(k.id)
  await new Promise((r) => setTimeout(r, 30))
  await runForContact(k.id) // tunggu proses yang dipicu timer selesai
  const list = drafts()
  assert.equal(list.length, 2)
  assert.equal(list[0].status, 'kedaluwarsa')
  assert.equal(list[1].status, 'menunggu')
  assert.equal(list[1].question, 'Ada stok warna merah?\nUkuran L ya')
  assert.equal(botMessages(), 0)
})

test('belajar: semua provider gagal → draf gagal dicatat, tidak ada yang dikirim, status kontak tetap', async () => {
  failDraft = true
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Halo', 1000)
  await runForContact(k.id)
  const d = drafts()[0]
  assert.equal(d.status, 'gagal')
  assert.match(d.error, /Semua provider AI gagal/)
  assert.equal(botMessages(), 0)
  assert.equal(getDb().prepare('SELECT status FROM contacts WHERE id = ?').get(k.id).status, 'agent')
})

test('belajar: tanpa provider / kontak human / draf bayangan mati / sampel tidak kena → tidak ada draf', async () => {
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Halo', 1000)
  providers = []
  assert.equal(await runForContact(k.id), null)
  providers = [{ id: 'x', type: 'claude', label: 'Tiruan', model: 'm', enabled: true }]
  setContactStatus(k.id, 'human')
  assert.equal(await runForContact(k.id), null)
  setContactStatus(k.id, 'agent')
  saveLearningSettings({ shadowEnabled: false })
  assert.equal(await runForContact(k.id), null)
  saveLearningSettings({ shadowEnabled: true, sampleRate: 0 })
  assert.equal(await runForContact(k.id), null)
  assert.equal(drafts().length, 0)
  assert.equal(calls.length, 0)
})

test('pendingConversation: hanya pesan pelanggan setelah balasan terakhir; humanReplyAfter berhenti di pesan pelanggan', () => {
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'A', 1)
  msg(k.id, 'out', 'human_phone', 'B', 2)
  const c = msg(k.id, 'in', 'customer', 'C', 3)
  const p = pendingConversation(k.id)
  assert.equal(p.question, 'C')
  assert.equal(p.history.length, 2)
  msg(k.id, 'in', 'customer', 'D', 4)
  assert.deepEqual(humanReplyAfter(k.id, c.id), { stale: true })
})

test('kesiapan: saran naik level muncul saat ambang tercapai (admin yang memutuskan)', async () => {
  saveReadinessThresholds({ minExamples: 1, shadowWindow: 5, minShadowScore: 4 })
  insertExamples([{ question: 'q', answer: 'a' }], { source: 'import' })
  const k = seedContact()
  for (let i = 0; i < 5; i++) {
    msg(k.id, 'in', 'customer', `Tanya ${i}`, 1000 + i * 100)
    await runForContact(k.id)
    msg(k.id, 'out', 'human_phone', `Jawab ${i}`, 1050 + i * 100)
    await sweepShadowDrafts({ delaySec: 0 })
  }
  const s = readinessStats()
  assert.equal(s.shadow.count, 5)
  assert.equal(s.belajar.ready, true)
  assert.deepEqual(s.suggestion, { to: 'persetujuan', available: false })
  assert.equal(getDb().prepare(`SELECT value FROM settings WHERE key = 'agent_mode'`).get(), undefined, 'mode tidak naik otomatis')
})
