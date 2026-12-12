// Atribusi iklan Click-to-WhatsApp (fase 8).
// Metadata iklan ada di `contextInfo.externalAdReply` pesan masuk (proto Baileys 7.2.0,
// paket protococktail: ExternalAdReplyInfo.ctwaClid, sourceId, sourceUrl, sourceType,
// title, body, ...). Nama field ini juga dicek terhadap data/raw-first-messages.log.
//
// Kontak baru dari iklan: source='ad' + ctwa_clid, ad_id, URL, headline, waktu klik.
// Kontak lama yang mengklik iklan lagi: ctwa_clid diperbarui ke klik terbaru (klik yang
// paling relevan untuk event CAPI berikutnya); source tetap 'ad' sekali terdeteksi.
import { BufferJSON } from 'baileys'
import { getDb } from '../db/index.js'
import { getContact, getSetting, setSetting } from '../db/repo.js'
import { bus } from '../events.js'
import { logger } from '../logger.js'
import { extractContextInfo } from '../wa/message.js'

const log = logger.child({ mod: 'attribution' })
const now = () => Math.floor(Date.now() / 1000)
const str = (v, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/**
 * Ambil info iklan dari pesan Baileys (WAMessage atau isi `message`).
 * @returns {null | {ctwaClid, adId, sourceUrl, sourceType, headline, body, sourceApp, isAd}}
 */
export function extractAdInfo(msg) {
  let ctx = null
  try {
    ctx = extractContextInfo(msg?.message ?? msg)
  } catch {
    return null
  }
  const ad = ctx?.externalAdReply
  if (!ad || typeof ad !== 'object') return null
  const info = {
    ctwaClid: str(ad.ctwaClid, 1000),
    adId: str(ad.sourceId, 100),
    sourceUrl: str(ad.sourceUrl, 1000),
    sourceType: str(ad.sourceType, 50),
    headline: str(ad.title, 300),
    body: str(ad.body, 1000),
    sourceApp: str(ad.sourceApp, 50)
  }
  // Pratinjau tautan biasa juga bisa memakai externalAdReply: anggap iklan hanya jika
  // ada click ID atau sourceType 'ad'.
  info.isAd = Boolean(info.ctwaClid || info.sourceType === 'ad')
  return info
}

/**
 * Terapkan atribusi ke kontak. @returns {boolean} true jika kontak berubah.
 * @param {{isNew?: boolean, ts?: number}} opts
 */
export function applyAttribution(contactId, info, { ts = now() } = {}) {
  if (!info?.isAd) return false
  const c = getContact(contactId)
  if (!c) return false
  if (c.source === 'ad' && (!info.ctwaClid || info.ctwaClid === c.ctwa_clid)) return false
  getDb()
    .prepare(
      `UPDATE contacts SET source = 'ad',
         ctwa_clid = COALESCE(?, ctwa_clid),
         ad_id = COALESCE(?, ad_id),
         ad_source_url = COALESCE(?, ad_source_url),
         ad_headline = COALESCE(?, ad_headline),
         ad_source_type = COALESCE(?, ad_source_type),
         ad_clicked_at = ?
       WHERE id = ?`
    )
    .run(info.ctwaClid, info.adId, info.sourceUrl, info.headline, info.sourceType, ts, contactId)
  log.info({ contactId, adId: info.adId, hasClid: Boolean(info.ctwaClid) }, c.source === 'ad' ? 'klik iklan baru dari kontak lama' : 'kontak dari iklan')
  bus.emit('contact:update', { contact: getContact(contactId) })
  return true
}

/** Dipanggil router untuk setiap pesan masuk realtime. */
export function attributeMessage(contactId, msg) {
  const info = extractAdInfo(msg)
  if (!info?.isAd) return false
  const ts = Number(msg?.messageTimestamp) || now()
  return applyAttribution(contactId, info, { ts })
}

/**
 * Sekali jalan (keputusan Fase 8): isi atribusi kontak lama dari pesan mentah pertama
 * yang tersimpan di kolom messages.raw.
 * @returns {number} jumlah kontak yang ditandai dari iklan
 */
export function backfillAttribution({ force = false } = {}) {
  if (!force && getSetting('attribution_backfill_done', false)) return 0
  const db = getDb()
  const rows = db
    .prepare(`SELECT m.contact_id, m.raw, m.ts FROM messages m JOIN contacts c ON c.id = m.contact_id
              WHERE m.raw IS NOT NULL AND m.direction = 'in' AND c.source = 'organic' ORDER BY m.id`)
    .all()
  let n = 0
  for (const r of rows) {
    try {
      const msg = JSON.parse(r.raw, BufferJSON.reviver)
      if (applyAttribution(r.contact_id, extractAdInfo(msg), { ts: r.ts })) n++
    } catch (err) {
      log.warn({ contactId: r.contact_id, err: err.message }, 'pesan mentah tidak bisa dibaca untuk atribusi')
    }
  }
  setSetting('attribution_backfill_done', true)
  if (n) log.info({ n }, 'atribusi iklan kontak lama diisi dari pesan mentah')
  return n
}
