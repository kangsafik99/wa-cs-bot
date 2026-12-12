// Meta Conversions API for Business Messaging (fase 8).
// Format mengikuti dokumentasi resmi "Conversions API for Business Messaging: Onboarding
// Guide" (diperbarui 16 Nov 2026, Graph API v27.0), bagian Click-to-WhatsApp:
//  - action_source "business_messaging", messaging_channel "whatsapp".
//  - Ada ctwa_clid: user_data { whatsapp_business_account_id, ctwa_clid } (tidak di-hash).
//  - Tanpa ctwa_clid: user_data { page_id, whatsapp_business_account_id, ph: [sha256] }.
//    Meta hanya mengatribusikan jalur ini ke interaksi iklan 7 hari terakhir.
//  - Meta TIDAK mendeduplikasi event business messaging, jadi aplikasi ini yang menjaga:
//    LeadSubmitted maksimal sekali per kontak; Purchase sekali per closing.
// Error dari Meta tidak pernah membuat bot crash: dicatat di tabel capi_events, dicoba
// ulang dengan backoff untuk error sementara, dan bisa dikirim ulang dari dashboard.
import crypto from 'node:crypto'
import { getDb } from '../db/index.js'
import { getContact, getSetting, setSetting } from '../db/repo.js'
import { bus } from '../events.js'
import { logger } from '../logger.js'
import { maskSecret } from './ai/settings.js'
import { normalizePhone } from './ratelimit.js'

const log = logger.child({ mod: 'capi' })
const now = () => Math.floor(Date.now() / 1000)
const bad = (m) => Object.assign(new Error(m), { status: 400 })

export const GRAPH_BASE = () => (process.env.META_GRAPH_BASE || 'https://graph.facebook.com').replace(/\/$/, '')
export const EVENT_NAMES = ['LeadSubmitted', 'Purchase']
/** Jeda sebelum percobaan ke-2, ke-3, ... (detik). Setelah habis → gagal. */
export const RETRY_DELAYS = [60, 300, 1800, 7200]
const TIMEOUT_MS = 15000

export const DEFAULT_CAPI = {
  enabled: false,
  datasetId: '',
  accessToken: '',
  pageId: '',
  wabaId: '',
  graphVersion: 'v27.0',
  testEventCode: '',
  includeOrganic: false, // default: hanya chat dari iklan
  leadMode: 'auto' // auto | manual (keputusan Fase 8: otomatis)
}

export function getCapiSettings() {
  return { ...DEFAULT_CAPI, ...(getSetting('capi', {}) || {}) }
}

/** Siap kirim: aktif + kredensial minimal lengkap. */
export const isCapiReady = (s = getCapiSettings()) => Boolean(s.enabled && s.datasetId && s.accessToken && (s.wabaId || s.pageId))

/** Versi aman untuk dashboard: token tidak pernah dikirim balik. */
export function capiSettingsForClient() {
  const s = getCapiSettings()
  return { ...s, accessToken: undefined, hasToken: Boolean(s.accessToken), tokenMasked: maskSecret(s.accessToken), ready: isCapiReady(s) }
}

const ID_RE = /^\d{5,25}$/
const idField = (v, label) => {
  const x = String(v ?? '').trim()
  if (x && !ID_RE.test(x)) throw bad(`${label} harus berupa angka`)
  return x
}

/** `accessToken` kosong/undefined = pertahankan token lama; `clearToken` menghapusnya. */
export function saveCapiSettings(i = {}) {
  const cur = getCapiSettings()
  let accessToken = cur.accessToken
  if (typeof i.accessToken === 'string' && i.accessToken.trim()) {
    accessToken = i.accessToken.trim()
    if (accessToken.length < 20 || /\s/.test(accessToken)) throw bad('Format access token tidak valid')
  }
  if (i.clearToken) accessToken = ''
  let graphVersion = cur.graphVersion
  if (i.graphVersion !== undefined) {
    graphVersion = String(i.graphVersion).trim()
    if (!/^v\d{1,3}\.\d$/.test(graphVersion)) throw bad('Versi Graph API harus seperti v27.0')
  }
  const leadMode = i.leadMode === undefined ? cur.leadMode : i.leadMode
  if (!['auto', 'manual'].includes(leadMode)) throw bad('Mode LeadSubmitted tidak valid')
  const next = {
    enabled: i.enabled === undefined ? cur.enabled : Boolean(i.enabled),
    datasetId: i.datasetId === undefined ? cur.datasetId : idField(i.datasetId, 'Dataset ID'),
    accessToken,
    pageId: i.pageId === undefined ? cur.pageId : idField(i.pageId, 'Page ID'),
    wabaId: i.wabaId === undefined ? cur.wabaId : idField(i.wabaId, 'WhatsApp Business Account ID'),
    graphVersion,
    testEventCode: i.testEventCode === undefined ? cur.testEventCode : String(i.testEventCode || '').trim().slice(0, 50),
    includeOrganic: i.includeOrganic === undefined ? cur.includeOrganic : Boolean(i.includeOrganic),
    leadMode
  }
  if (next.enabled && !(next.datasetId && next.accessToken && (next.wabaId || next.pageId))) {
    throw bad('Isi Dataset ID, access token, dan WABA ID atau Page ID sebelum mengaktifkan CAPI')
  }
  setSetting('capi', next)
  bus.emit('settings:update', { capi: true })
  return capiSettingsForClient()
}

