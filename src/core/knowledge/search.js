// Pencarian knowledge: FTS5 (BM25), cosine embedding, atau hybrid (gabungan skor).
// Embedding opsional; jika tidak dikonfigurasi atau gagal, otomatis FTS5 saja.
import { getDb } from '../../db/index.js'
import { embed, embeddingInfo, cosine, fromBlob } from '../ai/embeddings.js'
import { logger } from '../../logger.js'

const log = logger.child({ mod: 'search' })

// Kata umum Bahasa Indonesia (dan sedikit Inggris) yang tidak membantu pencarian.
const STOPWORDS = new Set(
  (
    'yang dan di ke dari ini itu dengan untuk pada adalah ada atau juga tidak bisa akan sudah saya kamu anda kak kakak ' +
    'aku kami kita mau ingin apa apakah bagaimana gimana berapa kapan dimana mana siapa kenapa mengapa ya yah dong deh sih ' +
    'kah lah nya min admin halo hai hi selamat pagi siang sore malam tolong mohon terima kasih makasih gan sis bang mas mbak ' +
    'the a an of to is are and or in on for with what how can i you'
  ).split(/\s+/)
)

export const fold = (t) => String(t || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')

/**
 * Stemming ringan Bahasa Indonesia (konservatif): buang partikel/kepemilikan,
 * akhiran turunan, lalu awalan, selama sisa kata minimal 4 huruf. Karena index
 * memakai trigram (substring), kata dasar cukup "mirip" untuk cocok.
 */
export function stem(word) {
  let w = word
  const cut = (re, min = 4) => {
    const m = w.match(re)
    if (m && w.length - m[0].length >= min) {
      w = re.source.startsWith('^') ? w.slice(m[0].length) : w.slice(0, -m[0].length)
      return true
    }
    return false
  }
  cut(/(lah|kah|pun|tah)$/)
  cut(/(nya|ku|mu)$/)
  if (!cut(/(kan|an)$/)) cut(/i$/, 5)
  cut(/^(meng|meny|mem|men|me|peng|peny|pem|pen|pe|ber|be|ter|di|ke|se)/)
  return w
}

/** Kata kunci dari pertanyaan: tanpa stopword, sudah di-stem, minimal 3 huruf (syarat trigram). */
export function queryTerms(text) {
  const words = (fold(text).match(/[\p{L}\p{N}]+/gu) || [])
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
    .map(stem)
    .filter((w) => w.length >= 3)
  return [...new Set(words)].slice(0, 24)
}

/** Ubah pertanyaan bebas menjadi query FTS5 yang aman (OR antar kata kunci, dikutip). */
export function buildFtsQuery(text) {
  const terms = queryTerms(text)
  if (!terms.length) return null
  return terms.map((w) => `"${w}"`).join(' OR ')
}

/**
 * Skor FTS 0–1. BM25 mentah tidak stabil untuk knowledge yang kecil (IDF bisa ~0),
 * jadi skor utama = porsi kata kunci yang muncul di potongan, ditambah peringkat BM25 relatif.
 */
function ftsScores(rows, terms) {
  const best = Math.max(...rows.map((r) => -r.rank), 0)
  return rows.map((r) => {
    const text = fold(r.text)
    const hit = terms.filter((t) => text.includes(t)).length
    const coverage = terms.length ? hit / terms.length : 0
    const rel = best > 0 ? Math.max(0, -r.rank) / best : 0
    return { ...r, fts: 0.75 * coverage + 0.25 * rel }
  })
}

function ftsSearch(query, limit) {
  const q = buildFtsQuery(query)
  if (!q) return []
  try {
    const rows = getDb()
      .prepare(
        `SELECT k.id, k.source_id, k.idx, k.text, s.title AS source_title, s.type AS source_type, bm25(knowledge_fts) AS rank
         FROM knowledge_fts
         JOIN knowledge_chunks k ON k.id = knowledge_fts.rowid
         JOIN knowledge_sources s ON s.id = k.source_id
         WHERE knowledge_fts MATCH ? AND s.enabled = 1
         ORDER BY rank LIMIT ?`
      )
      .all(q, limit)
    return ftsScores(rows, queryTerms(query))
  } catch (err) {
    log.warn({ err: err.message, q }, 'query FTS gagal')
    return []
  }
}

function vectorSearch(vec, model, limit) {
  const rows = getDb()
    .prepare(
      `SELECT k.id, k.source_id, k.idx, k.text, k.embedding, s.title AS source_title, s.type AS source_type
       FROM knowledge_chunks k JOIN knowledge_sources s ON s.id = k.source_id
       WHERE s.enabled = 1 AND k.embed_model = ? AND k.embedding IS NOT NULL`
    )
    .all(model)
  return rows
    .map(({ embedding, ...r }) => ({ ...r, cos: Math.max(0, cosine(vec, fromBlob(embedding))) }))
    .sort((a, b) => b.cos - a.cos)
    .slice(0, limit)
}

/**
 * Cari potongan knowledge paling relevan.
 * @returns {Promise<{mode:'fts'|'embedding'|'hybrid', results:Array, warning?:string}>}
 *   results: { chunkId, sourceId, sourceTitle, sourceType, idx, text, score, fts?, cos? }
 */
export async function searchKnowledge(query, { limit = 5, minScore = 0.05 } = {}) {
  const info = embeddingInfo()
  const pool = Math.max(limit * 4, 20)
  const fts = ftsSearch(query, pool)
  let vec = []
  let warning
  if (info.enabled) {
    try {
      const { vectors } = await embed([String(query).slice(0, 4000)])
      vec = vectorSearch(vectors[0], info.model, pool)
    } catch (err) {
      warning = `Embedding gagal (${err.message}); memakai pencarian kata kunci.`
      log.warn({ err: err.message }, 'embedding query gagal, pakai FTS5')
    }
  }

  const merged = new Map()
  for (const r of fts) merged.set(r.id, { ...r, cos: 0 })
  for (const r of vec) merged.set(r.id, { ...(merged.get(r.id) || { ...r, fts: 0 }), cos: r.cos })
  const mode = vec.length && fts.length ? 'hybrid' : vec.length ? 'embedding' : 'fts'
  const results = [...merged.values()]
    .map((r) => ({
      chunkId: r.id,
      sourceId: r.source_id,
      sourceTitle: r.source_title,
      sourceType: r.source_type,
      idx: r.idx,
      text: r.text,
      fts: Number((r.fts || 0).toFixed(3)),
      cos: vec.length ? Number((r.cos || 0).toFixed(3)) : undefined,
      score: Number((vec.length ? 0.65 * (r.cos || 0) + 0.35 * (r.fts || 0) : r.fts || 0).toFixed(3))
    }))
    .filter((r) => r.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
  return { mode: info.enabled && vec.length ? mode : 'fts', results, warning }
}
