// Aturan pengecualian mode Otomatis. Draf yang kena salah satu aturan TIDAK dikirim,
// tetapi masuk antrian persetujuan disertai alasannya. Fungsi pemeriksa murni
// (tanpa DB) supaya mudah dites; pengaturannya disimpan di tabel settings.
import { getSetting, setSetting } from '../../db/repo.js'
import { bus } from '../../events.js'
import { findKeyword, normalizeKeywords } from '../keywords.js'

export const DEFAULT_GUARDRAILS = {
  requireGrounded: true, // grounded: false → antrian
  needsHuman: true, // needs_human: true → antrian
  minConfidence: 0.75,
  keywords: ['refund', 'komplain', 'kecewa', 'penipuan', 'lapor', 'polisi', 'nego'],
  topics: ['komplain', 'pengembalian dana', 'negosiasi harga', 'masalah hukum', 'kerusakan produk'],
  negativeSentiment: true,
  hotLeadApproval: false // hot lead selalu butuh persetujuan (deteksi lead di fase 7)
}

export function getGuardrails() {
  return { ...DEFAULT_GUARDRAILS, ...(getSetting('guardrails', {}) || {}) }
}

export function saveGuardrails(i = {}) {
  const cur = getGuardrails()
  const bool = (k) => (i[k] === undefined ? cur[k] : Boolean(i[k]))
  let minConfidence = cur.minConfidence
  if (i.minConfidence !== undefined) {
    const n = Number(i.minConfidence)
    if (!Number.isFinite(n) || n < 0 || n > 1) throw Object.assign(new Error('Ambang keyakinan harus 0–1'), { status: 400 })
    minConfidence = Math.round(n * 100) / 100
  }
  const next = {
    requireGrounded: bool('requireGrounded'),
    needsHuman: bool('needsHuman'),
    minConfidence,
    keywords: i.keywords === undefined ? cur.keywords : normalizeKeywords(i.keywords),
    topics: i.topics === undefined ? cur.topics : normalizeKeywords(i.topics),
    negativeSentiment: bool('negativeSentiment'),
    hotLeadApproval: bool('hotLeadApproval')
  }
  setSetting('guardrails', next)
  bus.emit('settings:update', { guardrails: true })
  return next
}

const lower = (s) => String(s || '').toLowerCase().trim()

/**
 * Tema sensitif yang dimuat salah satu `topics` draf ("komplain pengiriman" ⊇ "komplain").
 * Sengaja satu arah: topik umum "harga" TIDAK dianggap "negosiasi harga".
 */
export function matchTopic(draftTopics = [], sensitive = []) {
  for (const t of draftTopics.map(lower).filter(Boolean)) {
    for (const s of sensitive.map(lower).filter(Boolean)) {
      if (t === s || findKeyword(t, [s])) return s
    }
  }
  return null
}

/**
 * Periksa draf terhadap aturan pengecualian.
 * @param {{draft: object, message: string, settings?: object, isHotLead?: boolean}} p
 * @returns {{ok: boolean, reasons: string[]}} ok=false → jangan kirim, masuk antrian.
 */
export function checkGuardrails({ draft, message, settings = DEFAULT_GUARDRAILS, isHotLead = false }) {
  const reasons = []
  if (!draft || typeof draft.reply !== 'string' || !draft.reply.trim()) reasons.push('Draf kosong')
  if (settings.requireGrounded && draft?.grounded === false) reasons.push('Tidak berdasar knowledge')
  if (settings.needsHuman && draft?.needs_human === true) reasons.push(`Agen minta manusia${draft.reason ? `: ${draft.reason}` : ''}`)
  const conf = Number(draft?.confidence)
  if (!Number.isFinite(conf) || conf < settings.minConfidence) {
    reasons.push(`Keyakinan ${Number.isFinite(conf) ? conf.toFixed(2).replace('.', ',') : '?'} di bawah ambang ${String(settings.minConfidence).replace('.', ',')}`)
  }
  const kw = findKeyword(message, settings.keywords || [])
  if (kw) reasons.push(`Kata kunci terlarang: "${kw}"`)
  const topic = matchTopic(draft?.topics || [], settings.topics || [])
  if (topic) reasons.push(`Tema sensitif: ${topic}`)
  if (settings.negativeSentiment && lower(draft?.sentiment) === 'negatif') reasons.push('Sentimen pelanggan negatif')
  if (settings.hotLeadApproval && isHotLead) reasons.push('Hot lead (wajib persetujuan)')
  return { ok: reasons.length === 0, reasons }
}

/** Agen bilang pelanggan sendiri yang minta bicara dengan manusia → handover, bukan antrian. */
export function customerAskedForHuman(draft) {
  if (!draft?.needs_human) return false
  return /(minta|ingin|mau)\s+(bicara\s+dengan\s+)?(manusia|cs|admin|operator|orang)/i.test(String(draft.reason || ''))
}
