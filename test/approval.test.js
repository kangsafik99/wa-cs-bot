// Tes mode Persetujuan (fase 5): draf hanya terkirim lewat klik admin, status
// kedaluwarsa/didahului, handover saat semua AI gagal, dan notifikasi Telegram.
import { test, beforeEach, afterEach, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { openDb, setDb, getDb } from '../src/db/index.js'
import { upsertContact, insertMessage, getContact } from '../src/db/repo.js'
import { bus } from '../src/events.js'
import { config } from '../src/config.js'
import { decideAction, mayAutoSend, runForContact, onCustomerMessage, setDebounce, startAgent, stopAgent } from '../src/core/agent/modes.js'
import { approveDraft, rejectDraft, getPendingDraft, approvalStats } from '../src/core/agent/approval.js'
import { readinessStats } from '../src/core/agent/scoring.js'
import { setAgentMode, getAgentMode, saveReadinessThresholds } from '../src/core/learning/settings.js'
import { setContactExcluded } from '../src/core/learning/examples.js'
import { setProviderFactory, setConfigSource, resetAiState } from '../src/core/ai/index.js'
import { AiError } from '../src/core/ai/errors.js'
import { saveTelegramSettings, telegramSettingsForClient, detectChatIds, esc, normalizeChatIds } from '../src/notify/telegram.js'
import { sweepReminders, checkLevelSuggestion, setReadinessSource, listNotifications } from '../src/notify/index.js'

// ---------- server Telegram tiruan ----------
let tg
let tgRequests = []
let tgFail = false
before(async () => {
  tg = http.createServer((req, res) => {
    let b = ''
    req.on('data', (c) => (b += c))
    req.on('end', () => {
      const body = b ? JSON.parse(b) : {}
      const method = req.url.split('/').pop()
      tgRequests.push({ url: req.url, method, body })
      res.setHeader('content-type', 'application/json')
      if (tgFail) {
        res.statusCode = 500
        return res.end(JSON.stringify({ ok: false, description: 'Internal' }))
      }
      if (method === 'getMe') return res.end(JSON.stringify({ ok: true, result: { username: 'toko_bot', first_name: 'Toko' } }))
      if (method === 'getUpdates') {
        return res.end(
          JSON.stringify({
            ok: true,
            result: [
              { update_id: 1, message: { chat: { id: 111222333, type: 'private', first_name: 'Admin', username: 'admin1' }, text: '/start' } },
              { update_id: 2, message: { chat: { id: -100555, type: 'group', title: 'Tim CS' }, text: '/start' } },
              { update_id: 3, message: { chat: { id: 111222333, type: 'private', first_name: 'Admin' }, text: 'halo' } }
            ]
          })
        )
      }
      res.end(JSON.stringify({ ok: true, result: { message_id: 1 } }))
    })
  })
  await new Promise((r) => tg.listen(0, r))
  process.env.TELEGRAM_API_BASE = `http://127.0.0.1:${tg.address().port}`
})
after(() => {
  tg.close()
  delete process.env.TELEGRAM_API_BASE
})

const TOKEN = '123456789:AAHfakeTokenForTestsOnly_abcdefghijk'
let calls
let providers
let failDraft
const DRAFT = { reply: 'Ongkir ke Bandung Rp15rb kak', confidence: 0.82, grounded: true, sources: [], topics: ['ongkir'], sentiment: 'netral', needs_human: false, reason: '' }

beforeEach(() => {
  setDb(openDb(':memory:'))
  resetAiState()
  calls = []
  failDraft = false
  tgRequests = []
  tgFail = false
  config.publicUrl = 'https://cs.contoh.id'
  providers = [{ id: 'x', type: 'claude', label: 'Tiruan', model: 'm', enabled: true }]
  setConfigSource({ providers: () => providers, options: () => ({ temperature: 0.3, breakerMinutes: 5 }) })
  setProviderFactory(() => ({
    async complete(req) {
      calls.push(req)
      if (failDraft) throw new AiError('server', 'down')
      return { text: JSON.stringify(DRAFT), model: 'm' }
    }
  }))
  setAgentMode('persetujuan', 'tes')
})
afterEach(() => {
  setConfigSource()
  stopAgent()
})

let seq = 0
function seedContact(n = '628111') {
  return upsertContact({ id: `${n}@s.whatsapp.net`, lid: null, pn: `${n}@s.whatsapp.net`, phone: n, replyJid: `${n}@s.whatsapp.net` }, { name: 'Budi <VIP>' }).contact
}
const msg = (contactId, direction, sender, text, ts) => insertMessage({ contactId, waId: `W${++seq}`, direction, sender, type: 'conversation', text, ts })
const drafts = () => getDb().prepare('SELECT * FROM drafts ORDER BY id').all()
const examples = () => getDb().prepare('SELECT * FROM examples ORDER BY id').all()
const notifications = () => getDb().prepare('SELECT * FROM notifications ORDER BY id').all()
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms))

