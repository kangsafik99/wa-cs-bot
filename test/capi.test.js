// Tes fase 8: atribusi iklan Click-to-WhatsApp, closing, dan Meta Conversions API.
// Server Graph API tiruan dipakai lewat env META_GRAPH_BASE.
import { test, before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import crypto from 'node:crypto'
import { BufferJSON } from 'baileys'
import { openDb, setDb, getDb } from '../src/db/index.js'
import { upsertContact, insertMessage, getContact, listChats, getSetting } from '../src/db/repo.js'
import { extractAdInfo, attributeMessage, backfillAttribution } from '../src/core/attribution.js'
import {
  saveCapiSettings, getCapiSettings, capiSettingsForClient, buildEvent, hashPhone, queueEvent, processQueue, sendEvent,
  resendEvent, sendTestEvent, recordClosing, contactCapiSummary, setAutoProcess, eligibility, attributionStats, RETRY_DELAYS
} from '../src/core/capi.js'
import { markHotLead, saveLeadSettings } from '../src/core/leads.js'
import { handleMessage } from '../src/core/router.js'
import { setAgentMode } from '../src/core/learning/settings.js'
import { setTypingDelay } from '../src/wa/send.js'

// ---------- Graph API tiruan ----------
let server
let reqs = []
let reply = () => ({ status: 200, body: { events_received: 1, fbtrace_id: 'TRACE' } })
before(async () => {
  server = http.createServer((req, res) => {
    let b = ''
    req.on('data', (c) => (b += c))
    req.on('end', () => {
      reqs.push({ url: req.url, body: JSON.parse(b || '{}') })
      const r = reply(reqs.length)
      res.writeHead(r.status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(r.body))
    })
  })
  await new Promise((r) => server.listen(0, r))
  process.env.META_GRAPH_BASE = `http://localhost:${server.address().port}`
})
after(() => server.close())

const TOKEN = 'EAAtokenpalsu1234567890abcdef'
const CAPI = { enabled: true, datasetId: '111222333', accessToken: TOKEN, pageId: '444555666', wabaId: '777888999' }
beforeEach(() => {
  setDb(openDb(':memory:'))
  setAutoProcess(false)
  setTypingDelay(0, 0)
  setAgentMode('belajar', 'tes')
  reqs = []
  reply = () => ({ status: 200, body: { events_received: 1, fbtrace_id: 'TRACE' } })
})
afterEach(() => setAutoProcess(true))

let seq = 0
const seedContact = (n = '6281234567', patch = {}) => {
  const c = upsertContact({ id: `${n}@s.whatsapp.net`, lid: null, pn: `${n}@s.whatsapp.net`, phone: n, replyJid: `${n}@s.whatsapp.net` }, { name: 'Budi' }).contact
  const keys = Object.keys(patch)
  if (keys.length) getDb().prepare(`UPDATE contacts SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(patch), c.id)
  return getContact(c.id)
}
const events = () => getDb().prepare('SELECT * FROM capi_events ORDER BY id').all()

// Pesan iklan asli dari Baileys: contextInfo.externalAdReply di extendedTextMessage.
const adMessage = (text, ad = {}) => ({
  key: { remoteJid: '6281999888777@s.whatsapp.net', fromMe: false, id: `AD${++seq}` },
  pushName: 'Sari',
  messageTimestamp: Math.floor(Date.now() / 1000),
  message: {
    extendedTextMessage: {
      text,
      contextInfo: {
        conversionSource: 'FB_Ads',
        externalAdReply: { title: 'Promo Kaos 2 for 1', body: 'Klik untuk chat', sourceType: 'ad', sourceId: '120210000000001', sourceUrl: 'https://fb.me/abc', ctwaClid: 'ARAkLkA8rmlFeiCkt-CLID', ...ad }
      }
    }
  }
})

// ---------- atribusi ----------
test('extractAdInfo: field externalAdReply (ctwaClid, sourceId, sourceUrl, title)', () => {
  const info = extractAdInfo(adMessage('Halo kak'))
  assert.deepEqual(
    { ...info },
    { ctwaClid: 'ARAkLkA8rmlFeiCkt-CLID', adId: '120210000000001', sourceUrl: 'https://fb.me/abc', sourceType: 'ad', headline: 'Promo Kaos 2 for 1', body: 'Klik untuk chat', sourceApp: null, isAd: true }
  )
  // pratinjau tautan biasa (bukan iklan)
  assert.equal(extractAdInfo(adMessage('cek ini', { ctwaClid: undefined, sourceType: 'url' })).isAd, false)
  assert.equal(extractAdInfo({ message: { conversation: 'halo' } }), null)
  // pesan gambar dari iklan
  const img = { message: { imageMessage: { caption: 'ini', contextInfo: { externalAdReply: { sourceType: 'ad', sourceId: '9' } } } } }
  assert.equal(extractAdInfo(img).adId, '9')
})

test('router: kontak baru dari iklan → source ad + ctwa_clid; klik iklan baru memperbarui click ID', async () => {
  const wa = { sock: null }
  const m = adMessage('Halo, masih ada?')
  await handleMessage(wa, {
    msg: m, type: 'notify', direction: 'inbound',
    identity: { id: m.key.remoteJid, lid: null, pn: m.key.remoteJid, phone: '6281999888777', replyJid: m.key.remoteJid },
    content: { type: 'text', text: 'Halo, masih ada?', isChat: true }
  })
  const c = getDb().prepare('SELECT * FROM contacts').get()
  assert.equal(c.source, 'ad')
  assert.equal(c.ctwa_clid, 'ARAkLkA8rmlFeiCkt-CLID')
  assert.equal(c.ad_id, '120210000000001')
  assert.equal(c.ad_headline, 'Promo Kaos 2 for 1')
  assert.equal(c.ad_source_url, 'https://fb.me/abc')
  assert.ok(c.ad_clicked_at)
  assert.equal(listChats({ queue: 'iklan' }).length, 1)
  // klik iklan lain di kemudian hari
  assert.equal(attributeMessage(c.id, adMessage('lagi', { ctwaClid: 'CLID-BARU', sourceId: '2' })), true)
  assert.equal(getContact(c.id).ctwa_clid, 'CLID-BARU')
  // pesan biasa tidak mengubah apa pun
  assert.equal(attributeMessage(c.id, { message: { conversation: 'ok' } }), false)
})

test('backfillAttribution: kontak lama diisi dari pesan mentah pertama, sekali saja', () => {
  const a = seedContact('6281111111')
  const b = seedContact('6282222222')
  insertMessage({ contactId: a.id, waId: 'R1', direction: 'in', sender: 'customer', type: 'conversation', text: 'Halo', raw: JSON.stringify(adMessage('Halo'), BufferJSON.replacer) })
  insertMessage({ contactId: b.id, waId: 'R2', direction: 'in', sender: 'customer', type: 'conversation', text: 'Halo', raw: JSON.stringify({ message: { conversation: 'Halo' } }) })
  assert.equal(backfillAttribution(), 1)
  assert.equal(getContact(a.id).source, 'ad')
  assert.equal(getContact(a.id).ctwa_clid, 'ARAkLkA8rmlFeiCkt-CLID')
  assert.equal(getContact(b.id).source, 'organic')
  assert.equal(getSetting('attribution_backfill_done'), true)
  assert.equal(backfillAttribution(), 0, 'tidak jalan dua kali')
})

// ---------- pengaturan ----------
test('saveCapiSettings: validasi, token tersamar, wajib lengkap sebelum aktif', () => {
  assert.equal(getCapiSettings().graphVersion, 'v27.0')
  assert.throws(() => saveCapiSettings({ enabled: true }), (e) => e.status === 400)
  assert.throws(() => saveCapiSettings({ datasetId: 'abc' }), (e) => e.status === 400)
  assert.throws(() => saveCapiSettings({ graphVersion: '27' }), (e) => e.status === 400)
  const s = saveCapiSettings(CAPI)
  assert.equal(s.accessToken, undefined)
  assert.equal(s.hasToken, true)
  assert.ok(!JSON.stringify(s).includes(TOKEN))
  assert.equal(s.ready, true)
  // token kosong = pertahankan
  saveCapiSettings({ accessToken: '', pageId: '1234567' })
  assert.equal(getCapiSettings().accessToken, TOKEN)
  assert.equal(capiSettingsForClient().leadMode, 'auto')
})

// ---------- payload ----------
test('buildEvent: jalur ctwa_clid sesuai docs (business_messaging, whatsapp, WABA ID, clid tidak di-hash)', () => {
  saveCapiSettings(CAPI)
  const c = seedContact('6281234567', { source: 'ad', ctwa_clid: 'CLID123' })
  const ev = buildEvent(c, 'Purchase', { value: 150000, eventId: 'e1', eventTime: 1797000000 })
  assert.deepEqual(ev, {
    event_name: 'Purchase', event_time: 1797000000, event_id: 'e1', action_source: 'business_messaging', messaging_channel: 'whatsapp',
    user_data: { whatsapp_business_account_id: '777888999', ctwa_clid: 'CLID123' },
    custom_data: { currency: 'IDR', value: 150000 }
  })
})

test('buildEvent: tanpa ctwa_clid → page_id + nomor E.164 ter-hash SHA-256', () => {
  saveCapiSettings(CAPI)
  const c = seedContact('081234567890', { source: 'ad' })
  const ev = buildEvent(c, 'LeadSubmitted', { eventId: 'e2' })
  const expected = crypto.createHash('sha256').update('6281234567890').digest('hex')
  assert.equal(hashPhone('+62 812-3456-7890'), expected)
  assert.deepEqual(ev.user_data, { page_id: '444555666', whatsapp_business_account_id: '777888999', ph: [expected] })
  assert.equal(ev.action_source, 'business_messaging')
  assert.equal(ev.custom_data, undefined)
})

test('eligibility: nonaktif, organik (default hanya iklan), opsi kirim juga organik', () => {
  const c = seedContact('6281234567')
  assert.match(eligibility(c).reason, /nonaktif/)
  saveCapiSettings(CAPI)
  assert.match(eligibility(getContact(c.id)).reason, /organik/)
  saveCapiSettings({ includeOrganic: true })
  assert.equal(eligibility(getContact(c.id)).ok, true)
})

// ---------- LeadSubmitted ----------
test('hot lead pertama → LeadSubmitted otomatis sekali per kontak, terkirim ke /{versi}/{dataset}/events', async () => {
  saveCapiSettings(CAPI)
  const c = seedContact('6281234567', { source: 'ad', ctwa_clid: 'CLIDX' })
  markHotLead(c.id, { reason: 'tes', notifyAdmin: false })
  assert.equal(events().length, 1)
  assert.equal(events()[0].event_name, 'LeadSubmitted')
  assert.equal(await processQueue(), 1)
  assert.equal(reqs.length, 1)
  assert.match(reqs[0].url, /^\/v27\.0\/111222333\/events\?access_token=EAAtoken/)
  assert.equal(reqs[0].body.data[0].user_data.ctwa_clid, 'CLIDX')
  assert.equal(reqs[0].body.test_event_code, undefined)
  const e = events()[0]
  assert.equal(e.status, 'sent')
  assert.ok(!e.payload.includes(TOKEN), 'token tidak disimpan di payload')
  // tanda dihapus lalu ditandai lagi → tidak dikirim dua kali
  getDb().prepare('UPDATE contacts SET hot_lead = 0 WHERE id = ?').run(c.id)
  markHotLead(c.id, { reason: 'lagi', notifyAdmin: false })
  assert.equal(events().length, 1)
  assert.equal(contactCapiSummary(c.id).lead.status, 'sent')
})

test('LeadSubmitted: mode manual saja, chat organik, dan CAPI nonaktif tidak membuat event', () => {
  const org = seedContact('6281111111')
  markHotLead(org.id, { reason: 'x', notifyAdmin: false }) // CAPI nonaktif
  saveCapiSettings(CAPI)
  const org2 = seedContact('6282222222')
  markHotLead(org2.id, { reason: 'x', notifyAdmin: false }) // organik
  saveCapiSettings({ leadMode: 'manual' })
  const ad = seedContact('6283333333', { source: 'ad', ctwa_clid: 'C' })
  markHotLead(ad.id, { reason: 'x', notifyAdmin: false }) // manual
  assert.equal(events().length, 0)
  const r = queueEvent(ad.id, 'LeadSubmitted', { by: 'admin' })
  assert.ok(r.event)
  assert.equal(events().length, 1)
})

test('test_event_code ikut dikirim selama diisi', async () => {
  saveCapiSettings({ ...CAPI, testEventCode: 'TEST123' })
  const c = seedContact('6281234567', { source: 'ad', ctwa_clid: 'C' })
  queueEvent(c.id, 'LeadSubmitted')
  await processQueue()
  assert.equal(reqs[0].body.test_event_code, 'TEST123')
})

// ---------- error & retry ----------
test('error sementara (5xx/429/jaringan) dicoba ulang dengan backoff; 4xx langsung gagal', async () => {
  saveCapiSettings(CAPI)
  const c = seedContact('6281234567', { source: 'ad', ctwa_clid: 'C' })
  reply = () => ({ status: 500, body: { error: { message: 'Service temporarily unavailable', code: 2, is_transient: true } } })
  queueEvent(c.id, 'LeadSubmitted')
  await processQueue()
  let e = events()[0]
  assert.equal(e.status, 'pending')
  assert.equal(e.attempts, 1)
  assert.ok(e.next_attempt_at >= Math.floor(Date.now() / 1000) + RETRY_DELAYS[0] - 1)
  assert.match(e.error, /temporarily unavailable \(kode 2\)/)
  assert.equal(await processQueue(), 0, 'belum jatuh tempo')
  // habiskan semua percobaan
  for (let i = 0; i < RETRY_DELAYS.length; i++) await processQueue({ nowSec: Math.floor(Date.now() / 1000) + 10 ** 6 })
  e = events()[0]
  assert.equal(e.status, 'failed')
  assert.equal(e.attempts, RETRY_DELAYS.length + 1)

  // 400: tidak dicoba ulang
  reply = () => ({ status: 400, body: { error: { message: 'Invalid parameter', code: 100, error_subcode: 2804003, fbtrace_id: 'X' } } })
  const r = queueEvent(c.id, 'Purchase', { value: 1000 })
  await processQueue()
  const p = events().find((x) => x.id === r.event.id)
  assert.equal(p.status, 'failed')
  assert.equal(p.attempts, 1)
  assert.match(p.error, /Invalid parameter \(kode 100\/2804003\)/)
  assert.match(p.response, /fbtrace_id/)

  // Kirim ulang setelah diperbaiki
  reply = () => ({ status: 200, body: { events_received: 1 } })
  const again = await resendEvent(p.id)
  assert.equal(again.status, 'sent')
  await assert.rejects(resendEvent(p.id), (e2) => e2.status === 409)
})

test('Meta tidak terjangkau tidak melempar error', async () => {
  saveCapiSettings(CAPI)
  const c = seedContact('6281234567', { source: 'ad', ctwa_clid: 'C' })
  const { event } = queueEvent(c.id, 'LeadSubmitted')
  const r = await sendEvent(event.id, { fetchImpl: async () => { throw new Error('ECONNREFUSED') } })
  assert.equal(r.status, 'pending')
  assert.match(r.error, /Gagal menghubungi Meta: ECONNREFUSED/)
})

// ---------- closing / Purchase ----------
test('Tandai closing: Purchase IDR per transaksi (boleh berulang), closing tercatat walau CAPI nonaktif', async () => {
  const org = seedContact('6281111111')
  const r0 = recordClosing(org.id, { value: '250.000' })
  assert.equal(r0.closing.value, 250000)
  assert.equal(r0.event, null)
  assert.match(r0.reason, /nonaktif/)
  assert.ok(getContact(org.id).closed_at)
  assert.equal(listChats({ queue: 'closing' }).length, 1)

  saveCapiSettings(CAPI)
  const c = seedContact('6282222222', { source: 'ad', ctwa_clid: 'C' })
  const r1 = recordClosing(c.id, { value: 150000, note: '2 kaos' })
  const r2 = recordClosing(c.id, { value: 99000 })
  assert.ok(r1.event && r2.event)
  assert.notEqual(r1.event.event_id, r2.event.event_id)
  await processQueue()
  assert.deepEqual(reqs.map((q) => q.body.data[0].custom_data), [{ currency: 'IDR', value: 150000 }, { currency: 'IDR', value: 99000 }])
  assert.equal(contactCapiSummary(c.id).purchases.length, 2)
  assert.throws(() => recordClosing(c.id, { value: 0 }), (e) => e.status === 400)
  assert.throws(() => recordClosing(c.id, { value: 'abc' }), (e) => e.status === 400)

  const st = attributionStats()
  assert.equal(st.ad.closings, 2)
  assert.equal(st.ad.revenue, 249000)
  assert.equal(st.organic.revenue, 250000)
  assert.equal(st.capi.sent, 2)
})

test('agen tidak pernah membuat Purchase: hanya recordClosing (aksi admin) yang membuatnya', async () => {
  saveCapiSettings(CAPI)
  saveLeadSettings({ keywords: ['transfer'] })
  const wa = { sock: null }
  const m = adMessage('Sudah transfer ya kak, total 300rb')
  await handleMessage(wa, {
    msg: m, type: 'notify', direction: 'inbound',
    identity: { id: m.key.remoteJid, lid: null, pn: m.key.remoteJid, phone: '6281999888777', replyJid: m.key.remoteJid },
    content: { type: 'text', text: 'Sudah transfer ya kak, total 300rb', isChat: true }
  })
  assert.deepEqual(events().map((e) => e.event_name), ['LeadSubmitted'])
})

test('sendTestEvent: wajib test_event_code; dikirim langsung dan ditandai test', async () => {
  saveCapiSettings(CAPI)
  await assert.rejects(sendTestEvent({ ownPhone: '628999' }), (e) => e.status === 400)
  saveCapiSettings({ testEventCode: 'TEST9' })
  const r = await sendTestEvent({ ownPhone: '6289990001111' })
  assert.equal(r.status, 'sent')
  assert.equal(r.test, 1)
  assert.equal(reqs[0].body.test_event_code, 'TEST9')
  assert.ok(reqs[0].body.data[0].user_data.ph)
  reply = () => ({ status: 503, body: {} })
  const r2 = await sendTestEvent({ ownPhone: '6289990001111' })
  assert.equal(r2.status, 'failed', 'test event tidak masuk antrian ulang')
})
