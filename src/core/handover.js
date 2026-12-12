// Handover ke CS manusia. Status kontak `human` berarti agen tidak membuat draf
// atau membalas apa pun untuk kontak itu, di mode mana pun.
// Masuk `human`: kata kunci handover, menu "Hubungi CS", agen melapor pelanggan minta
// manusia, semua provider AI gagal, atau admin klik "Ambil alih".
// Kembali `agent`: admin klik "Kembalikan ke agen", atau tidak ada aktivitas CS selama N menit.
// Keputusan Fase 6: bot TIDAK mengirim pesan konfirmasi ke pelanggan saat handover.
import { getDb } from '../db/index.js'
import { getContact, getSetting, setSetting, setContactStatus } from '../db/repo.js'
import { bus } from '../events.js'
import { logger } from '../logger.js'
import { notifyHandover } from '../notify/index.js'
import { findKeyword, normalizeKeywords } from './keywords.js'

const log = logger.child({ mod: 'handover' })
const now = () => Math.floor(Date.now() / 1000)

export const DEFAULT_HANDOVER = {
  keywords: ['admin', 'cs', 'operator', 'manusia', 'orang asli', 'hubungi cs', 'bicara dengan cs', 'customer service'],
  autoReturnMin: 30 // 0 = tidak pernah kembali otomatis
}

export function getHandoverSettings() {
  return { ...DEFAULT_HANDOVER, ...(getSetting('handover', {}) || {}) }
}

export function saveHandoverSettings(i = {}) {
  const cur = getHandoverSettings()
  let autoReturnMin = cur.autoReturnMin
  if (i.autoReturnMin !== undefined) {
    const n = Math.round(Number(i.autoReturnMin))
    if (!Number.isFinite(n) || n < 0 || n > 10080) throw Object.assign(new Error('Waktu kembali otomatis harus 0–10080 menit'), { status: 400 })
    autoReturnMin = n
  }
  const next = { keywords: i.keywords === undefined ? cur.keywords : normalizeKeywords(i.keywords), autoReturnMin }
  setSetting('handover', next)
  bus.emit('settings:update', { handover: true })
  return next
}

/** Kata kunci handover di pesan pelanggan, atau null. */
export const detectHandoverKeyword = (text, settings = getHandoverSettings()) => findKeyword(text, settings.keywords)

/** Draf yang belum diputuskan tidak relevan lagi setelah chat dialihkan. */
function closeOpenDrafts(contactId) {
  const r = getDb()
    .prepare(`UPDATE drafts SET status = 'kedaluwarsa', updated_at = ? WHERE contact_id = ? AND status IN ('membuat','menunggu')`)
    .run(now(), contactId)
  if (r.changes) {
    bus.emit('draft:update', { contactId })
    bus.emit('learning:update', { drafts: true })
  }
}

let cancelAgent = () => {}
/** modes.js mendaftarkan pembatal draf yang sedang dijadwalkan (hindari import melingkar). */
export function setAgentCanceller(fn) {
  cancelAgent = fn
}

/**
 * Alihkan kontak ke manusia + notifikasi dashboard & Telegram.
 * @param {{reason: string, type?: 'handover'|'ai_all_failed', message?: string, by?: string, notify?: boolean}} opts
 * @returns {object|null} kontak terbaru, null jika sudah `human` sebelumnya
 */
export function handoverContact(contactId, { reason, type = 'handover', message = '', by = 'sistem', notify = true } = {}) {
  const before = getContact(contactId)
  if (!before) return null
  cancelAgent(contactId)
  if (before.status === 'human') return null
  const contact = setContactStatus(contactId, 'human', String(reason || '').slice(0, 300) || null)
  closeOpenDrafts(contactId)
  bus.emit('contact:update', { contact })
  log.info({ contactId, reason, by, type }, 'kontak dialihkan ke CS manusia')
  if (notify) notifyHandover(contactId, { reason, message, type }).catch((err) => log.warn({ err: err.message }, 'notifikasi handover gagal'))
  return contact
}

/** Kembalikan kontak ke agen (admin atau timeout). */
export function returnToAgent(contactId, { by = 'admin' } = {}) {
  const before = getContact(contactId)
  if (!before) return null
  if (before.status === 'agent') return before
  const contact = setContactStatus(contactId, 'agent')
  bus.emit('contact:update', { contact })
  log.info({ contactId, by }, 'kontak dikembalikan ke agen')
  return contact
}

/**
 * Kontak `human` tanpa aktivitas CS (balasan dari HP/dashboard) selama N menit
 * dikembalikan ke agen. Aktivitas dihitung dari waktu handover atau balasan CS terakhir.
 */
export function sweepAutoReturn({ nowSec = now() } = {}) {
  const { autoReturnMin } = getHandoverSettings()
  if (!autoReturnMin) return 0
  const limit = nowSec - autoReturnMin * 60
  const rows = getDb()
    .prepare(
      `SELECT c.id FROM contacts c
       WHERE c.status = 'human'
         AND MAX(COALESCE(c.status_at, 0),
                 COALESCE((SELECT MAX(m.ts) FROM messages m WHERE m.contact_id = c.id AND m.direction = 'out' AND m.sender IN ('human_phone','human_dashboard')), 0)) < ?`
    )
    .all(limit)
  for (const r of rows) returnToAgent(r.id, { by: `otomatis (${autoReturnMin} mnt tanpa aktivitas CS)` })
  return rows.length
}

let interval = null
export function startHandover() {
  if (interval) return
  interval = setInterval(() => {
    try {
      sweepAutoReturn()
    } catch (err) {
      log.error({ err }, 'sweep kembali-ke-agen gagal')
    }
  }, 60_000)
  interval.unref?.()
}
export function stopHandover() {
  clearInterval(interval)
  interval = null
}