// ---------- payload ----------
/** Nomor HP untuk `ph`: digit saja, dengan kode negara, tanpa '+' / nol di depan, lalu SHA-256. */
export function hashPhone(phone) {
  const p = normalizePhone(phone).replace(/^0+/, '')
  if (p.length < 8) return null
  return crypto.createHash('sha256').update(p).digest('hex')
}

/** user_data sesuai jalur: ctwa_clid jika ada, selain itu nomor ter-hash + page_id. */
export function buildUserData(contact, s = getCapiSettings()) {
  const waba = s.wabaId || undefined
  if (contact.ctwa_clid) {
    return { whatsapp_business_account_id: waba, ctwa_clid: contact.ctwa_clid }
  }
  const ph = hashPhone(contact.phone)
  if (!ph) return null
  return { page_id: s.pageId || undefined, whatsapp_business_account_id: waba, ph: [ph] }
}

const strip = (o) => JSON.parse(JSON.stringify(o)) // buang field undefined

export function buildEvent(contact, eventName, { value = null, eventId, eventTime = now() } = {}, s = getCapiSettings()) {
  const user_data = buildUserData(contact, s)
  if (!user_data) return null
  const ev = {
    event_name: eventName,
    event_time: eventTime,
    event_id: eventId,
    action_source: 'business_messaging',
    messaging_channel: 'whatsapp',
    user_data
  }
  if (eventName === 'Purchase') ev.custom_data = { currency: 'IDR', value: Number(value) }
  return strip(ev)
}

/**
 * Bisakah event dikirim untuk kontak ini? @returns {{ok: boolean, reason?: string}}
 */
export function eligibility(contact, s = getCapiSettings()) {
  if (!s.enabled) return { ok: false, reason: 'CAPI nonaktif' }
  if (!isCapiReady(s)) return { ok: false, reason: 'Pengaturan CAPI belum lengkap' }
  if (!contact) return { ok: false, reason: 'Kontak tidak ditemukan' }
  if (contact.source !== 'ad' && !s.includeOrganic) return { ok: false, reason: 'Chat organik (hanya chat dari iklan yang dikirim)' }
  if (!contact.ctwa_clid && !hashPhone(contact.phone)) return { ok: false, reason: 'Tidak ada CTWA Click ID maupun nomor HP' }
  return { ok: true }
}

// ---------- antrian ----------
const getEvent = (id) => getDb().prepare('SELECT * FROM capi_events WHERE id = ?').get(id) || null

export function presentEvent(r) {
  if (!r) return null
  let payload = null
  let response = null
  try {
    payload = JSON.parse(r.payload)
  } catch {}
  try {
    response = r.response ? JSON.parse(r.response) : null
  } catch {
    response = r.response
  }
  return { ...r, payload, response }
}

function emit(row) {
  bus.emit('capi:update', { id: row?.id, contactId: row?.contact_id })
}

/**
 * Masukkan event ke antrian lalu langsung coba kirim (di latar).
 * @returns {{event: object|null, reason?: string}}
 */
