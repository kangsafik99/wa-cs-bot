// Provider embedding (terpisah dari provider chat; Anthropic tidak punya API embedding).
//   type 'none'   → tidak ada embedding, pencarian memakai FTS5 (BM25) saja
//   type 'openai' → SDK resmi OpenAI
//   type 'custom' → endpoint /embeddings kompatibel OpenAI (base URL + key + model)
// Jika embedding gagal, pencarian otomatis kembali ke FTS5.
import OpenAI from 'openai'
import { getEmbeddingConfig } from './settings.js'
import { AiError, toAiError } from './errors.js'

let source = getEmbeddingConfig
let customEmbedder = null

/** Untuk tes: ganti konfigurasi dan/atau fungsi embed. */
export function setEmbeddingSource({ config, embedder } = {}) {
  source = config || getEmbeddingConfig
  customEmbedder = embedder || null
}

export function embeddingInfo() {
  const c = source()
  const enabled = c.type !== 'none' && Boolean(c.model) && (c.type === 'custom' ? Boolean(c.baseUrl) : Boolean(c.apiKey))
  return { enabled, type: c.type, model: enabled ? c.model : null }
}

function client(c) {
  return new OpenAI({ apiKey: c.apiKey || 'tidak-dipakai', baseURL: c.type === 'custom' ? c.baseUrl : c.baseUrl || undefined, timeout: 60_000, maxRetries: 1 })
}

/**
 * Buat vektor untuk daftar teks. Mengembalikan { vectors: Float32Array[], model }.
 * Dipanggil per batch kecil supaya tidak melewati batas ukuran request.
 */
export async function embed(texts, { config } = {}) {
  const c = config || source()
  const info = config ? { enabled: true, model: c.model } : embeddingInfo()
  if (!info.enabled) throw new AiError('config', 'Embedding belum dikonfigurasi')
  if (customEmbedder) return { vectors: (await customEmbedder(texts)).map((v) => Float32Array.from(v)), model: c.model }

  const api = client(c)
  const vectors = []
  const BATCH = 64
  for (let i = 0; i < texts.length; i += BATCH) {
    const part = texts.slice(i, i + BATCH)
    let res
    try {
      res = await api.embeddings.create({ model: c.model, input: part })
    } catch (err) {
      throw toAiError(err)
    }
    const sorted = [...res.data].sort((a, b) => a.index - b.index)
    if (sorted.length !== part.length) throw new AiError('empty', 'Jumlah vektor tidak sesuai jumlah teks')
    for (const d of sorted) vectors.push(Float32Array.from(d.embedding))
  }
  return { vectors, model: c.model }
}

export function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0
}

export const toBlob = (vec) => Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength)
export const fromBlob = (buf) => (buf ? new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)) : null)

/** Tes konfigurasi embedding dari dashboard. */
export async function testEmbedding(c) {
  const started = Date.now()
  try {
    const { vectors } = await embed(['tes koneksi embedding'], { config: c })
    return { ok: true, ms: Date.now() - started, dimensions: vectors[0].length }
  } catch (raw) {
    const err = toAiError(raw)
    return { ok: false, ms: Date.now() - started, error: err.message }
  }
}
