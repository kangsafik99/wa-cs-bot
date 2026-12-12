// Deteksi hot lead (fase 7): kata kunci di pesan pelanggan, ditambah skor AI
// 0–100 (`lead_score`) dari analisis draf. Kontak yang terdeteksi ditandai sekali,
// tampil di tab Leads, dan memicu notifikasi dashboard + Telegram.
import { getDb } from '../db/index.js'
import { getContact, getSetting, setSetting } from '../db/repo.js'
import { bus } from '../events.js'
import { logger } from '../logger.js'
import { notify } from '../notify/index.js'
import { esc } from '../notify/telegram.js'
import { findKeyword, normalizeKeywords } from './keywords.js'
import { onHotLead } from './capi.js'

const log = logger.child({ mod: 'leads' })
const now = () => Math.floor(Date.now() / 1000)

export const DEFAULT_LEADS = {
  enabled: true,
  keywords: ['harga', 'order', 'pesan', 'transfer', 'cara bayar', 'rekening', 'beli'],
  minScore: 70
}

export function getLeadSettings() {
  return { ...DEFAULT_LEADS, ...(getSetting('leads', {}) || {}) }
}

export function saveLeadSettings(i = {}) {
  const cur = getLeadSettings()
  let minScore = cur.minScore
  if (i.minScore !== undefined) {
    minScore = Math.round(Number(i.minScore))
    if (!Number.isFinite(minScore) || minScore < 1 || minScore > 100) throw Object.assign(new Error('Skor minimal harus 1–100'), { status: 400 })
  }
  const next = {
    enabled: i.enabled === undefined ? cur.enabled : Boolean(i.enabled),
    keywords: i.keywords === undefined ? cur.keywords : normalizeKeywords(i.keywords),
    minScore
  }
  setSetting('leads', next)
  bus.emit('settings:update', { leads: true })
  return next
}

/**
 * Tandai kontak sebagai hot lead (sekali; notifikasi hanya saat pertama kali).
 * @returns {boolean} true jika baru ditandai
 */
export function markHotLead(contactId, { reason, by = 'sistem', message = '', notifyAdmin = true } = {}) {
  const r = getDb()
    .prepare('UPDATE contacts SET hot_lead = 1, hot_lead_at = ?, lead_reason = ? WHERE id = ? AND hot_lead = 0')
    .run(now(), String(reason || '').slice(0, 200) || null, contactId)
  if (!r.changes) return false
  const c = getContact(contactId)
  bus.emit('contact:update', { contact: c })
  bus.emit('lead:new', { contact: c })
  log.info({ contactId, reason, by }, 'hot lead baru')
  if (notifyAdmin) {
    const label = c.name || c.phone || `Kontak ${c.id}`
    const html = [`<b>Hot lead baru</b>`, `Pelanggan: ${esc(label)}${c.phone ? ` (${esc(c.phone)})` : ''}`, `Alasan: ${esc(reason || '-')}`, message ? `\n<b>Pesan:</b>\n${esc(message.slice(0, 600))}` : null]
      .filter((l) => l !== null)
      .join('\n')
    notify({ type: 'hot_lead', title: `Hot lead baru · ${label}`, body: reason, contactId, html }).catch((err) => log.warn({ err: err.message }, 'notifikasi hot lead gagal'))
  }
  // Event Meta LeadSubmitted (fase 8): sekali per kontak, jika CAPI aktif + mode otomatis.
  onHotLead(contactId)
  return true
}

/** Hapus tanda hot lead (admin). */
export function clearHotLead(contactId) {
  getDb().prepare('UPDATE contacts SET hot_lead = 0, hot_lead_at = NULL, lead_reason = NULL WHERE id = ?').run(contactId)
  const c = getContact(contactId)
  bus.emit('contact:update', { contact: c })
  return c
}

/** Kata kunci lead di pesan pelanggan → tandai. @returns {string|null} kata kunci yang cocok */
export function detectLeadKeyword(contactId, text, s = getLeadSettings()) {
  if (!s.enabled) return null
  const kw = findKeyword(text, s.keywords)
  if (kw) markHotLead(contactId, { reason: `Kata kunci "${kw}"`, message: text })
  return kw
}

/** Skor AI dari draf: simpan di kontak, tandai jika ≥ ambang. */
export function applyLeadScore(contactId, score, { message = '' } = {}, s = getLeadSettings()) {
  const n = Number(score)
  if (!Number.isFinite(n)) return false
  const v = Math.max(0, Math.min(100, Math.round(n)))
  getDb().prepare('UPDATE contacts SET lead_score = ? WHERE id = ?').run(v, contactId)
  bus.emit('contact:update', { contact: getContact(contactId) })
  if (s.enabled && v >= s.minScore) return markHotLead(contactId, { reason: `Skor AI ${v}`, message })
  return false
}

export function listLeads({ limit = 200 } = {}) {
  return getDb()
    .prepare(
      `SELECT id, name, phone, source, status, lead_score, hot_lead, hot_lead_at, lead_reason, last_message, last_message_at, first_seen_at
       FROM contacts WHERE hot_lead = 1 ORDER BY hot_lead_at DESC LIMIT ?`
    )
    .all(Math.min(500, limit))
}
