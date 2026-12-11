// Pemotongan teks menjadi potongan ~500–800 token dengan sedikit overlap.
// Estimasi token sederhana: ~4 karakter per token (cukup untuk Bahasa Indonesia/Inggris).
export const CHARS_PER_TOKEN = 4
export const estimateTokens = (s) => Math.ceil(String(s || '').length / CHARS_PER_TOKEN)

const DEFAULTS = { targetTokens: 600, maxTokens: 800, overlapTokens: 80 }

/** Rapikan spasi tanpa menghilangkan batas paragraf. */
export function normalizeText(s) {
  return String(s || '')
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function splitLong(unit, maxChars) {
  if (unit.length <= maxChars) return [unit]
  // Pecah per kalimat dulu, lalu per kata jika masih kepanjangan.
  const sentences = unit.split(/(?<=[.!?;:])\s+/)
  const out = []
  let buf = ''
  const pushWords = (s) => {
    let cur = ''
    for (const w of s.split(/\s+/)) {
      if (w.length > maxChars) {
        if (cur) out.push(cur)
        for (let i = 0; i < w.length; i += maxChars) out.push(w.slice(i, i + maxChars))
        cur = ''
      } else if ((cur + ' ' + w).trim().length > maxChars) {
        out.push(cur)
        cur = w
      } else cur = (cur + ' ' + w).trim()
    }
    if (cur) out.push(cur)
  }
  for (const s of sentences) {
    if (s.length > maxChars) {
      if (buf) out.push(buf)
      buf = ''
      pushWords(s)
    } else if ((buf + ' ' + s).trim().length > maxChars) {
      out.push(buf)
      buf = s
    } else buf = (buf + ' ' + s).trim()
  }
  if (buf) out.push(buf)
  return out
}

function tail(text, chars) {
  if (text.length <= chars) return text
  const cut = text.slice(-chars)
  const sp = cut.indexOf(' ')
  return sp > 0 && sp < chars / 2 ? cut.slice(sp + 1) : cut
}

/**
 * Potong teks bebas. Mengembalikan array string.
 * @param {string} text
 * @param {{targetTokens?:number, maxTokens?:number, overlapTokens?:number}} opts
 */
export function chunkText(text, opts = {}) {
  const { targetTokens, maxTokens, overlapTokens } = { ...DEFAULTS, ...opts }
  const target = targetTokens * CHARS_PER_TOKEN
  const max = maxTokens * CHARS_PER_TOKEN
  const overlap = overlapTokens * CHARS_PER_TOKEN
  const clean = normalizeText(text)
  if (!clean) return []

  const units = clean.split(/\n\s*\n/).flatMap((p) => splitLong(p.trim(), max - overlap)).filter(Boolean)
  const chunks = []
  let buf = ''
  for (const u of units) {
    const joined = buf ? `${buf}\n\n${u}` : u
    if (buf && joined.length > target) {
      chunks.push(buf)
      const prev = tail(buf, overlap)
      buf = prev && prev.length + u.length + 2 <= max ? `${prev}\n\n${u}` : u
    } else {
      buf = joined
    }
  }
  if (buf) chunks.push(buf)
  return chunks
}

/** FAQ: setiap pasangan tanya-jawab utuh (tidak dipotong di tengah), dikelompokkan sampai target. */
export function chunkFaq(pairs, opts = {}) {
  const { targetTokens, maxTokens } = { ...DEFAULTS, ...opts }
  const target = targetTokens * CHARS_PER_TOKEN
  const items = (pairs || [])
    .map((p) => ({ q: normalizeText(p.q), a: normalizeText(p.a) }))
    .filter((p) => p.q && p.a)
    .flatMap((p) => {
      const t = `T: ${p.q}\nJ: ${p.a}`
      return t.length > maxTokens * CHARS_PER_TOKEN ? chunkText(t, opts) : [t]
    })
  const chunks = []
  let buf = ''
  for (const t of items) {
    const joined = buf ? `${buf}\n\n${t}` : t
    if (buf && joined.length > target) {
      chunks.push(buf)
      buf = t
    } else buf = joined
  }
  if (buf) chunks.push(buf)
  return chunks
}
