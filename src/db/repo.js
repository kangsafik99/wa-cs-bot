// Akses data: settings, kontak, pesan.
import { getDb } from './index.js'

const now = () => Math.floor(Date.now() / 1000)

// ---------- settings ----------
export function getSetting(key, def = null) {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key)
  if (!row) return def
  try {
    return JSON.parse(row.value)
  } catch {
    return def
  }
}

export function setSetting(key, value) {
  getDb()
    .prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value))
}

// ---------- kontak ----------
// Kontak + penanda draf persetujuan yang menunggu (badge "Draf menunggu").
const CONTACT_SELECT = `SELECT contacts.*,
  EXISTS (SELECT 1 FROM drafts d WHERE d.contact_id = contacts.id AND d.kind = 'approval' AND d.status IN ('menunggu','mengirim')) AS pending_draft
  FROM contacts`

export function getContact(id) {
  return getDb().prepare(`${CONTACT_SELECT} WHERE id = ?`).get(id) || null
}

/**
 * Cari kontak berdasarkan LID atau PN. Jika belum ada, buat baru.
 * Jika LID dan PN ternyata menunjuk ke dua baris berbeda (pemetaan baru
 * diketahui belakangan), keduanya digabung ke baris yang lebih lama.
 * @returns {{contact: object, isNew: boolean}}
 */
export function upsertContact(identity, { name } = {}) {
  const db = getDb()
  return db.transaction(() => {
    const byLid = identity.lid ? db.prepare('SELECT * FROM contacts WHERE lid = ?').get(identity.lid) : null
    const byPn = identity.pn ? db.prepare('SELECT * FROM contacts WHERE pn = ?').get(identity.pn) : null
    let row = byLid || byPn
    if (!row && !identity.lid && !identity.pn) {
      row = db.prepare('SELECT * FROM contacts WHERE reply_jid = ?').get(identity.replyJid)
    }

    if (byLid && byPn && byLid.id !== byPn.id) {
      const [keep, drop] = byLid.id < byPn.id ? [byLid, byPn] : [byPn, byLid]
      db.prepare('UPDATE OR IGNORE messages SET contact_id = ? WHERE contact_id = ?').run(keep.id, drop.id)
      db.prepare('UPDATE drafts SET contact_id = ? WHERE contact_id = ?').run(keep.id, drop.id)
      db.prepare('UPDATE examples SET contact_id = ? WHERE contact_id = ?').run(keep.id, drop.id)
      db.prepare('DELETE FROM contacts WHERE id = ?').run(drop.id)
      db.prepare(
        `UPDATE contacts SET
           unread = unread + ?,
           first_seen_at = MIN(first_seen_at, ?),
           last_message_at = MAX(COALESCE(last_message_at, 0), ?)
         WHERE id = ?`
      ).run(drop.unread, drop.first_seen_at, drop.last_message_at || 0, keep.id)
      row = db.prepare('SELECT * FROM contacts WHERE id = ?').get(keep.id)
    }

    if (!row) {
      const info = db
        .prepare(
          `INSERT INTO contacts(lid, pn, phone, reply_jid, name, first_seen_at)
           VALUES(?, ?, ?, ?, ?, ?)`
        )
        .run(identity.lid, identity.pn, identity.phone, identity.replyJid, name || null, now())
      return { contact: getContact(info.lastInsertRowid), isNew: true }
    }

    db.prepare(
      `UPDATE contacts SET
         lid = COALESCE(lid, ?),
         pn = COALESCE(pn, ?),
         phone = COALESCE(?, phone),
         reply_jid = ?,
         name = COALESCE(?, name)
       WHERE id = ?`
    ).run(identity.lid, identity.pn, identity.phone, identity.replyJid, name || null, row.id)
    return { contact: getContact(row.id), isNew: false }
  })()
}

