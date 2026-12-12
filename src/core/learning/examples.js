// Contoh chat (bahan belajar): pasangan "pesan pelanggan → balasan CS manusia".
// Sumber: chat live (balasan dari HP atau dashboard), import ekspor chat, dan
// (fase 5–6) draf yang diedit / koreksi 👎.
import crypto from 'node:crypto'
import { getDb } from '../../db/index.js'
import { getContact } from '../../db/repo.js'
import { bus } from '../../events.js'
import { logger } from '../../logger.js'
import { embed, embeddingInfo, cosine, toBlob, fromBlob } from '../ai/embeddings.js'
import { buildFtsQuery, queryTerms, fold } from '../knowledge/search.js'
import { getLearningSettings } from './settings.js'

const log = logger.child({ mod: 'examples' })
const now = () => Math.floor(Date.now() / 1000)

export const EXAMPLE_SOURCES = ['live', 'import', 'edit', 'correction']
const MAX_LEN = 2000
// Balasan beberapa bubble dianggap satu jawaban selama jedanya tidak lebih dari ini.
const BUBBLE_GAP_SEC = 60 * 60

// ---------- pembentukan pasangan (fungsi murni) ----------
/**
 * Bentuk pasangan tanya-jawab dari urutan pesan.
 * - Beberapa pesan pelanggan berturut-turut digabung menjadi satu pertanyaan
 *   (pesan yang jauh lebih lama dari pesan pelanggan terakhir dibuang).
 * - Balasan manusia berikutnya (bisa beberapa bubble) menjadi jawaban.
 * - Pasangan dengan jeda balasan > maxGapHours diabaikan.
 * - Pesan dengan role lain (mis. balasan bot) memutus urutan tanpa membentuk pasangan.
 * @param {{role:'customer'|'business'|'other', text:string, ts:number, id?:any}[]} msgs urut waktu
 * @returns {{pairs: object[], skipped: number}}
 */
export function buildPairs(msgs, { maxGapHours = 12 } = {}) {
  const maxGap = maxGapHours * 3600
  const pairs = []
  let skipped = 0
  let q = []
  let a = []
  let ignoring = false // balasan bisnis setelah jeda terlalu lama: abaikan sampai pelanggan bicara lagi

  const finish = () => {
    if (a.length) {
      const question = joinText(q)
      const answer = joinText(a)
      if (question && answer) {
        pairs.push({
          question,
          answer,
          qTs: q[q.length - 1].ts,
          aTs: a[0].ts,
          questionIds: q.map((m) => m.id),
          answerIds: a.map((m) => m.id),
          answerFirstId: a[0].id,
          answerLastId: a[a.length - 1].id
        })
      } else {
        skipped++
      }
    }
    q = []
    a = []
  }

  for (const m of msgs) {
    if (m.role === 'customer') {
      if (a.length) finish()
      ignoring = false
      q.push(m)
      // Pertanyaan lama yang tidak pernah dijawab tidak ikut digabung.
      q = q.filter((x) => m.ts - x.ts <= maxGap)
    } else if (m.role === 'business') {
      if (ignoring) continue
      if (!q.length) continue // pesan proaktif tanpa pertanyaan
      if (!a.length) {
        if (m.ts - q[q.length - 1].ts > maxGap) {
          skipped++
          q = []
          ignoring = true
          continue
        }
        a.push(m)
      } else if (m.ts - a[a.length - 1].ts <= BUBBLE_GAP_SEC) {
        a.push(m)
      } else {
        finish()
        ignoring = true
      }
    } else {
      finish()
      q = []
      ignoring = false
    }
  }
  finish()
  return { pairs, skipped }
}

function joinText(list) {
  return list
    .map((m) => String(m.text || '').trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, MAX_LEN)
}

export function pairHash(question, answer) {
  const norm = (s) => fold(s).replace(/\s+/g, ' ').trim()
  return crypto.createHash('sha1').update(`${norm(question)}\u0000${norm(answer)}`).digest('hex')
}

// ---------- simpan ----------
function emitUpdate() {
  bus.emit('learning:update', { examples: true })
}

/**
 * Simpan banyak contoh sekaligus (import). Duplikat (hash sama) dilewati.
 * @returns {{inserted:number, duplicates:number}}
 */