/** Pengirim tiruan pengganti sendText: mencatat pesan bot di DB seperti aslinya. */
function fakeSender({ fail = false } = {}) {
  const sent = []
  const send = async (contact, text, draftId) => {
    if (fail) throw new Error('socket tertutup')
    const row = insertMessage({ contactId: contact.id, waId: `B${++seq}`, direction: 'out', sender: 'bot', type: 'conversation', text, status: 'sent', draftId })
    sent.push({ contactId: contact.id, text, draftId })
    return { messageRowId: row.id }
  }
  return { send, sent }
}

test('decideAction: persetujuan → antrian (tidak pernah kirim sendiri); kontak human → tidak ada draf', () => {
  assert.equal(decideAction({ mode: 'persetujuan', contactStatus: 'agent' }).action, 'queue')
  assert.equal(decideAction({ mode: 'persetujuan', contactStatus: 'human' }).action, 'none')
  // sampling/draf bayangan tidak berlaku di persetujuan
  assert.equal(decideAction({ mode: 'persetujuan', contactStatus: 'agent', shadowEnabled: false, sampleRate: 0 }).action, 'queue')
  for (const a of ['none', 'shadow', 'queue', 'send']) {
    assert.equal(mayAutoSend('persetujuan', a), false)
    assert.equal(mayAutoSend('belajar', a), false)
  }
})

test('persetujuan: draf masuk antrian tanpa dikirim, notifikasi dashboard dicatat', async () => {
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Ongkir ke Bandung?', 1000)
  const id = await runForContact(k.id)
  await tick()
  const d = drafts()[0]
  assert.equal(d.id, id)
  assert.equal(d.kind, 'approval')
  assert.equal(d.status, 'menunggu')
  assert.equal(d.reply, DRAFT.reply)
  assert.equal(getDb().prepare(`SELECT COUNT(*) n FROM messages WHERE sender = 'bot'`).get().n, 0, 'tidak ada yang dikirim')
  assert.equal(getContact(k.id).pending_draft, 1)
  const p = getPendingDraft(k.id)
  assert.equal(p.confidence, 0.82)
  assert.equal(p.grounded, true)
  const n = notifications()
  assert.equal(n.length, 1)
  assert.equal(n[0].type, 'draft_pending')
  assert.equal(n[0].draft_id, id)
  // Telegram belum diatur: tidak ada permintaan keluar
  assert.equal(tgRequests.length, 0)
})

test('Kirim tanpa edit → disetujui; klik kedua ditolak (409); tidak jadi contoh', async () => {
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Ongkir ke Bandung?', 1000)
  const id = await runForContact(k.id)
  const { send, sent } = fakeSender()
  const r = await approveDraft(id, { send })
  assert.equal(r.edited, false)
  assert.equal(r.draft.status, 'disetujui')
  assert.equal(sent.length, 1)
  assert.equal(sent[0].text, DRAFT.reply)
  assert.equal(sent[0].draftId, id)
  const row = drafts()[0]
  assert.equal(row.final_reply, DRAFT.reply)
  assert.ok(row.sent_msg_id)
  assert.equal(getDb().prepare('SELECT draft_id FROM messages WHERE id = ?').get(row.sent_msg_id).draft_id, id)
  await assert.rejects(approveDraft(id, { send }), (e) => e.status === 409)
  assert.equal(sent.length, 1, 'tidak terkirim dua kali')
  assert.equal(examples().length, 0)
  assert.equal(getContact(k.id).pending_draft, 0)
})