export function queueEvent(contactId, eventName, { value = null, closingId = null, by = 'sistem', test = false } = {}) {
  if (!EVENT_NAMES.includes(eventName)) throw bad('Event tidak dikenal')
  const s = getCapiSettings()
  const contact = getContact(contactId)
  const el = eligibility(contact, s)
  if (!el.ok) return { event: null, reason: el.reason }
  const db = getDb()
  if (eventName === 'LeadSubmitted' && !test) {
    const ex = db.prepare(`SELECT id FROM capi_events WHERE contact_id = ? AND event_name = 'LeadSubmitted' AND test = 0`).get(contactId)
    if (ex) return { event: presentEvent(getEvent(ex.id)), reason: 'LeadSubmitted sudah pernah dibuat untuk kontak ini' }
  }
  const eventId = `${eventName === 'Purchase' ? 'pur' : 'lead'}-${contactId}-${crypto.randomUUID()}`
  const payload = buildEvent(contact, eventName, { value, eventId }, s)
  if (!payload) return { event: null, reason: 'Data pengguna untuk Meta tidak tersedia' }
  const info = db
    .prepare(
      `INSERT INTO capi_events(contact_id, closing_id, event_name, event_id, value, payload, status, attempts, next_attempt_at, test, created_by, created_at)
       VALUES(?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?)`
    )
    .run(contactId, closingId, eventName, eventId, value, JSON.stringify(payload), now(), test ? 1 : 0, by, now())
  const row = getEvent(info.lastInsertRowid)
  log.info({ contactId, eventName, id: row.id, clid: Boolean(contact.ctwa_clid) }, 'event CAPI masuk antrian')
  emit(row)
  processSoon()
  return { event: presentEvent(row) }
}

/** Kirim satu event ke Meta. Tidak pernah melempar: hasilnya ditulis ke baris event. */
export async function sendEvent(id, { fetchImpl = fetch } = {}) {
  const db = getDb()
  const row = getEvent(id)
  if (!row || row.status === 'sent') return presentEvent(row)
  const s = getCapiSettings()
  const attempts = row.attempts + 1
  let ok = false
  let retryable = false
  let response = null
  let error = null
  if (!s.datasetId || !s.accessToken) {
    error = 'Dataset ID / access token belum diisi'
  } else {
    const body = { data: [JSON.parse(row.payload)] }
    // Selama test_event_code diisi, SEMUA event masuk tab "Test events" di Events Manager.
    if (s.testEventCode) body.test_event_code = s.testEventCode
    const url = `${GRAPH_BASE()}/${s.graphVersion}/${s.datasetId}/events?access_token=${encodeURIComponent(s.accessToken)}`
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
      const text = await res.text()
      try {
        response = JSON.parse(text)
      } catch {
        response = { raw: text.slice(0, 1000) }
      }
      if (res.ok && !response?.error) ok = true
      else {
        const e = response?.error
        error = e?.message ? `${e.message}${e.code ? ` (kode ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ''})` : ''}` : `HTTP ${res.status}`
        // 429, 5xx, dan error sementara Meta (is_transient / kode 1, 2, 4, 17, 341) dicoba ulang.
        retryable = res.status === 429 || res.status >= 500 || Boolean(e?.is_transient) || [1, 2, 4, 17, 341].includes(e?.code)
      }
    } catch (err) {
      error = err.name === 'TimeoutError' ? 'Waktu habis menghubungi Meta' : `Gagal menghubungi Meta: ${err.message}`
      retryable = true
    }
  }
  if (ok) {
    db.prepare(`UPDATE capi_events SET status = 'sent', attempts = ?, response = ?, error = NULL, next_attempt_at = NULL, sent_at = ? WHERE id = ?`).run(
      attempts,
      JSON.stringify(response),
      now(),
      id
    )
    log.info({ id, eventName: row.event_name, contactId: row.contact_id }, 'event CAPI terkirim')
  } else {
    const delay = retryable ? RETRY_DELAYS[attempts - 1] : undefined
    db.prepare(`UPDATE capi_events SET status = ?, attempts = ?, response = ?, error = ?, next_attempt_at = ? WHERE id = ?`).run(
      delay ? 'pending' : 'failed',
      attempts,
      response ? JSON.stringify(response) : null,
      String(error).slice(0, 500),
      delay ? now() + delay : null,
      id
    )
    log.warn({ id, eventName: row.event_name, attempts, retry: Boolean(delay), err: error }, delay ? 'event CAPI gagal, dicoba ulang nanti' : 'event CAPI gagal')
  }
  const out = getEvent(id)
  emit(out)
  return presentEvent(out)
}