export function insertExamples(pairs, { source, contactId = null, importId = null } = {}) {
  if (!EXAMPLE_SOURCES.includes(source)) throw new Error('Sumber contoh tidak dikenal')
  const db = getDb()
  const ins = db.prepare(
    `INSERT OR IGNORE INTO examples(question, answer, source, contact_id, import_id, hash, q_ts, a_ts, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  let inserted = 0
  const t = now()
  db.transaction(() => {
    for (const p of pairs) {
      const r = ins.run(p.question, p.answer, source, contactId, importId, pairHash(p.question, p.answer), p.qTs ?? null, p.aTs ?? null, t, t)
      inserted += r.changes
    }
  })()
  if (inserted) {
    emitUpdate()
    scheduleEmbedding()
  }
  return { inserted, duplicates: pairs.length - inserted }
}

/** Contoh tunggal (mis. draf yang diedit atau koreksi). */
export function addExample({ question, answer, source, contactId = null }) {
  const q = String(question || '').trim().slice(0, MAX_LEN)
  const a = String(answer || '').trim().slice(0, MAX_LEN)
  if (!q || !a) return null
  const r = insertExamples([{ question: q, answer: a, qTs: now(), aTs: now() }], { source, contactId })
  return r.inserted ? getDb().prepare('SELECT * FROM examples WHERE hash = ?').get(pairHash(q, a)) : null
}

/** Ubah pesan DB menjadi masukan buildPairs. */
export function toPairInput(rows) {
  // Pesan "di luar jam kerja" dan spam tidak ikut membentuk pasangan contoh.
  return rows.filter((m) => !m.ignored).map((m) => ({
    id: m.id,
    ts: m.ts,
    text: m.text,
    role: m.direction === 'in' ? 'customer' : m.sender === 'human_phone' || m.sender === 'human_dashboard' ? 'business' : 'other'
  }))
}

/**
 * Dipanggil setiap ada balasan manusia (dari HP atau dashboard) di chat live.
 * Membentuk/memperbarui contoh dari blok tanya-jawab terakhir. Balasan beberapa
 * bubble memperbarui contoh yang sama (kunci: id pesan balasan pertama).
 * @returns {object|null} contoh yang dibuat/diperbarui
 */
export function learnFromLiveReply(contactId, messageId) {
  const contact = getContact(contactId)
  if (!contact || contact.exclude_learning) return null
  const db = getDb()
  const rows = db
    .prepare('SELECT * FROM (SELECT * FROM messages WHERE contact_id = ? AND id <= ? ORDER BY ts DESC, id DESC LIMIT 40) ORDER BY ts ASC, id ASC')
    .all(contactId, messageId)
  const { pairs } = buildPairs(toPairInput(rows), { maxGapHours: getLearningSettings().maxGapHours })
  const last = pairs[pairs.length - 1]
  if (!last || last.answerLastId !== messageId) return null

  const hash = pairHash(last.question, last.answer)
  const t = now()
  const existing = db.prepare('SELECT id FROM examples WHERE answer_msg_id = ?').get(last.answerFirstId)
  try {
    if (existing) {
      db.prepare(
        `UPDATE examples SET question = ?, answer = ?, hash = ?, q_ts = ?, a_ts = ?, embedding = NULL, embed_model = NULL, updated_at = ? WHERE id = ?`
      ).run(last.question, last.answer, hash, last.qTs, last.aTs, t, existing.id)
    } else {
      db.prepare(
        `INSERT INTO examples(question, answer, source, contact_id, answer_msg_id, hash, q_ts, a_ts, created_at, updated_at)
         VALUES(?, ?, 'live', ?, ?, ?, ?, ?, ?, ?)`
      ).run(last.question, last.answer, contactId, last.answerFirstId, hash, last.qTs, last.aTs, t, t)
    }
  } catch (err) {
    // Pasangan yang sama persis sudah ada (mis. dari import): tidak perlu disimpan lagi.
    if (String(err.code).startsWith('SQLITE_CONSTRAINT')) return null
    throw err
  }
  emitUpdate()
  scheduleEmbedding()
  return db.prepare('SELECT * FROM examples WHERE answer_msg_id = ?').get(last.answerFirstId)
}

// ---------- embedding (opsional) ----------
let embedTimer = null
let embedding = null

/** Beri vektor ke contoh yang belum punya (atau dibuat model lain). Dijalankan di latar. */
export function scheduleEmbedding(delayMs = 2000) {
  if (!embeddingInfo().enabled || embedTimer) return
  embedTimer = setTimeout(() => {
    embedTimer = null
    embedPendingExamples().catch((err) => log.warn({ err: err.message }, 'embedding contoh gagal'))
  }, delayMs)
  embedTimer.unref?.()
}

export async function embedPendingExamples({ onProgress } = {}) {
  if (embedding) return embedding
  embedding = (async () => {
    const info = embeddingInfo()
    if (!info.enabled) return { done: 0, total: 0 }
    const db = getDb()
    const rows = db.prepare('SELECT id, question FROM examples WHERE embed_model IS NULL OR embed_model != ? ORDER BY id').all(info.model)
    const upd = db.prepare('UPDATE examples SET embedding = ?, embed_model = ? WHERE id = ?')
    let done = 0
    for (let i = 0; i < rows.length; i += 32) {
      const part = rows.slice(i, i + 32)
      const { vectors, model } = await embed(part.map((r) => r.question.slice(0, 4000)))
      db.transaction(() => part.forEach((r, j) => upd.run(toBlob(vectors[j]), model, r.id)))()
      done += part.length
      onProgress?.(done, rows.length)
    }
    return { done, total: rows.length }
  })()
  try {
    return await embedding
  } finally {
    embedding = null
  }
}

export function countPendingExampleEmbeddings() {
  const info = embeddingInfo()
  if (!info.enabled) return 0
  return getDb().prepare('SELECT COUNT(*) n FROM examples WHERE embed_model IS NULL OR embed_model != ?').get(info.model).n
}

// ---------- pencarian contoh mirip (untuk prompt agen) ----------
const ACTIVE = '(c.id IS NULL OR c.exclude_learning = 0)'

/**
 * Cari contoh paling mirip dengan pesan pelanggan. Contoh unggulan (⭐) diprioritaskan.
 * @returns {Promise<{id, question, answer, starred, score}[]>}
 */
export async function searchExamples(query, { limit = 5, minScore = 0.2 } = {}) {
  const db = getDb()
  const terms = queryTerms(query)
  const fq = buildFtsQuery(query)
  const merged = new Map()

  if (fq) {
    try {
      const rows = db
        .prepare(
          `SELECT e.id, e.question, e.answer, e.starred FROM examples_fts
           JOIN examples e ON e.id = examples_fts.rowid
           LEFT JOIN contacts c ON c.id = e.contact_id
           WHERE examples_fts MATCH ? AND ${ACTIVE}
           ORDER BY bm25(examples_fts, 1.0, 0.3) LIMIT 60`
        )
        .all(fq)
      for (const r of rows) {
        const qt = fold(r.question)
        const at = fold(r.answer)
        const covQ = terms.filter((t) => qt.includes(t)).length / terms.length
        const covA = terms.filter((t) => at.includes(t)).length / terms.length
        merged.set(r.id, { ...r, fts: 0.75 * covQ + 0.25 * covA, cos: 0 })
      }
    } catch (err) {
      log.warn({ err: err.message }, 'query FTS contoh gagal')
    }
  }

  const info = embeddingInfo()
  let usedVec = false
  if (info.enabled) {
    try {
      const { vectors } = await embed([String(query).slice(0, 4000)])
      const rows = db
        .prepare(
          `SELECT e.id, e.question, e.answer, e.starred, e.embedding FROM examples e
           LEFT JOIN contacts c ON c.id = e.contact_id
           WHERE e.embed_model = ? AND e.embedding IS NOT NULL AND ${ACTIVE}`
        )
        .all(info.model)
      usedVec = rows.length > 0
      for (const { embedding: blob, ...r } of rows) {
        const cos = Math.max(0, cosine(vectors[0], fromBlob(blob)))
        merged.set(r.id, { ...(merged.get(r.id) || { ...r, fts: 0 }), cos })
      }
    } catch (err) {
      log.warn({ err: err.message }, 'embedding query contoh gagal, pakai FTS5')
    }
  }

  return [...merged.values()]
    .map((r) => {
      const base = usedVec ? 0.65 * r.cos + 0.35 * r.fts : r.fts
      return { id: r.id, question: r.question, answer: r.answer, starred: Boolean(r.starred), score: Number((base + (r.starred ? 0.1 : 0)).toFixed(3)) }
    })
    .filter((r) => r.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}

// ---------- halaman Contoh ----------
/**
 * @param {{search?:string, filter?:'semua'|'unggulan'|'live'|'import'|'edit'|'correction', limit?:number, offset?:number}} o
 */
export function listExamples({ search = '', filter = 'semua', limit = 50, offset = 0 } = {}) {
  const where = [ACTIVE]
  const args = []
  if (filter === 'unggulan') where.push('e.starred = 1')
  else if (EXAMPLE_SOURCES.includes(filter)) {
    where.push('e.source = ?')
    args.push(filter)
  }
  const s = search.trim()
  if (s) {
    where.push('(e.question LIKE ? OR e.answer LIKE ?)')
    args.push(`%${s}%`, `%${s}%`)
  }
  const w = where.join(' AND ')
  const db = getDb()
  const total = db.prepare(`SELECT COUNT(*) n FROM examples e LEFT JOIN contacts c ON c.id = e.contact_id WHERE ${w}`).get(...args).n
  const items = db
    .prepare(
      `SELECT e.id, e.question, e.answer, e.source, e.starred, e.contact_id, e.import_id, e.q_ts, e.a_ts, e.created_at,
              c.name AS contact_name, c.phone AS contact_phone
       FROM examples e LEFT JOIN contacts c ON c.id = e.contact_id
       WHERE ${w} ORDER BY e.starred DESC, COALESCE(e.a_ts, e.created_at) DESC, e.id DESC LIMIT ? OFFSET ?`
    )
    .all(...args, Math.min(200, limit), Math.max(0, offset))
  return { items: items.map((r) => ({ ...r, starred: Boolean(r.starred) })), total }
}

export function exampleStats() {
  const db = getDb()
  const base = `FROM examples e LEFT JOIN contacts c ON c.id = e.contact_id WHERE ${ACTIVE}`
  const bySource = Object.fromEntries(EXAMPLE_SOURCES.map((s) => [s, 0]))
  for (const r of db.prepare(`SELECT e.source, COUNT(*) n ${base} GROUP BY e.source`).all()) bySource[r.source] = r.n
  return {
    total: db.prepare(`SELECT COUNT(*) n ${base}`).get().n,
    starred: db.prepare(`SELECT COUNT(*) n ${base} AND e.starred = 1`).get().n,
    bySource,
    excludedContacts: db.prepare('SELECT COUNT(*) n FROM contacts WHERE exclude_learning = 1').get().n
  }
}

export function setStarred(id, starred) {
  const r = getDb().prepare('UPDATE examples SET starred = ?, updated_at = ? WHERE id = ?').run(starred ? 1 : 0, now(), id)
  if (!r.changes) throw Object.assign(new Error('Contoh tidak ditemukan'), { status: 404 })
  emitUpdate()
  return getDb().prepare('SELECT * FROM examples WHERE id = ?').get(id)
}

export function deleteExample(id) {
  const r = getDb().prepare('DELETE FROM examples WHERE id = ?').run(id)
  if (!r.changes) throw Object.assign(new Error('Contoh tidak ditemukan'), { status: 404 })
  emitUpdate()
}

/** Kecualikan / ikutkan lagi kontak sebagai bahan belajar. Contoh lamanya disembunyikan, tidak dihapus. */
export function setContactExcluded(contactId, excluded) {
  const r = getDb().prepare('UPDATE contacts SET exclude_learning = ? WHERE id = ?').run(excluded ? 1 : 0, contactId)
  if (!r.changes) throw Object.assign(new Error('Kontak tidak ditemukan'), { status: 404 })
  emitUpdate()
  return getContact(contactId)
}

/** Sampel contoh untuk merangkum panduan gaya: unggulan dulu, lalu yang terbaru. */
export function sampleExamples(limit = 60) {
  return getDb()
    .prepare(
      `SELECT e.id, e.question, e.answer, e.starred FROM examples e LEFT JOIN contacts c ON c.id = e.contact_id
       WHERE ${ACTIVE} ORDER BY e.starred DESC, COALESCE(e.a_ts, e.created_at) DESC LIMIT ?`
    )
    .all(limit)
}
