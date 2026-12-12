// Antrian persetujuan (mode Persetujuan): Kirim, Edit lalu kirim, Tolak.
// Draf menunggu manusia TANPA batas waktu: tidak pernah dikirim otomatis dan
// tidak ada pesan penahan. Status akhir:
//   disetujui (dikirim tanpa edit) | diedit (versi editan dikirim & jadi contoh)
//   ditolak | kedaluwarsa (pelanggan menulis lagi) | didahului (manusia membalas sendiri)
import { getDb } from '../../db/index.js'
import { getContact } from '../../db/repo.js'
import { bus } from '../../events.js'
import { logger } from '../../logger.js'
import { addExample } from '../learning/examples.js'

const log = logger.child({ mod: 'approval' })
const now = () => Math.floor(Date.now() / 1000)
const MAX_REPLY = 4000

const httpError = (status, message) => Object.assign(new Error(message), { status })

const parse = (s, def = null) => {
  if (!s) return def
  try {
    return JSON.parse(s)
  } catch {
    return def
  }
}

/** Bentuk draf untuk dashboard (JSON di kolom diurai). */
export function presentDraft(d) {
  if (!d) return null
  const data = parse(d.data, {})
  return {
    id: d.id,
    contact_id: d.contact_id,
    kind: d.kind,
    mode: d.mode,
    status: d.status,
    question: d.question,
    reply: d.reply,
    final_reply: d.final_reply,
    confidence: data?.confidence ?? null,
    grounded: data?.grounded ?? null,
    needs_human: data?.needs_human ?? null,
    sentiment: data?.sentiment ?? null,
    topics: data?.topics ?? [],
    reason: data?.reason || '',
    sources: parse(d.chunks, []),
    provider: d.provider,
    model: d.model,
    error: d.error,
    guard_reason: d.guard_reason,
    reject_reason: d.reject_reason,
    human_reply: d.human_reply,
    decided_by: d.decided_by,
    decided_at: d.decided_at,
    telegram_at: d.telegram_at,
    reminders: d.reminders,
    rating: d.rating ?? null,
    correction: d.correction ?? null,
    rated_at: d.rated_at ?? null,
    created_at: d.created_at,
    updated_at: d.updated_at
  }
}

const getRow = (id) => getDb().prepare('SELECT * FROM drafts WHERE id = ?').get(id)

/** Draf persetujuan yang sedang menunggu (atau sedang dikirim) untuk satu kontak. */
export function getPendingDraft(contactId) {
  const row = getDb()
    .prepare(`SELECT * FROM drafts WHERE contact_id = ? AND kind = 'approval' AND status IN ('membuat','menunggu','mengirim') ORDER BY id DESC LIMIT 1`)
    .get(contactId)
  return presentDraft(row)
}

function emit(d) {
  bus.emit('draft:update', { contactId: d.contact_id, draftId: d.id })
  bus.emit('learning:update', { drafts: true })
}

/**
 * Kirim draf (apa adanya atau setelah diedit admin).
 * @param {number} id
 * @param {{text?: string, actor?: string, send: (contact, text, draftId) => Promise<any>}} opts
 *   `send` disuntikkan dari route (sendText + socket WA) supaya bisa dites tanpa WhatsApp.
 */
export async function approveDraft(id, { text, actor = 'admin', send }) {
  const db = getDb()
  const d = getRow(id)
  if (!d || d.kind !== 'approval') throw httpError(404, 'Draf tidak ditemukan')
  if (d.status !== 'menunggu') throw httpError(409, statusMessage(d.status))
  const original = (d.reply || '').trim()
  const finalText = String(text ?? original).trim()
  if (!finalText) throw httpError(400, 'Balasan kosong')
  if (finalText.length > MAX_REPLY) throw httpError(400, `Balasan terlalu panjang (maks ${MAX_REPLY} karakter)`)
  const contact = getContact(d.contact_id)
  if (!contact) throw httpError(404, 'Kontak tidak ditemukan')

  // Kunci draf supaya klik ganda / dua admin tidak mengirim dua kali.
  const lock = db.prepare(`UPDATE drafts SET status = 'mengirim', updated_at = ? WHERE id = ? AND status = 'menunggu'`).run(now(), id)
  if (!lock.changes) throw httpError(409, statusMessage(getRow(id)?.status))
  emit(d)

  const edited = finalText !== original
  try {
    const sent = await send(contact, finalText, id)
    const msgId = sent?.messageRowId ?? null
    db.prepare(
      `UPDATE drafts SET status = ?, final_reply = ?, decided_by = ?, decided_at = ?, sent_msg_id = ?, error = NULL, updated_at = ? WHERE id = ?`
    ).run(edited ? 'diedit' : 'disetujui', finalText, String(actor).slice(0, 100), now(), msgId, now(), id)
  } catch (err) {
    // Gagal kirim: kembali ke antrian supaya bisa dicoba lagi.
    db.prepare(`UPDATE drafts SET status = 'menunggu', error = ?, updated_at = ? WHERE id = ?`).run(
      `Gagal kirim: ${String(err.message).slice(0, 300)}`,
      now(),
      id
    )
    emit(d)
    log.warn({ draftId: id, err: err.message }, 'gagal mengirim draf yang disetujui')
    throw httpError(502, `Gagal mengirim: ${err.message}`)
  }

  // Versi editan menjadi contoh baru (kecuali kontak dikecualikan dari bahan belajar).
  let example = null
  if (edited && !contact.exclude_learning) {
    try {
      example = addExample({ question: d.question, answer: finalText, source: 'edit', contactId: contact.id })
    } catch (err) {
      log.error({ err, draftId: id }, 'gagal menyimpan contoh dari draf yang diedit')
    }
  }
  log.info({ draftId: id, contactId: contact.id, edited, actor }, edited ? 'draf diedit lalu dikirim' : 'draf disetujui & dikirim')
  emit(d)
  return { draft: presentDraft(getRow(id)), edited, exampleId: example?.id ?? null }
}

