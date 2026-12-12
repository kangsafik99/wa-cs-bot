// Sumber knowledge: teks, FAQ, PDF, DOCX, URL → potongan → index (FTS5 + embedding jika ada).
import fs from 'node:fs'
import path from 'node:path'
import { getDb } from '../../db/index.js'
import { config } from '../../config.js'
import { bus } from '../../events.js'
import { logger } from '../../logger.js'
import { chunkText, chunkFaq, estimateTokens, normalizeText } from './chunk.js'
import { extractPdf, extractDocx, fetchUrl } from './extract.js'
import { embed, embeddingInfo, toBlob } from '../ai/embeddings.js'
import { embedPendingExamples, countPendingExampleEmbeddings } from '../learning/examples.js'

const log = logger.child({ mod: 'knowledge' })
const now = () => Math.floor(Date.now() / 1000)
const fail = (message, status = 400) => Object.assign(new Error(message), { status })

export const SOURCE_TYPES = ['text', 'faq', 'pdf', 'docx', 'url']

// ---------- baca ----------
const SOURCE_COLS = 'id, type, title, url, filename, enabled, status, error, chunk_count, created_at, updated_at'

export function listSources() {
  return getDb().prepare(`SELECT ${SOURCE_COLS}, length(content) AS content_length FROM knowledge_sources ORDER BY updated_at DESC, id DESC`).all()
}

export function getSource(id, { withContent = true } = {}) {
  const row = getDb().prepare(`SELECT ${SOURCE_COLS}${withContent ? ', content' : ''} FROM knowledge_sources WHERE id = ?`).get(id)
  if (!row) return null
  if (withContent && row.type === 'faq') {
    try {
      row.faq = JSON.parse(row.content || '[]')
    } catch {
      row.faq = []
    }
  }
  return row
}

export function getChunks(sourceId) {
  return getDb()
    .prepare('SELECT id, idx, text, tokens, embed_model FROM knowledge_chunks WHERE source_id = ? ORDER BY idx')
    .all(sourceId)
    .map((c) => ({ ...c, embedded: Boolean(c.embed_model) }))
}

export function knowledgeStats() {
  const db = getDb()
  const emb = embeddingInfo()
  const s = db.prepare("SELECT COUNT(*) AS sources, SUM(enabled) AS enabled, SUM(CASE WHEN status='error' THEN 1 ELSE 0 END) AS errors FROM knowledge_sources").get()
  const c = db.prepare('SELECT COUNT(*) AS chunks FROM knowledge_chunks k JOIN knowledge_sources s ON s.id = k.source_id WHERE s.enabled = 1').get()
  const e = emb.enabled ? db.prepare('SELECT COUNT(*) AS n FROM knowledge_chunks WHERE embed_model = ?').get(emb.model).n : 0
  const total = db.prepare('SELECT COUNT(*) AS n FROM knowledge_chunks').get().n
  return {
    sources: s.sources || 0,
    enabledSources: s.enabled || 0,
    errorSources: s.errors || 0,
    chunks: c.chunks || 0,
    totalChunks: total,
    embeddedChunks: e,
    embedding: emb,
    // hybrid jika embedding aktif dan ada vektor dengan model yang sama
    searchMode: emb.enabled && e > 0 ? 'hybrid' : 'fts',
    needsReindex: emb.enabled && (e < total || countPendingExampleEmbeddings() > 0),
    reindex: { ...reindexState }
  }
}

function emitUpdate(id) {
  const src = id ? getSource(id, { withContent: false }) : null
  bus.emit('knowledge:update', { id, source: src, stats: knowledgeStats() })
}

// ---------- tulis ----------
function insertSource({ type, title, content = '', url = null, filename = null }) {
  const t = now()
  const info = getDb()
    .prepare(
      `INSERT INTO knowledge_sources(type, title, content, url, filename, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`
    )
    .run(type, title, content, url, filename, t, t)
  return Number(info.lastInsertRowid)
}

function cleanFaq(faq) {
  if (!Array.isArray(faq)) throw fail('FAQ harus berupa daftar tanya-jawab')
  const pairs = faq
    .map((p) => ({ q: String(p?.q ?? '').trim().slice(0, 2000), a: String(p?.a ?? '').trim().slice(0, 8000) }))
    .filter((p) => p.q && p.a)
  if (!pairs.length) throw fail('Isi minimal satu pasangan tanya-jawab')
  if (pairs.length > 1000) throw fail('Maksimal 1000 pasangan per sumber FAQ')
  return pairs
}

const titleOf = (t, def) => String(t ?? '').trim().slice(0, 200) || def

