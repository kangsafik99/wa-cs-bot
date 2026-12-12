// Tes fase 7: anti-spam & limit, daftar blokir/whitelist, limit balasan otomatis harian,
// hot lead (kata kunci + skor AI), jam operasional, dan urutan di router.
import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { openDb, setDb, getDb } from '../src/db/index.js'
import { upsertContact, insertMessage, getContact, listChats, getStats } from '../src/db/repo.js'
import { config } from '../src/config.js'
import { runForContact, setAgentTransport, stopAgent, pendingConversation } from '../src/core/agent/modes.js'
import { setAgentMode } from '../src/core/learning/settings.js'
import { setProviderFactory, setConfigSource, resetAiState } from '../src/core/ai/index.js'
import { normalizePhone, normalizePhones, saveLimits, getLimits, isBlocked, isWhitelisted, exceedsPerMinute, autoLimitReached } from '../src/core/ratelimit.js'
import { saveLeadSettings, markHotLead, clearHotLead, detectLeadKeyword, applyLeadScore } from '../src/core/leads.js'
import { isOpen, needsHoursNotice, saveHours, getHours, DEFAULT_HOURS } from '../src/core/hours.js'
import { validateDraft, normalizeDraft } from '../src/core/agent/draft.js'
import { handleMessage, handleHours } from '../src/core/router.js'
import { saveMenuSettings } from '../src/core/menu.js'
import { setTypingDelay } from '../src/wa/send.js'

const GOOD = { reply: 'Ongkir ke Bandung Rp15rb kak', confidence: 0.9, grounded: true, sources: [], topics: ['ongkir'], sentiment: 'netral', needs_human: false, reason: '' }
let nextDraft
let calls

beforeEach(() => {
  setDb(openDb(':memory:'))
  resetAiState()
  config.publicUrl = 'https://cs.contoh.id'
  nextDraft = { ...GOOD }
  calls = 0
  setTypingDelay(0, 0)
  setConfigSource({
    providers: () => [{ id: 'x', type: 'claude', label: 'Tiruan', model: 'm', enabled: true }],
    options: () => ({ temperature: 0.3, breakerMinutes: 5 })
  })
  setProviderFactory(() => ({
    async complete() {
      calls++
      return { text: JSON.stringify(nextDraft), model: 'm' }
    }
  }))
  setAgentMode('otomatis', 'tes')
})
afterEach(() => {
  setConfigSource()
  stopAgent()
  setAgentTransport({ isReady: () => false, send: async () => { throw new Error('tidak ada WA') } })
})

let seq = 0
const seedContact = (n = '628111', name = 'Budi') =>
  upsertContact({ id: `${n}@s.whatsapp.net`, lid: null, pn: `${n}@s.whatsapp.net`, phone: n, replyJid: `${n}@s.whatsapp.net` }, { name }).contact
const msg = (contactId, direction, sender, text, ts = Math.floor(Date.now() / 1000)) =>
  insertMessage({ contactId, waId: `W${++seq}`, direction, sender, type: 'conversation', text, ts })
const drafts = () => getDb().prepare('SELECT * FROM drafts ORDER BY id').all()
const notifications = () => getDb().prepare('SELECT * FROM notifications ORDER BY id').all()
const messages = () => getDb().prepare('SELECT * FROM messages ORDER BY id').all()
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms))

function transport() {
  const sent = []
  setAgentTransport({
    isReady: () => true,
    send: async (contact, text, draftId) => {
      const row = insertMessage({ contactId: contact.id, waId: `B${++seq}`, direction: 'out', sender: 'bot', type: 'conversation', text, status: 'sent', draftId })
      sent.push({ contactId: contact.id, text, draftId })
      return { messageRowId: row.id }
    }
  })
  return sent
}

function fakeWa() {
  const sent = []
  return {
    sent,
    sock: {
      user: { id: '628999@s.whatsapp.net' },
      sendPresenceUpdate: async () => {},
      sendMessage: async (jid, c) => {
        sent.push({ jid, text: c.text })
        return { key: {} }
      }
    }
  }
}
const incoming = (wa, phone, text, name = 'Sari') => {
  const pn = `${phone}@s.whatsapp.net`
  return handleMessage(wa, {
    msg: { key: { remoteJid: pn, fromMe: false, id: `IN${++seq}` }, pushName: name, messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: text } },
    type: 'notify',
    direction: 'inbound',
    identity: { id: pn, lid: null, pn, phone, replyJid: pn },
    content: { type: 'text', text, isChat: true }
  })
}