// Filter antrian & label inbox. Closing terisi di fase 8.
export const QUEUE_FILTERS = {
  semua: '1',
  perlu_dibalas: `last_direction = 'in'`,
  draf: `EXISTS (SELECT 1 FROM drafts d WHERE d.contact_id = contacts.id AND d.kind = 'approval' AND d.status IN ('menunggu','mengirim'))`,
  human: `status = 'human'`,
  agent: `status = 'agent'`,
  selesai: `last_direction = 'out'`,
  iklan: `source = 'ad'`,
  hot: 'hot_lead = 1',
  closing: '0'
}

/**
 * Daftar chat untuk inbox.
 * @param {{search?: string, queue?: string, sort?: 'terbaru'|'terlama', limit?: number}} opts
 * sort 'terlama' = yang paling lama menunggu di atas (berguna untuk "Perlu dibalas").
 */
export function listChats({ search = '', queue = 'semua', sort = 'terbaru', limit = 100 } = {}) {
  const where = QUEUE_FILTERS[queue] ?? QUEUE_FILTERS.semua
  const q = `%${search.trim()}%`
  const order =
    sort === 'terlama'
      ? `COALESCE(waiting_since, last_message_at, first_seen_at) ASC`
      : `COALESCE(last_message_at, first_seen_at) DESC`
  return getDb()
    .prepare(
      `${CONTACT_SELECT}
       WHERE (${where}) AND (? = '%%' OR name LIKE ? OR phone LIKE ? OR last_message LIKE ?)
       ORDER BY ${order}
       LIMIT ?`
    )
    .all(q, q, q, q, limit)
}

/** Jumlah per antrian/label untuk panel kiri inbox. */
export function getQueueCounts() {
  const db = getDb()
  const out = {}
  for (const [key, where] of Object.entries(QUEUE_FILTERS)) {
    out[key] = db.prepare(`SELECT COUNT(*) c FROM contacts WHERE ${where}`).get().c
  }
  return out
}

export function setContactStatus(contactId, status, reason = null) {
  if (!['agent', 'human'].includes(status)) throw Object.assign(new Error('Status tidak valid'), { status: 400 })
  getDb()
    .prepare('UPDATE contacts SET status = ?, status_at = ?, status_reason = ? WHERE id = ?')
    .run(status, Math.floor(Date.now() / 1000), status === 'human' ? reason : null, contactId)
  return getContact(contactId)
}

export function countMessages(contactId) {
  return getDb().prepare('SELECT COUNT(*) c FROM messages WHERE contact_id = ?').get(contactId).c
}

export function markRead(contactId) {
  getDb().prepare('UPDATE contacts SET unread = 0 WHERE id = ?').run(contactId)
}

// ---------- pesan ----------
/**
 * Simpan pesan. Duplikat (contact_id + wa_id sama) diabaikan.
 * @returns {object|null} baris pesan, atau null jika duplikat
 */
export function insertMessage(m) {
  const db = getDb()
  return db.transaction(() => {
    const info = db
      .prepare(
        `INSERT OR IGNORE INTO messages(contact_id, wa_id, direction, sender, type, text, ts, status, raw, draft_id, ignored, created_at)
         VALUES(@contactId, @waId, @direction, @sender, @type, @text, @ts, @status, @raw, @draftId, @ignored, @createdAt)`
      )
      .run({
        contactId: m.contactId,
        waId: m.waId ?? null,
        direction: m.direction,
        sender: m.sender,
        type: m.type ?? null,
        text: m.text ?? '',
        ts: m.ts ?? now(),
        status: m.status ?? null,
        raw: m.raw ?? null,
        draftId: m.draftId ?? null,
        ignored: m.ignored ?? null,
        createdAt: now()
      })
    if (info.changes === 0) return null
    // Pesan "di luar jam kerja" tidak dihitung sebagai balasan: chat tetap menunggu.
    if (m.ignored === 'hours') {
      db.prepare('UPDATE contacts SET last_message_at = MAX(COALESCE(last_message_at, 0), ?) WHERE id = ?').run(m.ts ?? now(), m.contactId)
      return getMessage(info.lastInsertRowid)
    }
    const preview = (m.text || (m.type ? `[${m.type}]` : '')).slice(0, 200)
    const ts = m.ts ?? now()
    const inbound = m.direction === 'in' ? 1 : 0
    // Pesan yang lebih tua dari pesan terakhir (mis. history sync) tidak mengubah
    // pratinjau/arah terakhir maupun waktu tunggu.
    db.prepare(
      `UPDATE contacts SET
         last_message = CASE WHEN @ts >= COALESCE(last_message_at, 0) THEN @preview ELSE last_message END,
         last_direction = CASE WHEN @ts >= COALESCE(last_message_at, 0) THEN @dir ELSE last_direction END,
         waiting_since = CASE
           WHEN @ts < COALESCE(last_message_at, 0) THEN waiting_since
           WHEN @inbound = 1 THEN COALESCE(waiting_since, @ts)
           ELSE NULL END,
         last_message_at = MAX(COALESCE(last_message_at, 0), @ts),
         -- Balasan CS manusia (dari HP/dashboard) berarti chat sudah dibaca; balasan bot tidak.
         unread = CASE WHEN @inbound = 1 THEN unread + 1
                       WHEN @human = 1 AND @ts >= COALESCE(last_message_at, 0) THEN 0 ELSE unread END
       WHERE id = @id`
    ).run({ ts, preview, dir: m.direction, inbound, human: m.sender?.startsWith('human_') ? 1 : 0, id: m.contactId })
    return getMessage(info.lastInsertRowid)
  })()
}