/** Tolak draf (alasan opsional). Tidak ada yang dikirim ke pelanggan. */
export function rejectDraft(id, { reason = '', actor = 'admin' } = {}) {
  const db = getDb()
  const d = getRow(id)
  if (!d || d.kind !== 'approval') throw httpError(404, 'Draf tidak ditemukan')
  const r = db
    .prepare(
      `UPDATE drafts SET status = 'ditolak', reject_reason = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ? AND status = 'menunggu'`
    )
    .run(String(reason || '').trim().slice(0, 500) || null, String(actor).slice(0, 100), now(), now(), id)
  if (!r.changes) throw httpError(409, statusMessage(d.status))
  log.info({ draftId: id, contactId: d.contact_id, actor }, 'draf ditolak')
  emit(d)
  return presentDraft(getRow(id))
}

function statusMessage(status) {
  const M = {
    membuat: 'Draf masih dibuat',
    mengirim: 'Draf sedang dikirim',
    disetujui: 'Draf sudah dikirim',
    diedit: 'Draf sudah dikirim',
    ditolak: 'Draf sudah ditolak',
    kedaluwarsa: 'Draf kedaluwarsa karena pelanggan mengirim pesan baru',
    didahului: 'Draf didahului balasan manusia',
    gagal: 'Draf gagal dibuat',
    otomatis: 'Draf sudah dikirim otomatis oleh agen',
    handover: 'Chat sudah dialihkan ke CS manusia'
  }
  return M[status] || 'Draf tidak bisa diproses'
}

/**
 * Tingkat "disetujui tanpa edit" pada N keputusan terakhir (disetujui/diedit/ditolak).
 * Kedaluwarsa dan didahului tidak dihitung karena admin tidak memutuskan apa pun.
 */
export function approvalStats(window = 50) {
  const rows = getDb()
    .prepare(
      `SELECT status FROM drafts WHERE kind = 'approval' AND status IN ('disetujui','diedit','ditolak')
       ORDER BY decided_at DESC, id DESC LIMIT ?`
    )
    .all(window)
  const c = { disetujui: 0, diedit: 0, ditolak: 0 }
  for (const r of rows) c[r.status]++
  const count = rows.length
  return {
    count,
    window,
    approved: c.disetujui,
    edited: c.diedit,
    rejected: c.ditolak,
    rate: count ? Math.round((c.disetujui / count) * 1000) / 10 : null
  }
}

export function pendingApprovalCount() {
  return getDb().prepare(`SELECT COUNT(*) n FROM drafts WHERE kind = 'approval' AND status = 'menunggu'`).get().n
}

// ---------- penilaian balasan otomatis (👍/👎) ----------
/**
 * Admin menilai balasan yang dikirim agen sendiri (mode Otomatis).
 * 👎 boleh disertai jawaban koreksi; koreksi itu disimpan sebagai contoh baru.
 * @param {{rating: 'up'|'down'|null, correction?: string, actor?: string}} p  rating null = hapus penilaian
 */
export function rateDraft(id, { rating, correction = '', actor = 'admin' }) {
  const db = getDb()
  const d = getRow(id)
  if (!d || d.status !== 'otomatis') throw httpError(404, 'Balasan otomatis tidak ditemukan')
  if (rating !== null && rating !== 'up' && rating !== 'down') throw httpError(400, 'Penilaian harus up atau down')
  const fix = rating === 'down' ? String(correction || '').trim().slice(0, MAX_REPLY) : ''
  db.prepare('UPDATE drafts SET rating = ?, correction = ?, rated_at = ?, updated_at = ? WHERE id = ?').run(
    rating,
    fix || null,
    rating ? now() : null,
    now(),
    id
  )
  let example = null
  const contact = getContact(d.contact_id)
  if (fix && contact && !contact.exclude_learning) {
    try {
      example = addExample({ question: d.question, answer: fix, source: 'correction', contactId: contact.id })
    } catch (err) {
      log.error({ err, draftId: id }, 'gagal menyimpan koreksi sebagai contoh')
    }
  }
  log.info({ draftId: id, rating, correction: Boolean(fix), actor }, 'balasan otomatis dinilai')
  emit(d)
  return { draft: presentDraft(getRow(id)), exampleId: example?.id ?? null }
}

/** Tingkat 👎 pada N balasan otomatis terakhir yang sudah dinilai. */
export function thumbsStats(window = 50) {
  const db = getDb()
  const rows = db
    .prepare(`SELECT rating FROM drafts WHERE status = 'otomatis' AND rating IS NOT NULL ORDER BY rated_at DESC, id DESC LIMIT ?`)
    .all(window)
  const down = rows.filter((r) => r.rating === 'down').length
  const sent = db.prepare(`SELECT COUNT(*) n FROM drafts WHERE status = 'otomatis'`).get().n
  const unrated = db.prepare(`SELECT COUNT(*) n FROM drafts WHERE status = 'otomatis' AND rating IS NULL`).get().n
  const today = db
    .prepare(`SELECT COUNT(*) n FROM drafts WHERE status = 'otomatis' AND decided_at >= ?`)
    .get(Math.floor(new Date().setHours(0, 0, 0, 0) / 1000)).n
  return {
    count: rows.length,
    window,
    up: rows.length - down,
    down,
    downRate: rows.length ? Math.round((down / rows.length) * 1000) / 10 : null,
    sent,
    unrated,
    today
  }
}
