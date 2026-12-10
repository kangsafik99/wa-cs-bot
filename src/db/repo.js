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
export function getContact(id) {
  return getDb().prepare('SELECT * FROM contacts WHERE id = ?').get(id) || null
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

export function listChats({ search = '', limit = 100 } = {}) {
  const q = `%${search.trim()}%`
  return getDb()
    .prepare(
      `SELECT * FROM contacts
       WHERE (? = '%%' OR name LIKE ? OR phone LIKE ? OR last_message LIKE ?)
       ORDER BY COALESCE(last_message_at, first_seen_at) DESC
       LIMIT ?`
    )
    .all(q, q, q, q, limit)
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
        `INSERT OR IGNORE INTO messages(contact_id, wa_id, direction, sender, type, text, ts, status, raw, created_at)
         VALUES(@contactId, @waId, @direction, @sender, @type, @text, @ts, @status, @raw, @createdAt)`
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
        createdAt: now()
      })
    if (info.changes === 0) return null
    const preview = (m.text || (m.type ? `[${m.type}]` : '')).slice(0, 200)
    db.prepare(
      `UPDATE contacts SET
         last_message_at = MAX(COALESCE(last_message_at, 0), ?),
         last_message = ?,
         unread = unread + ?
       WHERE id = ?`
    ).run(m.ts ?? now(), preview, m.direction === 'in' ? 1 : 0, m.contactId)
    return db.prepare('SELECT * FROM messages WHERE id = ?').get(info.lastInsertRowid)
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

export function listMessages(contactId, { before = null, limit = 50 } = {}) {
  const rows = getDb()
    .prepare(
      `SELECT * FROM messages WHERE contact_id = ? AND (? IS NULL OR id < ?)
       ORDER BY id DESC LIMIT ?`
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
    contacts: db.prepare('SELECT COUNT(*) c FROM contacts').get().c
  }
}