export function setMessageStatus(id, status, waId) {
  getDb()
    .prepare('UPDATE messages SET status = ?, wa_id = COALESCE(?, wa_id) WHERE id = ?')
    .run(status, waId ?? null, id)
}

/** Cari siapa pengirim pesan keluar berdasarkan ID WhatsApp (untuk deteksi echo setelah restart). */
export function findOutgoingSender(waId) {
  if (!waId) return null
  const row = getDb()
    .prepare(`SELECT sender FROM messages WHERE wa_id = ? AND direction = 'out' AND sender IN ('bot','human_dashboard') LIMIT 1`)
    .get(waId)
  return row?.sender || null
}

// Pesan + status draf asalnya (untuk label "Agen · disetujui/diedit Admin").
const MESSAGE_SELECT = `SELECT m.*, d.status AS draft_status, d.rating AS draft_rating, d.correction AS draft_correction FROM messages m LEFT JOIN drafts d ON d.id = m.draft_id`

export function getMessage(id) {
  return getDb().prepare(`${MESSAGE_SELECT} WHERE m.id = ?`).get(id)
}

export function listMessages(contactId, { before = null, limit = 50 } = {}) {
  const rows = getDb()
    .prepare(
      `${MESSAGE_SELECT} WHERE m.contact_id = ? AND (? IS NULL OR m.id < ?)
       ORDER BY m.id DESC LIMIT ?`
    )
    .all(contactId, before, before, limit)
  return rows.reverse()
}

export function getStats() {
  const db = getDb()
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const since = Math.floor(start.getTime() / 1000)
  return {
    messagesToday: db.prepare(`SELECT COUNT(*) c FROM messages WHERE ts >= ? AND direction = 'in'`).get(since).c,
    humanChats: db.prepare(`SELECT COUNT(*) c FROM contacts WHERE status = 'human'`).get().c,
    needsReply: db.prepare(`SELECT COUNT(*) c FROM contacts WHERE last_direction = 'in'`).get().c,
    outToday: db.prepare(`SELECT COUNT(*) c FROM messages WHERE ts >= ? AND direction = 'out'`).get(since).c,
    autoToday: db.prepare(`SELECT COUNT(*) c FROM drafts WHERE status = 'otomatis' AND decided_at >= ?`).get(since).c,
    pendingDrafts: db.prepare(`SELECT COUNT(*) c FROM drafts WHERE kind = 'approval' AND status = 'menunggu'`).get().c,
    contacts: db.prepare('SELECT COUNT(*) c FROM contacts').get().c,
    leads: db.prepare('SELECT COUNT(*) c FROM contacts WHERE hot_lead = 1').get().c,
    leadsToday: db.prepare('SELECT COUNT(*) c FROM contacts WHERE hot_lead = 1 AND hot_lead_at >= ?').get(since).c
  }
}