/** Tambah sumber teks / FAQ / URL. Index berjalan di latar belakang. */
export function createSource(input = {}) {
  const type = input.type
  if (!['text', 'faq', 'url'].includes(type)) throw fail('Jenis sumber tidak dikenal')
  let id
  if (type === 'text') {
    const content = normalizeText(input.content).slice(0, 500_000)
    if (!content) throw fail('Teks tidak boleh kosong')
    id = insertSource({ type, title: titleOf(input.title, content.slice(0, 60)), content })
  } else if (type === 'faq') {
    const pairs = cleanFaq(input.faq)
    id = insertSource({ type, title: titleOf(input.title, 'FAQ'), content: JSON.stringify(pairs) })
  } else {
    const url = String(input.url || '').trim()
    try {
      const u = new URL(url)
      if (!['http:', 'https:'].includes(u.protocol)) throw new Error()
    } catch {
      throw fail('URL tidak valid (harus diawali http:// atau https://)')
    }
    id = insertSource({ type, title: titleOf(input.title, url), url })
  }
  scheduleIndex(id)
  return getSource(id, { withContent: false })
}

/** Tambah sumber dari file upload (PDF/DOCX). Teks diekstrak dulu agar error langsung terlihat. */
export async function createSourceFromFile({ buffer, originalname, mimetype, title }) {
  const name = String(originalname || 'dokumen').slice(0, 200)
  const ext = path.extname(name).toLowerCase()
  let type
  if (ext === '.pdf' || mimetype === 'application/pdf') type = 'pdf'
  else if (ext === '.docx' || mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') type = 'docx'
  else throw fail('Hanya file PDF atau Word (.docx) yang didukung')
  const { text } = type === 'pdf' ? await extractPdf(buffer) : await extractDocx(buffer)
  const id = insertSource({ type, title: titleOf(title, name), content: text.slice(0, 2_000_000), filename: name })
  // Simpan file asli (data/uploads, ikut volume persisten).
  try {
    const dir = path.join(config.dataDir, 'uploads', 'knowledge')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, `${id}${ext || (type === 'pdf' ? '.pdf' : '.docx')}`), buffer)
  } catch (err) {
    log.warn({ err: err.message }, 'gagal menyimpan file upload (tidak fatal)')
  }
  scheduleIndex(id)
  return getSource(id, { withContent: false })
}