test('Edit lalu kirim → diedit; versi editan jadi contoh (kecuali kontak dikecualikan)', async () => {
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Ongkir ke Bandung?', 1000)
  const id = await runForContact(k.id)
  const { send, sent } = fakeSender()
  const r = await approveDraft(id, { text: '  Ongkir ke Bandung Rp15rb ya kak, estimasi 2 hari 🙏 ', send })
  assert.equal(r.edited, true)
  assert.equal(r.draft.status, 'diedit')
  assert.equal(sent[0].text, 'Ongkir ke Bandung Rp15rb ya kak, estimasi 2 hari 🙏')
  const ex = examples()
  assert.equal(ex.length, 1)
  assert.equal(ex[0].source, 'edit')
  assert.equal(ex[0].question, 'Ongkir ke Bandung?')
  assert.equal(ex[0].answer, 'Ongkir ke Bandung Rp15rb ya kak, estimasi 2 hari 🙏')

  const k2 = seedContact('628222')
  setContactExcluded(k2.id, true)
  msg(k2.id, 'in', 'customer', 'Bisa COD?', 2000)
  const id2 = await runForContact(k2.id)
  await approveDraft(id2, { text: 'Bisa kak', send })
  assert.equal(examples().length, 1, 'kontak dikecualikan tidak menambah contoh')
})

test('Kirim gagal → kembali ke antrian dengan pesan error, bisa dicoba lagi', async () => {
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Halo?', 1000)
  const id = await runForContact(k.id)
  await assert.rejects(approveDraft(id, { send: fakeSender({ fail: true }).send }), (e) => e.status === 502)
  let d = drafts()[0]
  assert.equal(d.status, 'menunggu')
  assert.match(d.error, /socket tertutup/)
  const r = await approveDraft(id, { send: fakeSender().send })
  assert.equal(r.draft.status, 'disetujui')
  assert.equal(drafts()[0].error, null)
})

test('Tolak → ditolak dengan alasan, tidak ada yang dikirim', async () => {
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Bisa nego?', 1000)
  const id = await runForContact(k.id)
  const d = rejectDraft(id, { reason: 'Harga tidak bisa nego, jawab sendiri' })
  assert.equal(d.status, 'ditolak')
  assert.equal(d.reject_reason, 'Harga tidak bisa nego, jawab sendiri')
  const { send, sent } = fakeSender()
  await assert.rejects(approveDraft(id, { send }), (e) => e.status === 409)
  assert.equal(sent.length, 0)
  assert.throws(() => rejectDraft(id), (e) => e.status === 409)
  assert.throws(() => rejectDraft(9999), (e) => e.status === 404)
})

test('Draf tidak pernah kedaluwarsa karena waktu: tetap menunggu tanpa batas', async () => {
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Halo?', 1000)
  const id = await runForContact(k.id)
  // Mundurkan waktu pembuatan 30 hari.
  getDb().prepare('UPDATE drafts SET created_at = created_at - 30*86400 WHERE id = ?').run(id)
  startAgent()
  await tick(50)
  assert.equal(drafts()[0].status, 'menunggu')
  assert.equal(getDb().prepare(`SELECT COUNT(*) n FROM messages WHERE sender = 'bot'`).get().n, 0)
})

test('Pelanggan menulis lagi sebelum draf diproses → draf lama kedaluwarsa, draf baru dibuat', async () => {
  setDebounce(10)
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Ongkir ke Bandung?', 1000)
  const first = await runForContact(k.id)
  msg(k.id, 'in', 'customer', 'Sama ke Garut juga ya', 1100)
  onCustomerMessage(k.id)
  assert.equal(drafts()[0].status, 'kedaluwarsa')
  await tick(80)
  const all = drafts()
  assert.equal(all.length, 2)
  assert.equal(all[1].status, 'menunggu')
  assert.match(all[1].question, /Bandung\?\nSama ke Garut/)
  await assert.rejects(approveDraft(first, { send: fakeSender().send }), /kedaluwarsa/)
  setDebounce(5000)
})