let processing = null
/** Kirim semua event yang jatuh tempo, satu per satu (tidak pernah berjalan ganda). */
export function processQueue({ nowSec = now() } = {}) {
  if (processing) return processing
  const run = (async () => {
    await null // pastikan `processing` sudah terpasang sebelum badan fungsi berjalan
    let n = 0
    try {
      const ids = getDb()
        .prepare(`SELECT id FROM capi_events WHERE status = 'pending' AND COALESCE(next_attempt_at, 0) <= ? ORDER BY id LIMIT 50`)
        .all(nowSec)
        .map((r) => r.id)
      for (const id of ids) {
        await sendEvent(id)
        n++
      }
    } catch (err) {
      log.error({ err }, 'antrian CAPI gagal diproses')
    }
    return n
  })()
  processing = run
  run.finally(() => {
    if (processing === run) processing = null
  })
  return run
}

let soonTimer = null
let autoProcess = true
/** Untuk tes: matikan pengiriman otomatis di latar (panggil processQueue manual). */
export function setAutoProcess(v) {
  autoProcess = Boolean(v)
}
function processSoon() {
  if (soonTimer || !autoProcess) return
  soonTimer = setTimeout(() => {
    soonTimer = null
    processQueue()
  }, 200)
  soonTimer.unref?.()
}

let interval = null
export function startCapi() {
  stopCapi()
  interval = setInterval(() => processQueue(), 60_000)
  interval.unref?.()
  processQueue()
}
export function stopCapi() {
  if (interval) clearInterval(interval)
  interval = null
  if (soonTimer) clearTimeout(soonTimer)
  soonTimer = null
}

/** "Kirim ulang" dari dashboard: hanya untuk event yang gagal. */
export async function resendEvent(id) {
  const row = getEvent(id)
  if (!row) throw Object.assign(new Error('Event tidak ditemukan'), { status: 404 })
  if (row.status !== 'failed') throw Object.assign(new Error('Hanya event yang gagal yang bisa dikirim ulang'), { status: 409 })
  getDb().prepare(`UPDATE capi_events SET status = 'pending', attempts = 0, next_attempt_at = ? WHERE id = ?`).run(now(), id)
  return sendEvent(id)
}

/**
 * "Kirim test event": wajib memakai test_event_code supaya tidak tercampur data asli.
 * Memakai kontak tertentu (jika diberikan) atau nomor WA bisnis sendiri.
 */
export async function sendTestEvent({ contactId = null, ownPhone = null } = {}) {
  const s = getCapiSettings()
  if (!s.testEventCode) throw bad('Isi test_event_code dulu (Events Manager → Test events)')
  if (!s.datasetId || !s.accessToken || !(s.wabaId || s.pageId)) throw bad('Isi Dataset ID, access token, dan WABA ID atau Page ID dulu')
  const contact = contactId ? getContact(contactId) : { id: null, phone: ownPhone, ctwa_clid: null }
  if (!contact) throw Object.assign(new Error('Kontak tidak ditemukan'), { status: 404 })
  const eventId = `test-${crypto.randomUUID()}`
  const payload = buildEvent(contact, 'LeadSubmitted', { eventId }, s)
  if (!payload) throw bad('Tidak ada CTWA Click ID atau nomor HP untuk test event')
  const info = getDb()
    .prepare(
      `INSERT INTO capi_events(contact_id, event_name, event_id, payload, status, attempts, next_attempt_at, test, created_by, created_at)
       VALUES(?, 'LeadSubmitted', ?, ?, 'pending', 0, NULL, 1, 'admin', ?)`
    )
    .run(contact.id, eventId, JSON.stringify(payload), now())
  // Test event tidak dicoba ulang otomatis: hasilnya langsung ditampilkan.
  const r = await sendEvent(info.lastInsertRowid)
  if (r.status === 'pending') {
    getDb().prepare(`UPDATE capi_events SET status = 'failed', next_attempt_at = NULL WHERE id = ?`).run(r.id)
    return presentEvent(getEvent(r.id))
  }
  return r
}

// ---------- pemicu ----------
/** Dipanggil saat kontak pertama kali menjadi hot lead (mode otomatis). */
export function onHotLead(contactId) {
  try {
    const s = getCapiSettings()
    if (!s.enabled || s.leadMode !== 'auto') return null
    const r = queueEvent(contactId, 'LeadSubmitted', { by: 'sistem' })
    if (!r.event) log.debug({ contactId, reason: r.reason }, 'LeadSubmitted tidak dikirim')
    return r
  } catch (err) {
    log.error({ err, contactId }, 'gagal membuat LeadSubmitted')
    return null
  }
}

