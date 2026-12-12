// Tes fase 6: aturan pengecualian, mode Otomatis, 👍/👎, handover, menu CS angka.
// Prinsip yang dijaga: agen tidak pernah melewati aturan pengecualian di mode Otomatis,
// dan tidak pernah membalas kontak berstatus human.
import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { openDb, setDb, getDb } from '../src/db/index.js'
import { upsertContact, insertMessage, getContact } from '../src/db/repo.js'
import { config } from '../src/config.js'
import { decideAction, mayAutoSend, runForContact, setAgentTransport, stopAgent } from '../src/core/agent/modes.js'
import { checkGuardrails, saveGuardrails, getGuardrails, DEFAULT_GUARDRAILS, matchTopic, customerAskedForHuman } from '../src/core/agent/guardrails.js'
import { rateDraft, thumbsStats, approveDraft } from '../src/core/agent/approval.js'
import { readinessStats } from '../src/core/agent/scoring.js'
import { setAgentMode, saveReadinessThresholds } from '../src/core/learning/settings.js'
import { setContactExcluded } from '../src/core/learning/examples.js'
import { setProviderFactory, setConfigSource, resetAiState } from '../src/core/ai/index.js'
import { AiError } from '../src/core/ai/errors.js'
import { findKeyword, normalizeKeywords } from '../src/core/keywords.js'
import { handoverContact, returnToAgent, sweepAutoReturn, saveHandoverSettings, detectHandoverKeyword } from '../src/core/handover.js'
import { matchMenu, renderMenu, saveMenuSettings, getMenuSettings, DEFAULT_MENU } from '../src/core/menu.js'
import { handleMessage } from '../src/core/router.js'
import { setTypingDelay } from '../src/wa/send.js'

const GOOD = { reply: 'Ongkir ke Bandung Rp15rb kak', confidence: 0.9, grounded: true, sources: [], topics: ['ongkir'], sentiment: 'netral', needs_human: false, reason: '' }
let nextDraft
let failDraft
let calls