// ---------- nomor & pengaturan limit ----------
test('normalizePhone/normalizePhones: 08xx → 628xx, buang duplikat & isian rusak', () => {
  assert.equal(normalizePhone('0812-3456-789'), '628123456789')
  assert.equal(normalizePhone('+62 812 3456 789'), '628123456789')
  assert.deepEqual(normalizePhones('0812345678, +62812345678\n12\n6281999999'), ['62812345678', '6281999999'])
})

test('saveLimits: default, validasi, daftar nomor', () => {
  assert.deepEqual(getLimits(), { perMinute: 15, autoPerDay: 20, blocklist: [], whitelist: [] })
  const s = saveLimits({ perMinute: 5, blocklist: '08123456789', whitelist: ['628777777'] })
  assert.equal(s.perMinute, 5)
  assert.equal(s.autoPerDay, 20)
  assert.ok(isBlocked('628123456789', s))
  assert.ok(isWhitelisted('628777777', s))
  assert.throws(() => saveLimits({ perMinute: 0 }), (e) => e.status === 400)
  assert.throws(() => saveLimits({ autoPerDay: -1 }), (e) => e.status === 400)
})

// ---------- router: blokir, spam, whitelist ----------
test('router: nomor diblokir → pesan dibuang, tidak disimpan, agen diam', async () => {
  const wa = fakeWa()
  saveLimits({ blocklist: ['6281234567'] })
  await incoming(wa, '6281234567', 'Halo')
  assert.equal(messages().length, 0)
  assert.equal(getDb().prepare('SELECT COUNT(*) n FROM contacts').get().n, 0)
  assert.equal(calls, 0)
})

test('router: lewat limit per menit → pesan tetap disimpan (spam), agen & notifikasi diam', async () => {
  saveLimits({ perMinute: 3 })
  saveLeadSettings({ keywords: ['harga'] })
  const wa = fakeWa()
  for (let i = 0; i < 3; i++) await incoming(wa, '6281111111', `halo ${i}`)
  await incoming(wa, '6281111111', 'harga berapa?') // ke-4: spam
  const rows = messages()
  assert.equal(rows.length, 4, 'semua pesan tersimpan & tampil di dashboard')
  assert.deepEqual(rows.map((m) => m.ignored), [null, null, null, 'spam'])
  const c = getDb().prepare('SELECT * FROM contacts').get()
  assert.equal(c.hot_lead, 0, 'pesan spam tidak memicu hot lead')
  assert.equal(notifications().length, 0)
  // agen tidak memakai pesan spam sebagai pertanyaan
  assert.equal(pendingConversation(c.id).question, 'halo 0\nhalo 1\nhalo 2')
})

test('router: whitelist bebas limit per menit', async () => {
  saveLimits({ perMinute: 2, whitelist: ['6282222222'] })
  const wa = fakeWa()
  for (let i = 0; i < 5; i++) await incoming(wa, '6282222222', `pesan ${i}`)
  assert.ok(messages().every((m) => !m.ignored))
})

test('exceedsPerMinute: pesan lebih dari 60 detik lalu tidak dihitung', () => {
  const k = seedContact('6283333333')
  const s = { ...getLimits(), perMinute: 2 }
  const t = Math.floor(Date.now() / 1000)
  getDb().prepare(`INSERT INTO messages(contact_id, wa_id, direction, sender, text, ts, created_at) VALUES(?, 'old1', 'in', 'customer', 'a', ?, ?)`).run(k.id, t - 120, t - 120)
  getDb().prepare(`INSERT INTO messages(contact_id, wa_id, direction, sender, text, ts, created_at) VALUES(?, 'old2', 'in', 'customer', 'b', ?, ?)`).run(k.id, t - 90, t - 90)
  assert.equal(exceedsPerMinute(k, { s }), false)
  msg(k.id, 'in', 'customer', 'c')
  msg(k.id, 'in', 'customer', 'd')
  assert.equal(exceedsPerMinute(k, { s }), true)
})