/**
 * "Tandai Closing": catat transaksi (IDR) lalu kirim Purchase jika CAPI aktif dan kontak
 * memenuhi syarat. Agen tidak pernah memanggil ini; hanya admin dari dashboard.
 */
export function recordClosing(contactId, { value, note = '', by = 'admin' } = {}) {
  // Angka, atau teks rupiah ("250.000", "Rp 250.000") → titik/koma dianggap pemisah ribuan.
  const v = typeof value === 'number' ? Math.round(value) : Number(String(value ?? '').replace(/[^\d]/g, '') || NaN)
  if (!Number.isFinite(v) || v <= 0) throw bad('Nilai transaksi harus lebih dari 0')
  if (v > 10_000_000_000) throw bad('Nilai transaksi terlalu besar')
  const c = getContact(contactId)
  if (!c) throw Object.assign(new Error('Kontak tidak ditemukan'), { status: 404 })
  const db = getDb()
  const t = now()
  const info = db
    .prepare('INSERT INTO closings(contact_id, value, note, created_by, created_at) VALUES(?, ?, ?, ?, ?)')
    .run(contactId, v, String(note || '').trim().slice(0, 300) || null, by, t)
  db.prepare('UPDATE contacts SET closed_at = ? WHERE id = ?').run(t, contactId)
  const closingId = Number(info.lastInsertRowid)
  const capi = queueEvent(contactId, 'Purchase', { value: v, closingId, by })
  log.info({ contactId, value: v, capi: capi.event ? 'antri' : capi.reason }, 'closing dicatat')
  bus.emit('contact:update', { contact: getContact(contactId) })
  return { closing: db.prepare('SELECT * FROM closings WHERE id = ?').get(closingId), event: capi.event, reason: capi.reason || null }
}

/** Ringkasan per kontak untuk panel info kontak. */
export function contactCapiSummary(contactId) {
  const db = getDb()
  const lead = db
    .prepare(`SELECT id, status, error, created_at, sent_at FROM capi_events WHERE contact_id = ? AND event_name = 'LeadSubmitted' AND test = 0 ORDER BY id DESC LIMIT 1`)
    .get(contactId)
  const purchases = db
    .prepare(`SELECT id, status, value, error, created_at, sent_at FROM capi_events WHERE contact_id = ? AND event_name = 'Purchase' AND test = 0 ORDER BY id DESC`)
    .all(contactId)
  const closings = db.prepare('SELECT * FROM closings WHERE contact_id = ? ORDER BY id DESC').all(contactId)
  return { lead: lead || null, purchases, closings }
}

export function listEvents({ status = null, limit = 100, before = null } = {}) {
  const where = []
  const args = []
  if (status) {
    where.push('e.status = ?')
    args.push(status)
  }
  if (before) {
    where.push('e.id < ?')
    args.push(before)
  }
  const rows = getDb()
    .prepare(
      `SELECT e.*, c.name AS contact_name, c.phone AS contact_phone FROM capi_events e LEFT JOIN contacts c ON c.id = e.contact_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.id DESC LIMIT ?`
    )
    .all(...args, Math.min(200, limit))
  return rows.map(presentEvent)
}

export function capiStats() {
  const db = getDb()
  const by = Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM capi_events WHERE test = 0 GROUP BY status').all().map((r) => [r.status, r.n]))
  return { sent: by.sent || 0, pending: by.pending || 0, failed: by.failed || 0 }
}

/** Ringkasan atribusi untuk halaman Analitik. */
export function attributionStats() {
  const db = getDb()
  const bySource = (sql) => Object.fromEntries(db.prepare(sql).all().map((r) => [r.source, r]))
  const contacts = bySource(`SELECT source, COUNT(*) contacts, SUM(hot_lead) leads FROM contacts GROUP BY source`)
  const closings = bySource(
    `SELECT c.source, COUNT(*) closings, COUNT(DISTINCT k.contact_id) buyers, SUM(k.value) revenue FROM closings k JOIN contacts c ON c.id = k.contact_id GROUP BY c.source`
  )
  const row = (src) => ({
    contacts: contacts[src]?.contacts || 0,
    leads: contacts[src]?.leads || 0,
    closings: closings[src]?.closings || 0,
    buyers: closings[src]?.buyers || 0,
    revenue: closings[src]?.revenue || 0
  })
  return { ad: row('ad'), organic: row('organic'), capi: capiStats() }
}