beforeEach(() => {
  setDb(openDb(':memory:'))
  resetAiState()
  config.publicUrl = 'https://cs.contoh.id'
  nextDraft = { ...GOOD }
  failDraft = false
  calls = 0
  setTypingDelay(0, 0)
  setConfigSource({
    providers: () => [{ id: 'x', type: 'claude', label: 'Tiruan', model: 'm', enabled: true }],
    options: () => ({ temperature: 0.3, breakerMinutes: 5 })
  })
  setProviderFactory(() => ({
    async complete() {
      calls++
      if (failDraft) throw new AiError('server', 'down')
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
const botMessages = () => getDb().prepare(`SELECT * FROM messages WHERE sender = 'bot' ORDER BY id`).all()
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms))

function transport({ ready = true, fail = false } = {}) {
  const sent = []
  setAgentTransport({
    isReady: () => ready,
    send: async (contact, text, draftId) => {
      if (fail) throw new Error('socket tertutup')
      const row = insertMessage({ contactId: contact.id, waId: `B${++seq}`, direction: 'out', sender: 'bot', type: 'conversation', text, status: 'sent', draftId })
      sent.push({ contactId: contact.id, text, draftId })
      return { messageRowId: row.id }
    }
  })
  return sent
}

// ---------- kata kunci & aturan pengecualian (murni) ----------
test('findKeyword: kata utuh, tanpa beda huruf, frasa', () => {
  assert.equal(findKeyword('Saya mau REFUND dong', ['refund']), 'refund')
  assert.equal(findKeyword('refund!', ['refund']), 'refund')
  assert.equal(findKeyword('administrasi', ['admin']), null)
  assert.equal(findKeyword('mau ke admin?', ['admin']), 'admin')
  assert.equal(findKeyword('tolong   hubungi\nCS', ['hubungi cs']), 'hubungi cs')
  assert.equal(findKeyword('nego dikit bisa?', ['nego']), 'nego')
  assert.equal(findKeyword('negosiasi', ['nego']), null)
  assert.deepEqual(normalizeKeywords(' Refund, refund\nKomplain ,, '), ['refund', 'komplain'])
})

test('checkGuardrails: draf bersih lolos', () => {
  assert.deepEqual(checkGuardrails({ draft: GOOD, message: 'ongkir ke bandung?' }), { ok: true, reasons: [] })
})

test('checkGuardrails: setiap aturan menahan draf dengan alasannya', () => {
  const cases = [
    [{ grounded: false }, 'ongkir?', /knowledge/],
    [{ needs_human: true, reason: 'situasi rumit' }, 'ongkir?', /minta manusia: situasi rumit/],
    [{ confidence: 0.74 }, 'ongkir?', /0,74 di bawah ambang 0,75/],
    [{ confidence: 'x' }, 'ongkir?', /Keyakinan/],
    [{}, 'saya kecewa banget', /terlarang: "kecewa"/],
    [{ topics: ['Pengembalian Dana'] }, 'bisa dikembalikan?', /Tema sensitif: pengembalian dana/],
    [{ topics: ['komplain pengiriman'] }, 'paket belum sampai', /Tema sensitif: komplain/],
    [{ sentiment: 'negatif' }, 'lama banget', /negatif/],
    [{ reply: '  ' }, 'ongkir?', /kosong/]
  ]
  for (const [patch, message, re] of cases) {
    const r = checkGuardrails({ draft: { ...GOOD, ...patch }, message })
    assert.equal(r.ok, false, JSON.stringify(patch))
    assert.ok(r.reasons.some((x) => re.test(x)), `${JSON.stringify(patch)} → ${r.reasons}`)
  }
  // Hot lead hanya jika opsinya aktif (default nonaktif).
  assert.equal(checkGuardrails({ draft: GOOD, message: 'x', isHotLead: true }).ok, true)
  assert.equal(checkGuardrails({ draft: GOOD, message: 'x', isHotLead: true, settings: { ...DEFAULT_GUARDRAILS, hotLeadApproval: true } }).ok, false)
  // Aturan bisa dimatikan
  const off = { ...DEFAULT_GUARDRAILS, requireGrounded: false, negativeSentiment: false, keywords: [], minConfidence: 0.5 }
  assert.equal(checkGuardrails({ draft: { ...GOOD, grounded: false, sentiment: 'negatif', confidence: 0.6 }, message: 'kecewa', settings: off }).ok, true)
})

test('matchTopic & customerAskedForHuman', () => {
  assert.equal(matchTopic(['harga'], ['negosiasi harga']), null)
  assert.equal(matchTopic(['negosiasi harga paket'], ['negosiasi harga']), 'negosiasi harga')
  assert.equal(customerAskedForHuman({ needs_human: true, reason: 'pelanggan minta manusia' }), true)
  assert.equal(customerAskedForHuman({ needs_human: true, reason: 'Pelanggan ingin bicara dengan CS' }), true)
  assert.equal(customerAskedForHuman({ needs_human: true, reason: 'komplain serius' }), false)
  assert.equal(customerAskedForHuman({ needs_human: false, reason: 'pelanggan minta manusia' }), false)
})

test('saveGuardrails: validasi + normalisasi', () => {
  assert.throws(() => saveGuardrails({ minConfidence: 2 }), /0–1/)
  const s = saveGuardrails({ minConfidence: 0.8, keywords: 'Retur, BATAL', negativeSentiment: false })
  assert.equal(s.minConfidence, 0.8)
  assert.deepEqual(s.keywords, ['retur', 'batal'])
  assert.equal(getGuardrails().negativeSentiment, false)
  assert.deepEqual(getGuardrails().topics, DEFAULT_GUARDRAILS.topics)
})

// ---------- mode Otomatis ----------
test('decideAction: otomatis → send; kontak human → tidak ada apa pun', () => {
  assert.equal(decideAction({ mode: 'otomatis', contactStatus: 'agent' }).action, 'send')
  assert.equal(decideAction({ mode: 'otomatis', contactStatus: 'human' }).action, 'none')
  assert.equal(mayAutoSend('otomatis', 'send'), true)
  assert.equal(mayAutoSend('persetujuan', 'send'), false)
})

test('otomatis: draf lolos aturan → terkirim sendiri, status otomatis, tanpa notifikasi antrian', async () => {
  const sent = transport()
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Ongkir ke Bandung?')
  const id = await runForContact(k.id)
  const d = drafts()[0]
  assert.equal(d.id, id)
  assert.equal(d.status, 'otomatis')
  assert.equal(d.final_reply, GOOD.reply)
  assert.equal(d.decided_by, 'agen')
  assert.equal(sent.length, 1)
  assert.equal(sent[0].draftId, id)
  assert.equal(d.sent_msg_id, botMessages()[0].id)
  assert.equal(notifications().length, 0)
  assert.equal(getContact(k.id).pending_draft, 0)
})

test('otomatis: draf kena aturan TIDAK dikirim, masuk antrian dengan alasan + notifikasi', async () => {
  const sent = transport()
  const k = seedContact()
  nextDraft = { ...GOOD, confidence: 0.5, topics: ['komplain'] }
  msg(k.id, 'in', 'customer', 'Saya mau refund')
  await runForContact(k.id)
  await tick()
  const d = drafts()[0]
  assert.equal(sent.length, 0, 'tidak ada yang dikirim')
  assert.equal(botMessages().length, 0)
  assert.equal(d.status, 'menunggu')
  assert.match(d.guard_reason, /Keyakinan 0,50/)
  assert.match(d.guard_reason, /"refund"/)
  assert.match(d.guard_reason, /Tema sensitif: komplain/)
  const n = notifications()
  assert.equal(n.length, 1)
  assert.equal(n[0].type, 'draft_pending')
  // Admin tetap bisa mengirim dari antrian
  const r = await approveDraft(d.id, { send: async () => ({ messageRowId: null }) })
  assert.equal(r.draft.status, 'disetujui')
})

test('otomatis: properti — tidak pernah mengirim draf yang gagal aturan, untuk kombinasi apa pun', async () => {
  const variants = [
    { grounded: false }, { needs_human: true, reason: 'ragu' }, { confidence: 0.1 }, { sentiment: 'negatif' }, { topics: ['masalah hukum'] }
  ]
  const messages = ['ongkir?', 'saya mau lapor polisi', 'harga?']
  let n = 0
  for (const v of variants) {
    for (const m of messages) {
      const sent = transport()
      const k = seedContact(`62800${n++}`)
      nextDraft = { ...GOOD, ...v }
      msg(k.id, 'in', 'customer', m)
      await runForContact(k.id)
      assert.equal(sent.length, 0, `${JSON.stringify(v)} / ${m}`)
    }
  }
  assert.equal(botMessages().length, 0)
})

test('otomatis: WA tidak tersambung atau gagal kirim → antrian, tidak hilang', async () => {
  transport({ ready: false })
  const a = seedContact('6281')
  msg(a.id, 'in', 'customer', 'Ongkir?')
  await runForContact(a.id)
  assert.equal(drafts()[0].status, 'menunggu')
  assert.match(drafts()[0].guard_reason, /tidak tersambung/)

  transport({ fail: true })
  const b = seedContact('6282')
  msg(b.id, 'in', 'customer', 'Ongkir?')
  await runForContact(b.id)
  const d = drafts()[1]
  assert.equal(d.status, 'menunggu')
  assert.match(d.error, /Gagal kirim otomatis: socket tertutup/)
  assert.equal(d.guard_reason, 'Gagal kirim otomatis')
})

test('agen melapor pelanggan minta manusia → handover, tidak ada yang dikirim (otomatis & persetujuan)', async () => {
  for (const mode of ['otomatis', 'persetujuan']) {
    setAgentMode(mode, 'tes')
    const sent = transport()
    const k = seedContact(mode === 'otomatis' ? '6291' : '6292')
    nextDraft = { ...GOOD, needs_human: true, reason: 'pelanggan minta manusia' }
    msg(k.id, 'in', 'customer', 'Saya mau ngobrol sama orang beneran')
    await runForContact(k.id)
    await tick()
    assert.equal(sent.length, 0)
    assert.equal(getContact(k.id).status, 'human')
    assert.match(getContact(k.id).status_reason, /pelanggan minta manusia/)
    assert.equal(drafts().at(-1).status, 'handover')
  }
  assert.equal(notifications().filter((n) => n.type === 'handover').length, 2)
})

test('otomatis: semua provider AI gagal → tidak dikirim, handover, notifikasi', async () => {
  const sent = transport()
  failDraft = true
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Ongkir?')
  await runForContact(k.id)
  await tick()
  assert.equal(sent.length, 0)
  assert.equal(getContact(k.id).status, 'human')
  assert.equal(notifications()[0].type, 'ai_all_failed')
})

test('otomatis: kontak human tidak dibalas dan tidak dibuatkan draf', async () => {
  const sent = transport()
  const k = seedContact()
  handoverContact(k.id, { reason: 'tes', notify: false })
  msg(k.id, 'in', 'customer', 'Ongkir?')
  assert.equal(await runForContact(k.id), null)
  assert.equal(sent.length, 0)
  assert.equal(calls, 0)
})

// ---------- 👍/👎 ----------
test('rateDraft: 👍, 👎 + koreksi jadi contoh, hapus penilaian; hanya balasan otomatis', async () => {
  transport()
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Ongkir ke Bandung?')
  const id = await runForContact(k.id)
  assert.equal(rateDraft(id, { rating: 'up' }).draft.rating, 'up')
  const r = rateDraft(id, { rating: 'down', correction: 'Ongkir ke Bandung Rp12rb kak, estimasi 2 hari' })
  assert.equal(r.draft.rating, 'down')
  assert.equal(r.draft.correction, 'Ongkir ke Bandung Rp12rb kak, estimasi 2 hari')
  const ex = getDb().prepare('SELECT * FROM examples WHERE id = ?').get(r.exampleId)
  assert.equal(ex.source, 'correction')
  assert.equal(ex.question, 'Ongkir ke Bandung?')
  assert.equal(rateDraft(id, { rating: null }).draft.rating, null)
  assert.throws(() => rateDraft(id, { rating: 'meh' }), (e) => e.status === 400)

  setAgentMode('persetujuan', 'tes')
  const k2 = seedContact('6283')
  msg(k2.id, 'in', 'customer', 'Halo')
  const id2 = await runForContact(k2.id)
  assert.throws(() => rateDraft(id2, { rating: 'up' }), (e) => e.status === 404)
})

test('rateDraft: koreksi dari kontak yang dikecualikan tidak jadi contoh', async () => {
  transport()
  const k = seedContact()
  setContactExcluded(k.id, true)
  msg(k.id, 'in', 'customer', 'Ongkir?')
  const id = await runForContact(k.id)
  assert.equal(rateDraft(id, { rating: 'down', correction: 'Rp12rb' }).exampleId, null)
})

test('thumbsStats + readiness: tingkat 👎 dan peringatan terlalu banyak 👎', async () => {
  transport()
  saveReadinessThresholds({ thumbsWindow: 10, maxDownRate: 20 })
  const ids = []
  for (let i = 0; i < 10; i++) {
    const k = seedContact(`6270${i}`)
    msg(k.id, 'in', 'customer', `Ongkir ${i}?`)
    ids.push(await runForContact(k.id))
  }
  ids.forEach((id, i) => rateDraft(id, { rating: i < 3 ? 'down' : 'up' }))
  const t = thumbsStats(10)
  assert.equal(t.count, 10)
  assert.equal(t.down, 3)
  assert.equal(t.downRate, 30)
  assert.equal(t.sent, 10)
  assert.equal(t.unrated, 0)
  const r = readinessStats()
  assert.equal(r.thumbs.downRate, 30)
  assert.equal(r.otomatis.tooManyDown, true)
  assert.equal(r.suggestion, null, 'tidak ada saran naik dari Otomatis')
})

// ---------- handover ----------
test('detectHandoverKeyword: set standar', () => {
  assert.equal(detectHandoverKeyword('min, bisa ke admin aja?'), 'admin')
  assert.equal(detectHandoverKeyword('Mau bicara dengan CS'), 'cs')
  assert.equal(detectHandoverKeyword('ada biaya administrasi?'), null)
  assert.equal(detectHandoverKeyword('kaos ukuran XL ready?'), null)
})

test('handoverContact / returnToAgent: status, alasan, draf ditutup, notifikasi sekali', async () => {
  setAgentMode('persetujuan', 'tes')
  const k = seedContact()
  msg(k.id, 'in', 'customer', 'Ongkir?')
  await runForContact(k.id)
  assert.equal(drafts()[0].status, 'menunggu')
  const c = handoverContact(k.id, { reason: 'Pelanggan mengetik "admin"', message: 'admin dong' })
  assert.equal(c.status, 'human')
  assert.equal(c.status_reason, 'Pelanggan mengetik "admin"')
  assert.ok(c.status_at)
  assert.equal(drafts()[0].status, 'kedaluwarsa')
  assert.equal(handoverContact(k.id, { reason: 'lagi' }), null, 'sudah human: tidak dobel')
  await tick()
  assert.equal(notifications().filter((n) => n.type === 'handover').length, 1)
  const back = returnToAgent(k.id)
  assert.equal(back.status, 'agent')
  assert.equal(back.status_reason, null)
})

test('sweepAutoReturn: kembali ke agen setelah N menit tanpa aktivitas CS; balasan CS memperpanjang', () => {
  saveHandoverSettings({ autoReturnMin: 30 })
  const a = seedContact('6261')
  const b = seedContact('6262')
  handoverContact(a.id, { reason: 'x', notify: false })
  handoverContact(b.id, { reason: 'x', notify: false })
  const t0 = getContact(a.id).status_at
  msg(b.id, 'out', 'human_phone', 'Siap kak saya bantu', t0 + 25 * 60)
  assert.equal(sweepAutoReturn({ nowSec: t0 + 29 * 60 }), 0)
  assert.equal(sweepAutoReturn({ nowSec: t0 + 31 * 60 }), 1)
  assert.equal(getContact(a.id).status, 'agent')
  assert.equal(getContact(b.id).status, 'human', 'CS baru membalas 6 menit lalu')
  assert.equal(sweepAutoReturn({ nowSec: t0 + 56 * 60 }), 1)
  assert.equal(getContact(b.id).status, 'agent')
  saveHandoverSettings({ autoReturnMin: 0 })
  handoverContact(a.id, { reason: 'x', notify: false })
  assert.equal(sweepAutoReturn({ nowSec: t0 + 9999 * 60 }), 0, '0 = tidak pernah kembali otomatis')
  assert.throws(() => saveHandoverSettings({ autoReturnMin: -1 }), /0–10080/)
})

// ---------- menu ----------
const MENU = {
  enabled: true,
  keyword: 'menu',
  header: 'Pilih:',
  items: [
    { label: 'Jam buka', action: 'reply', reply: 'Buka 08.00–17.00' },
    { label: 'Hubungi CS', action: 'handover', reply: '' }
  ],
  footer: 'Terima kasih',
  windowMin: 30
}

test('matchMenu: kata kunci, angka hanya saat menu aktif, pilihan tidak ada', () => {
  const now = 10_000
  assert.equal(matchMenu({ text: 'menu', settings: { ...MENU, enabled: false } }), null)
  assert.deepEqual(matchMenu({ text: ' MENU! ', settings: MENU }), { type: 'show' })
  assert.equal(matchMenu({ text: 'menu dong', settings: MENU }), null)
  assert.equal(matchMenu({ text: '1', settings: MENU, menuAt: null, nowSec: now }), null, 'menu belum tampil')
  assert.equal(matchMenu({ text: '1', settings: MENU, menuAt: now - 31 * 60, nowSec: now }), null, 'menu kedaluwarsa')
  assert.equal(matchMenu({ text: '1', settings: MENU, menuAt: now - 60, nowSec: now }).item.label, 'Jam buka')
  assert.deepEqual(matchMenu({ text: '9', settings: MENU, menuAt: now - 60, nowSec: now }), { type: 'invalid' })
  assert.equal(matchMenu({ text: '100', settings: MENU, menuAt: now - 60, nowSec: now }), null)
  assert.equal(renderMenu(MENU), 'Pilih:\n\n1. Jam buka\n2. Hubungi CS\n\nTerima kasih')
})

test('saveMenuSettings: validasi', () => {
  assert.equal(getMenuSettings().enabled, DEFAULT_MENU.enabled)
  assert.throws(() => saveMenuSettings({ items: [{ label: '', action: 'reply', reply: 'x' }] }), /label wajib/)
  assert.throws(() => saveMenuSettings({ items: [{ label: 'A', action: 'reply', reply: '' }] }), /jawaban wajib/)
  assert.throws(() => saveMenuSettings({ enabled: true, items: [] }), /minimal satu/)
  assert.throws(() => saveMenuSettings({ keyword: ' ' }), /wajib/)
  const s = saveMenuSettings(MENU)
  assert.equal(s.enabled, true)
  assert.equal(s.items[1].action, 'handover')
})

// ---------- router: urutan human → handover → menu → agen ----------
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

test('router: kata kunci handover → human tanpa balasan ke pelanggan; pesan berikutnya tidak diproses agen', async () => {
  const wa = fakeWa()
  await incoming(wa, '6271', 'Halo, bisa sambungkan ke admin?')
  const c = getDb().prepare('SELECT * FROM contacts').get()
  assert.equal(c.status, 'human')
  assert.match(c.status_reason, /"admin"/)
  assert.equal(wa.sent.length, 0, 'keputusan: diam saja')
  await incoming(wa, '6271', 'Ongkir ke Bandung?')
  await tick(50)
  assert.equal(calls, 0)
  assert.equal(drafts().length, 0)
})

test('router: menu jalan di mode Belajar (bukan AI); angka memilih jawaban / handover', async () => {
  setAgentMode('belajar', 'tes')
  saveMenuSettings(MENU)
  const wa = fakeWa()
  await incoming(wa, '6272', 'menu')
  assert.equal(wa.sent.length, 1)
  assert.match(wa.sent[0].text, /1\. Jam buka\n2\. Hubungi CS/)
  await incoming(wa, '6272', '1')
  assert.equal(wa.sent[1].text, 'Buka 08.00–17.00')
  await incoming(wa, '6272', '7')
  assert.match(wa.sent[2].text, /^Pilihan tidak tersedia/)
  await incoming(wa, '6272', '2')
  assert.equal(wa.sent.length, 3, 'handover tidak membalas apa pun')
  const c = getDb().prepare('SELECT * FROM contacts').get()
  assert.equal(c.status, 'human')
  assert.match(c.status_reason, /Hubungi CS/)
  assert.equal(botMessages().length, 3)
  assert.equal(calls, 0, 'menu tidak memanggil AI')
})

test('router: angka tanpa menu aktif diteruskan ke agen', async () => {
  saveMenuSettings(MENU)
  const sent = transport()
  const wa = fakeWa()
  await incoming(wa, '6273', '2')
  await tick(50)
  assert.equal(wa.sent.length, 0)
  // agen dijadwalkan dengan debounce; jalankan langsung
  const c = getDb().prepare('SELECT * FROM contacts').get()
  await runForContact(c.id)
  assert.equal(sent.length, 1)
})