// ---------- limit balasan otomatis harian ----------
test('otomatis: lewat limit harian → draf masuk antrian dengan alasan; whitelist bebas', async () => {
  saveLimits({ autoPerDay: 2 })
  const sent = transport()
  const k = seedContact('6284444444')
  for (let i = 0; i < 3; i++) {
    msg(k.id, 'in', 'customer', `Ongkir ${i}?`)
    await runForContact(k.id)
  }
  assert.equal(sent.length, 2)
  const d = drafts().at(-1)
  assert.equal(d.status, 'menunggu')
  assert.match(d.guard_reason, /Limit balasan otomatis harian \(2\) tercapai/)
  assert.equal(notifications().filter((n) => n.type === 'draft_pending').length, 1)
  assert.equal(autoLimitReached(getContact(k.id)), true)

  saveLimits({ whitelist: ['6284444444'] })
  msg(k.id, 'in', 'customer', 'Ongkir lagi?')
  await runForContact(k.id)
  assert.equal(sent.length, 3, 'whitelist bebas limit harian')
})

test('otomatis: limit harian 0 → tidak ada balasan otomatis sama sekali', async () => {
  saveLimits({ autoPerDay: 0 })
  const sent = transport()
  const k = seedContact('6285555555')
  msg(k.id, 'in', 'customer', 'Ongkir?')
  await runForContact(k.id)
  assert.equal(sent.length, 0)
  assert.equal(drafts()[0].status, 'menunggu')
})

// ---------- hot lead ----------
test('validateDraft/normalizeDraft: lead_score lunak (tidak ada → null, dibatasi 0–100)', () => {
  assert.equal(validateDraft(GOOD), null)
  assert.equal(normalizeDraft(GOOD).lead_score, null)
  assert.equal(normalizeDraft({ ...GOOD, lead_score: 85.4 }).lead_score, 85)
  assert.equal(normalizeDraft({ ...GOOD, lead_score: 300 }).lead_score, 100)
  assert.equal(normalizeDraft({ ...GOOD, lead_score: 'x' }).lead_score, null)
})

test('hot lead: kata kunci menandai sekali, notifikasi sekali, muncul di antrian hot', async () => {
  const k = seedContact('6286666666')
  assert.equal(detectLeadKeyword(k.id, 'halo kak'), null)
  assert.equal(detectLeadKeyword(k.id, 'Cara bayar gimana kak?'), 'cara bayar')
  assert.equal(detectLeadKeyword(k.id, 'harga berapa?'), 'harga')
  await tick()
  const c = getContact(k.id)
  assert.equal(c.hot_lead, 1)
  assert.match(c.lead_reason, /"cara bayar"/)
  assert.equal(notifications().filter((n) => n.type === 'hot_lead').length, 1)
  assert.equal(listChats({ queue: 'hot' }).length, 1)
  assert.equal(getStats().leads, 1)
  clearHotLead(k.id)
  assert.equal(getContact(k.id).hot_lead, 0)
  assert.equal(listChats({ queue: 'hot' }).length, 0)
  // admin menandai manual tanpa notifikasi
  assert.equal(markHotLead(k.id, { reason: 'Ditandai admin', notifyAdmin: false }), true)
  assert.equal(markHotLead(k.id, { reason: 'lagi' }), false)
  assert.equal(notifications().filter((n) => n.type === 'hot_lead').length, 1)
})

test('hot lead: deteksi bisa dimatikan; kata kunci bisa diatur', () => {
  const k = seedContact('6287777777')
  saveLeadSettings({ enabled: false })
  assert.equal(detectLeadKeyword(k.id, 'harga?'), null)
  saveLeadSettings({ enabled: true, keywords: 'dp, cicilan' })
  assert.equal(detectLeadKeyword(k.id, 'harga?'), null)
  assert.equal(detectLeadKeyword(k.id, 'bisa DP dulu?'), 'dp')
  assert.throws(() => saveLeadSettings({ minScore: 0 }), (e) => e.status === 400)
})

test('hot lead: skor AI dari draf disimpan; ≥ ambang menandai hot lead', async () => {
  const k = seedContact('6288888888')
  assert.equal(applyLeadScore(k.id, 40), false)
  assert.equal(getContact(k.id).lead_score, 40)
  assert.equal(getContact(k.id).hot_lead, 0)

  // lewat draf (mode Belajar pun ikut menilai)
  setAgentMode('belajar', 'tes')
  nextDraft = { ...GOOD, lead_score: 82 }
  msg(k.id, 'in', 'customer', 'Saya ambil 2, kirim ke Bandung')
  await runForContact(k.id)
  await tick()
  const c = getContact(k.id)
  assert.equal(c.lead_score, 82)
  assert.equal(c.hot_lead, 1)
  assert.match(c.lead_reason, /Skor AI 82/)
  assert.equal(notifications().filter((n) => n.type === 'hot_lead').length, 1)
})