export function updateSource(id, input = {}) {
  const src = getSource(id)
  if (!src) throw fail('Sumber tidak ditemukan', 404)
  const sets = []
  const vals = []
  let reindex = false
  if (input.title !== undefined) {
    sets.push('title = ?')
    vals.push(titleOf(input.title, src.title))
  }
  if (input.enabled !== undefined) {
    sets.push('enabled = ?')
    vals.push(input.enabled ? 1 : 0)
  }
  if (input.content !== undefined && ['text', 'pdf', 'docx', 'url'].includes(src.type)) {
    const content = normalizeText(input.content).slice(0, 2_000_000)
    if (!content) throw fail('Isi tidak boleh kosong')
    if (content !== src.content) {
      sets.push('content = ?')
      vals.push(content)
      reindex = true
    }
  }
  if (input.faq !== undefined && src.type === 'faq') {
    const json = JSON.stringify(cleanFaq(input.faq))
    if (json !== src.content) {
      sets.push('content = ?')
      vals.push(json)
      reindex = true
    }
  }
  if (input.url !== undefined && src.type === 'url') {
    const url = String(input.url).trim()
    if (url !== src.url) {
      try {
        new URL(url)
      } catch {
        throw fail('URL tidak valid')
      }
      sets.push('url = ?', "content = ''")
      vals.push(url)
      reindex = true
    }
  }
  if (sets.length) {
    sets.push('updated_at = ?')
    vals.push(now())
    getDb().prepare(`UPDATE knowledge_sources SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
  }
  if (reindex) scheduleIndex(id, { keepContent: true })
  else emitUpdate(id)
  return getSource(id, { withContent: false })
}

export function deleteSource(id) {
  const src = getSource(id, { withContent: false })
  if (!src) throw fail('Sumber tidak ditemukan', 404)
  getDb().prepare('DELETE FROM knowledge_sources WHERE id = ?').run(id)
  if (src.filename) {
    const dir = path.join(config.dataDir, 'uploads', 'knowledge')
    for (const ext of ['.pdf', '.docx']) fs.rm(path.join(dir, `${id}${ext}`), { force: true }, () => {})
  }
  bus.emit('knowledge:update', { id, deleted: true, stats: knowledgeStats() })
}

/** Ambil ulang isi URL lalu index ulang. */
export function refetchSource(id) {
  const src = getSource(id, { withContent: false })
  if (!src) throw fail('Sumber tidak ditemukan', 404)
  if (src.type !== 'url') throw fail('Hanya sumber URL yang bisa diambil ulang')
  scheduleIndex(id, { refetch: true })
  return getSource(id, { withContent: false })
}

// ---------- index ----------
const running = new Map() // id → Promise (index per sumber berjalan berurutan)

export function scheduleIndex(id, opts = {}) {
  const prev = running.get(id) || Promise.resolve()
  const p = prev
    .catch(() => {})
    .then(() => indexSource(id, opts))
    .catch((err) => log.error({ id, err: err.message }, 'index gagal'))
    .finally(() => {
      if (running.get(id) === p) running.delete(id)
    })
  running.set(id, p)
  return p
}

/** Tunggu semua proses index selesai (untuk tes & shutdown). */
export async function waitForIndexing() {
  while (running.size) await Promise.all([...running.values()])
}

function setStatus(id, status, error = null, extra = {}) {
  const cols = ['status = ?', 'error = ?']
  const vals = [status, error]
  for (const [k, v] of Object.entries(extra)) {
    cols.push(`${k} = ?`)
    vals.push(v)
  }
  getDb().prepare(`UPDATE knowledge_sources SET ${cols.join(', ')} WHERE id = ?`).run(...vals, id)
}

async function embedChunks(rows) {
  const info = embeddingInfo()
  if (!info.enabled || !rows.length) return null
  try {
    const { vectors, model } = await embed(rows.map((r) => r.text))
    const upd = getDb().prepare('UPDATE knowledge_chunks SET embedding = ?, embed_model = ? WHERE id = ?')
    getDb().transaction(() => rows.forEach((r, i) => upd.run(toBlob(vectors[i]), model, r.id)))()
    return null
  } catch (err) {
    log.warn({ err: err.message }, 'embedding gagal, pencarian memakai FTS5')
    return `Embedding gagal (${err.message}); pencarian memakai kata kunci.`
  }
}

export async function indexSource(id, { refetch = false } = {}) {
  let src = getSource(id)
  if (!src) return
  setStatus(id, 'indexing')
  emitUpdate(id)
  try {
    // URL: ambil isi halaman jika belum ada atau diminta ambil ulang.
    if (src.type === 'url' && (refetch || !src.content)) {
      const page = await fetchUrl(src.url)
      const title = src.title === src.url && page.title ? page.title.slice(0, 200) : src.title
      getDb().prepare('UPDATE knowledge_sources SET content = ?, title = ?, updated_at = ? WHERE id = ?').run(page.text.slice(0, 2_000_000), title, now(), id)
      src = getSource(id)
    }
    const texts = src.type === 'faq' ? chunkFaq(src.faq) : chunkText(src.content)
    if (!texts.length) throw fail('Tidak ada teks untuk di-index')

    const db = getDb()
    const ins = db.prepare('INSERT INTO knowledge_chunks(source_id, idx, text, tokens) VALUES (?, ?, ?, ?)')
    const rows = []
    db.transaction(() => {
      db.prepare('DELETE FROM knowledge_chunks WHERE source_id = ?').run(id)
      texts.forEach((t, i) => rows.push({ id: Number(ins.run(id, i, t, estimateTokens(t)).lastInsertRowid), text: t }))
    })()
    const warn = await embedChunks(rows)
    setStatus(id, 'indexed', warn, { chunk_count: rows.length, updated_at: now() })
    log.info({ id, chunks: rows.length }, 'sumber ter-index')
  } catch (err) {
    setStatus(id, 'error', String(err.message || err).slice(0, 500), { updated_at: now() })
    log.warn({ id, err: err.message }, 'gagal index sumber')
  }
  emitUpdate(id)
}

// ---------- bangun ulang index ----------
const reindexState = { running: false, done: 0, total: 0, error: null, finishedAt: null }

/**
 * Bangun ulang index: FTS5 di-rebuild, lalu semua potongan yang vektornya
 * belum ada / dibuat model lain diberi embedding ulang (jika embedding aktif).
 */
export function rebuildIndex() {
  if (reindexState.running) return { ...reindexState }
  const db = getDb()
  db.prepare("INSERT INTO knowledge_fts(knowledge_fts) VALUES ('rebuild')").run()
  db.prepare("INSERT INTO examples_fts(examples_fts) VALUES ('rebuild')").run()
  const info = embeddingInfo()
  if (!info.enabled) {
    // Tanpa embedding: cukup FTS5. Vektor lama dibiarkan (tidak dipakai karena model tidak cocok).
    Object.assign(reindexState, { running: false, done: 0, total: 0, error: null, finishedAt: Date.now() })
    emitUpdate(null)
    return { ...reindexState }
  }
  const rows = db.prepare('SELECT id, text FROM knowledge_chunks WHERE embed_model IS NULL OR embed_model != ? ORDER BY id').all(info.model)
  Object.assign(reindexState, { running: true, done: 0, total: rows.length, error: null, finishedAt: null })
  emitUpdate(null)
  ;(async () => {
    const BATCH = 32
    for (let i = 0; i < rows.length; i += BATCH) {
      const part = rows.slice(i, i + BATCH)
      const warn = await embedChunks(part)
      if (warn) {
        reindexState.error = warn
        break
      }
      reindexState.done += part.length
      emitUpdate(null)
    }
    // Contoh chat juga memakai embedding yang sama.
    if (!reindexState.error) {
      const base = reindexState.done
      try {
        await embedPendingExamples({
          onProgress: (done, total) => {
            reindexState.total = rows.length + total
            reindexState.done = base + done
            emitUpdate(null)
          }
        })
      } catch (err) {
        reindexState.error = `Embedding contoh gagal: ${err.message}`
      }
    }
    reindexState.running = false
    reindexState.finishedAt = Date.now()
    emitUpdate(null)
  })().catch((err) => {
    reindexState.running = false
    reindexState.error = err.message
    emitUpdate(null)
  })
  return { ...reindexState }
}

export function getReindexState() {
  return { ...reindexState }
}
