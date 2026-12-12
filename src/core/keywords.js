// Pencocokan kata kunci per kata utuh, tanpa beda huruf besar/kecil.
// "admin" cocok dengan "Admin?" atau "mau ke admin", tapi tidak dengan "administrasi".
// Kata kunci boleh lebih dari satu kata ("hubungi cs"); spasi di pesan dinormalkan.

const norm = (s) => String(s || '').toLowerCase().normalize('NFKC').replace(/\s+/g, ' ').trim()
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const cache = new Map()

function regexFor(kw) {
  let re = cache.get(kw)
  if (!re) {
    // Batas kata Unicode: bukan huruf/angka di kiri dan kanan.
    re = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRe(kw).replace(/ /g, '\\s+')}(?:$|[^\\p{L}\\p{N}])`, 'u')
    if (cache.size > 500) cache.clear()
    cache.set(kw, re)
  }
  return re
}

/** Kata kunci pertama yang muncul di teks (sebagai kata utuh), atau null. */
export function findKeyword(text, keywords = []) {
  const t = norm(text)
  if (!t) return null
  for (const raw of keywords) {
    const kw = norm(raw)
    if (kw && regexFor(kw).test(t)) return raw
  }
  return null
}

/** Rapikan daftar kata kunci dari input dashboard (array atau teks dipisah koma/baris). */
export function normalizeKeywords(v, { max = 100, maxLen = 60 } = {}) {
  const list = Array.isArray(v) ? v : String(v || '').split(/[,\n]/)
  const out = []
  for (const raw of list) {
    const k = norm(raw).slice(0, maxLen)
    if (k && !out.includes(k)) out.push(k)
    if (out.length >= max) break
  }
  return out
}