test('Manusia membalas dari HP saat draf menunggu → didahului, balasannya jadi contoh', async () => {
  startAgent()
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Ongkir ke Bandung?', 1000)
  const id = await runForContact(k.id)
  const reply = msg(k.id, 'out', 'human_phone', 'Rp15rb kak', 1050)
  bus.emit('message:new', { contact: getContact(k.id), message: reply })
  const d = drafts()[0]
  assert.equal(d.status, 'didahului')
  assert.equal(d.human_reply, 'Rp15rb kak')
  const ex = examples()
  assert.equal(ex.length, 1)
  assert.equal(ex[0].source, 'live')
  assert.equal(ex[0].answer, 'Rp15rb kak')
  await assert.rejects(approveDraft(id, { send: fakeSender().send }), /didahului/)
})

test('Semua provider AI gagal → tidak kirim apa pun, kontak di-handover, notifikasi + Telegram', async () => {
  saveTelegramSettings({ token: TOKEN, chatIds: ['111222333'] })
  failDraft = true
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Barang saya <rusak> & belum sampai', 1000)
  await runForContact(k.id)
  await tick(50)
  assert.equal(drafts()[0].status, 'gagal')
  assert.equal(getContact(k.id).status, 'human')
  assert.equal(getDb().prepare(`SELECT COUNT(*) n FROM messages WHERE sender = 'bot'`).get().n, 0)
  const n = notifications().find((x) => x.type === 'ai_all_failed')
  assert.ok(n, 'notifikasi dashboard')
  assert.match(n.title, /AI gagal, perlu ditangani manusia/)
  const sent = tgRequests.filter((r) => r.method === 'sendMessage')
  assert.equal(sent.length, 1)
  assert.equal(sent[0].body.parse_mode, 'HTML')
  assert.match(sent[0].body.text, /Barang saya &lt;rusak&gt; &amp; belum sampai/)
  assert.match(sent[0].body.text, /Budi &lt;VIP&gt;/)
  assert.match(sent[0].body.text, /https:\/\/cs\.contoh\.id\/inbox\//)
  // Kontak human: pesan berikutnya tidak dibuatkan draf.
  failDraft = false
  msg(k.id, 'in', 'customer', 'Halo?', 1100)
  assert.equal(await runForContact(k.id), null)
})

test('Telegram: draf menunggu terkirim (HTML ter-escape) dan dicatat; jenis dimatikan → tidak terkirim; error tidak melempar', async () => {
  saveTelegramSettings({ token: TOKEN, chatIds: '111222333, -100555' })
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Harga <paket> A?', 1000)
  const id = await runForContact(k.id)
  await tick(80)
  const sent = tgRequests.filter((r) => r.method === 'sendMessage')
  assert.equal(sent.length, 2, 'ke dua chat ID')
  assert.deepEqual(sent.map((s) => s.body.chat_id).sort(), ['-100555', '111222333'])
  assert.match(sent[0].body.text, /Draf baru menunggu persetujuan/)
  assert.match(sent[0].body.text, /Harga &lt;paket&gt; A\?/)
  assert.ok(drafts()[0].telegram_at)
  assert.ok(getPendingDraft(k.id).telegram_at)
  await approveDraft(id, { send: fakeSender().send })

  tgRequests = []
  saveTelegramSettings({ types: { draft: false } })
  const k2 = seedContact('628333')
  msg(k2.id, 'in', 'customer', 'Halo?', 2000)
  await runForContact(k2.id)
  await tick(50)
  assert.equal(tgRequests.length, 0)

  saveTelegramSettings({ types: { draft: true } })
  tgFail = true
  const k3 = seedContact('628444')
  msg(k3.id, 'in', 'customer', 'Halo lagi?', 3000)
  await runForContact(k3.id)
  await tick(50)
  assert.equal(drafts().at(-1).status, 'menunggu', 'gagal Telegram tidak mengganggu alur')
  assert.equal(drafts().at(-1).telegram_at, null)
})

test('Pengingat: setelah X menit, diulang tiap X menit, maksimal N kali; draf tetap menunggu', async () => {
  saveTelegramSettings({ token: TOKEN, chatIds: ['111222333'], reminder: { afterMin: 10, everyMin: 10, max: 2 } })
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Halo?', 1000)
  const id = await runForContact(k.id)
  await tick(50)
  tgRequests = []
  assert.equal(await sweepReminders(), 0, 'belum 10 menit')
  getDb().prepare('UPDATE drafts SET created_at = created_at - 11*60 WHERE id = ?').run(id)
  assert.equal(await sweepReminders(), 1)
  assert.match(tgRequests[0].body.text, /Pengingat \(1\/2\)/)
  assert.equal(await sweepReminders(), 0, 'belum 10 menit sejak pengingat pertama')
  getDb().prepare('UPDATE drafts SET reminded_at = reminded_at - 11*60 WHERE id = ?').run(id)
  assert.equal(await sweepReminders(), 1)
  getDb().prepare('UPDATE drafts SET reminded_at = reminded_at - 60*60 WHERE id = ?').run(id)
  assert.equal(await sweepReminders(), 0, 'maksimal 2 kali')
  assert.equal(drafts()[0].status, 'menunggu')
  assert.equal(notifications().filter((n) => n.type === 'draft_reminder').length, 0, 'pengingat hanya ke Telegram')
})

test('Pengaturan Telegram: token tersamar, validasi, deteksi chat ID dari getUpdates', async () => {
  assert.throws(() => saveTelegramSettings({ token: 'ngawur' }), /Format bot token/)
  assert.throws(() => normalizeChatIds('abc'), /Chat ID tidak valid/)
  const s = saveTelegramSettings({ token: TOKEN, chatIds: ['111222333', '111222333', '@kanal_toko'] })
  assert.equal(s.token, undefined)
  assert.equal(s.hasToken, true)
  assert.ok(!JSON.stringify(telegramSettingsForClient()).includes(TOKEN))
  assert.deepEqual(s.chatIds, ['111222333', '@kanal_toko'])
  // token kosong = pertahankan yang lama
  assert.equal(saveTelegramSettings({ token: '' }).hasToken, true)
  const r = await detectChatIds()
  assert.equal(r.bot.username, 'toko_bot')
  assert.deepEqual(r.chats.map((c) => c.id), ['111222333', '-100555'])
  assert.equal(r.chats[1].name, 'Tim CS')
  assert.equal(esc('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;')
})

test('Statistik persetujuan & saran naik level (sekali per kejadian, tidak naik otomatis)', async () => {
  saveReadinessThresholds({ approvalWindow: 5, minApprovalRate: 80 })
  const { send } = fakeSender()
  for (let i = 0; i < 5; i++) {
    const k = seedContact(`62890${i}`)
    msg(k.id, 'in', 'customer', `Tanya ${i}`, 1000 + i)
    const id = await runForContact(k.id)
    if (i === 0) await approveDraft(id, { text: 'Versi edit', send })
    else await approveDraft(id, { send })
  }
  const st = approvalStats(5)
  assert.equal(st.count, 5)
  assert.equal(st.rate, 80)
  assert.equal(st.edited, 1)
  const r = readinessStats()
  assert.equal(r.persetujuan.ready, true)
  assert.deepEqual(r.suggestion, { to: 'otomatis', available: true })

  setReadinessSource(readinessStats)
  assert.equal(await checkLevelSuggestion(), 'persetujuan->otomatis')
  assert.equal(await checkLevelSuggestion(), null, 'tidak diulang')
  assert.equal(notifications().filter((n) => n.type === 'level_suggestion').length, 1)
  assert.equal(getAgentMode(), 'persetujuan', 'mode tidak naik otomatis')
  const list = listNotifications()
  assert.ok(list.unread >= 1)
})

test('setAgentMode: persetujuan/otomatis butuh provider AI; turun ke belajar selalu boleh', () => {
  assert.equal(setAgentMode('belajar').changed, true)
  providers = []
  assert.throws(() => setAgentMode('persetujuan'), (e) => e.status === 409 && /provider AI/.test(e.message))
  providers = [{ id: 'x', type: 'claude', label: 'Tiruan', model: 'm', enabled: true }]
  assert.equal(setAgentMode('persetujuan').changed, true)
  assert.equal(setAgentMode('otomatis').changed, true)
  providers = []
  assert.throws(() => setAgentMode('persetujuan'), /provider AI/)
  assert.equal(setAgentMode('belajar').changed, true)
})