test('hot lead + aturan "hot lead selalu butuh persetujuan": skor AI dihitung sebelum aturan dicek', async () => {
  const { saveGuardrails } = await import('../src/core/agent/guardrails.js')
  saveGuardrails({ hotLeadApproval: true })
  const sent = transport()
  const k = seedContact('6289999999')
  nextDraft = { ...GOOD, lead_score: 90 }
  msg(k.id, 'in', 'customer', 'Saya ambil 2 ya')
  await runForContact(k.id)
  assert.equal(sent.length, 0)
  assert.equal(drafts()[0].status, 'menunggu')
  assert.match(drafts()[0].guard_reason, /[Hh]ot lead/)
})

// ---------- jam operasional ----------
const at = (iso) => new Date(iso)
const HOURS = {
  ...DEFAULT_HOURS,
  enabled: true,
  days: { ...DEFAULT_HOURS.days, 5: { open: '20:00', close: '02:00' } } // Jumat malam lewat tengah malam
}

test('isOpen: hari & jam kerja di zona waktu bisnis, termasuk lewat tengah malam', () => {
  // 2026-12-14 = Senin
  assert.equal(isOpen(at('2026-12-14T09:00:00+07:00'), HOURS), true)
  assert.equal(isOpen(at('2026-12-14T07:59:00+07:00'), HOURS), false)
  assert.equal(isOpen(at('2026-12-14T17:00:00+07:00'), HOURS), false)
  // UTC 02:00 = 09:00 WIB → buka
  assert.equal(isOpen(at('2026-12-14T02:00:00Z'), HOURS), true)
  // Minggu tutup
  assert.equal(isOpen(at('2026-12-13T10:00:00+07:00'), HOURS), false)
  // Jumat 20:00–02:00 → Sabtu 01:30 masih buka, Sabtu 02:30 belum buka
  assert.equal(isOpen(at('2026-12-18T23:00:00+07:00'), HOURS), true)
  assert.equal(isOpen(at('2026-12-19T01:30:00+07:00'), HOURS), true)
  assert.equal(isOpen(at('2026-12-19T02:30:00+07:00'), HOURS), false)
  // nonaktif = selalu buka
  assert.equal(isOpen(at('2026-12-13T03:00:00+07:00'), { ...HOURS, enabled: false }), true)
})

test('needsHoursNotice: sekali per periode tutup', () => {
  const sec = (iso) => Math.floor(at(iso).getTime() / 1000)
  const s = { ...HOURS, days: DEFAULT_HOURS.days }
  // Senin 20:00 tutup, belum pernah → kirim
  assert.equal(needsHoursNotice({ lastNoticeAt: null, nowSec: sec('2026-12-14T20:00:00+07:00'), s }), true)
  // sudah dikirim 20:00, sekarang 23:00 (masih periode yang sama) → tidak
  assert.equal(needsHoursNotice({ lastNoticeAt: sec('2026-12-14T20:00:00+07:00'), nowSec: sec('2026-12-14T23:00:00+07:00'), s }), false)
  // besok pagi 07:00 masih periode tutup yang sama → tidak
  assert.equal(needsHoursNotice({ lastNoticeAt: sec('2026-12-14T20:00:00+07:00'), nowSec: sec('2026-12-15T07:00:00+07:00'), s }), false)
  // Selasa malam (sempat buka di antaranya) → kirim lagi
  assert.equal(needsHoursNotice({ lastNoticeAt: sec('2026-12-14T20:00:00+07:00'), nowSec: sec('2026-12-15T19:00:00+07:00'), s }), true)
  // sedang buka → tidak perlu
  assert.equal(needsHoursNotice({ lastNoticeAt: null, nowSec: sec('2026-12-15T10:00:00+07:00'), s }), false)
})

test('saveHours: validasi', () => {
  assert.equal(getHours().enabled, false)
  assert.throws(() => saveHours({ days: { 1: { open: '8:00', close: '17:00' } } }), (e) => e.status === 400)
  assert.throws(() => saveHours({ timezone: 'Mars/Olympus' }), (e) => e.status === 400)
  assert.throws(() => saveHours({ enabled: true, days: {} }), (e) => e.status === 400)
  const s = saveHours({ enabled: true, days: { 1: { open: '09:00', close: '18:00' } }, message: 'Kami tutup' })
  assert.equal(s.enabled, true)
  assert.equal(s.days['1'].open, '09:00')
  assert.equal(s.days['0'], null)
})

test('handleHours: di luar jam kerja → pesan sekali, agen diam, chat tetap "Perlu dibalas"', async () => {
  const wa = fakeWa()
  const k = seedContact('6281212121')
  const s = { ...HOURS, days: DEFAULT_HOURS.days, message: 'Kami sedang tutup kak' }
  const sec = (iso) => Math.floor(at(iso).getTime() / 1000)
  msg(k.id, 'in', 'customer', 'Halo malam')
  assert.equal(await handleHours(wa, getContact(k.id), { nowSec: sec('2026-12-14T21:00:00+07:00'), settings: s }), true)
  assert.equal(wa.sent.length, 1)
  assert.equal(wa.sent[0].text, 'Kami sedang tutup kak')
  msg(k.id, 'in', 'customer', 'Halo lagi')
  assert.equal(await handleHours(wa, getContact(k.id), { nowSec: sec('2026-12-14T22:00:00+07:00'), settings: s }), true)
  assert.equal(wa.sent.length, 1, 'tidak dikirim dua kali dalam satu periode')
  const c = getContact(k.id)
  assert.equal(c.last_direction, 'in')
  assert.ok(c.waiting_since)
  assert.equal(listChats({ queue: 'perlu_dibalas' }).length, 1)
  // pesan jam kerja tidak memutus blok pertanyaan pelanggan
  assert.equal(pendingConversation(k.id).question, 'Halo malam\nHalo lagi')
  // jam buka → agen jalan
  assert.equal(await handleHours(wa, getContact(k.id), { nowSec: sec('2026-12-15T09:00:00+07:00'), settings: s }), false)
})

test('router: di luar jam kerja agen tidak membuat draf; menu tetap jalan sebelum jam kerja', async () => {
  // Tutup setiap hari (hanya buka 1 menit pada hari yang bukan hari ini).
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', weekday: 'short' }).format(new Date()))
  const other = (day + 3) % 7
  saveHours({ enabled: true, days: { [other]: { open: '10:00', close: '11:00' } }, message: 'Di luar jam kerja kak' })
  saveMenuSettings({ enabled: true, items: [{ label: 'Jam buka', action: 'reply', reply: 'Buka 10–11' }] })
  const sent = transport()
  const wa = fakeWa()
  await incoming(wa, '6281313131', 'menu')
  assert.equal(wa.sent.length, 1)
  assert.match(wa.sent[0].text, /1\. Jam buka/)
  await incoming(wa, '6281313131', 'Ongkir ke Bandung?')
  await tick(50)
  assert.equal(wa.sent.length, 2)
  assert.equal(wa.sent[1].text, 'Di luar jam kerja kak')
  await incoming(wa, '6281313131', 'Halo?')
  await tick(50)
  assert.equal(wa.sent.length, 2)
  assert.equal(calls, 0)
  assert.equal(drafts().length, 0)
  assert.equal(sent.length, 0)
  const rows = messages().filter((m) => m.ignored === 'hours')
  assert.equal(rows.length, 1)
})

test('router: hot lead tetap terdeteksi untuk kontak berstatus human (notifikasi saja)', async () => {
  const wa = fakeWa()
  const k = seedContact('6281414141')
  const { handoverContact } = await import('../src/core/handover.js')
  handoverContact(k.id, { reason: 'tes', notify: false })
  await incoming(wa, '6281414141', 'Kirim nomor rekening ya kak')
  await tick()
  assert.equal(getContact(k.id).hot_lead, 1)
  assert.equal(wa.sent.length, 0)
  assert.equal(calls, 0)
})

// ---------- regresi: pesan pelanggan saat bot "sedang mengetik" ----------
test('pesan pelanggan yang masuk selama jeda mengetik tetap dibuatkan draf/balasan', async () => {
  const { sendText } = await import('../src/wa/send.js')
  setTypingDelay(80, 80)
  const wa = fakeWa()
  setAgentTransport({ isReady: () => true, send: (contact, text, draftId) => sendText(wa.sock, contact, text, { sender: 'bot', draftId }) })
  const k = seedContact('6281515151')
  msg(k.id, 'in', 'customer', 'Ongkir ke Bandung?')
  const p1 = runForContact(k.id)
  await tick(40) // bot sedang "mengetik"
  msg(k.id, 'in', 'customer', 'Kalau ke Bogor?')
  const p2 = runForContact(k.id)
  await Promise.all([p1, p2])
  assert.equal(wa.sent.length, 2, 'pertanyaan kedua tidak boleh dianggap sudah dibalas')
  assert.deepEqual(drafts().map((d) => d.question), ['Ongkir ke Bandung?', 'Kalau ke Bogor?'])
})
