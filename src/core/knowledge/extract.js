// Ekstraksi teks dari PDF (unpdf), Word .docx (mammoth), dan URL website
// (@mozilla/readability + jsdom).
import dns from 'node:dns/promises'
import net from 'node:net'
import { extractText, getDocumentProxy } from 'unpdf'
import mammoth from 'mammoth'
import { JSDOM, VirtualConsole } from 'jsdom'
import { Readability } from '@mozilla/readability'
import { normalizeText } from './chunk.js'

const fail = (message, status = 400) => Object.assign(new Error(message), { status })

export async function extractPdf(buffer) {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(buffer))
    const { totalPages, text } = await extractText(pdf, { mergePages: true })
    const clean = normalizeText(text)
    if (!clean) throw fail('PDF tidak berisi teks yang bisa dibaca (mungkin hasil scan/gambar).')
    return { text: clean, pages: totalPages }
  } catch (err) {
    if (err.status) throw err
    throw fail(`Gagal membaca PDF: ${err.message}`)
  }
}

export async function extractDocx(buffer) {
  try {
    const { value } = await mammoth.extractRawText({ buffer })
    const clean = normalizeText(value)
    if (!clean) throw fail('Dokumen Word kosong.')
    return { text: clean }
  } catch (err) {
    if (err.status) throw err
    throw fail(`Gagal membaca dokumen Word: ${err.message}`)
  }
}

// ---------- URL ----------
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number)
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
  }
  const v = ip.toLowerCase()
  if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7))
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80')
}

/** Tolak alamat internal supaya fitur ambil URL tidak dipakai menjangkau jaringan server. */
async function assertPublicUrl(raw) {
  let u
  try {
    u = new URL(raw)
  } catch {
    throw fail('URL tidak valid')
  }
  if (!['http:', 'https:'].includes(u.protocol)) throw fail('URL harus http atau https')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) throw fail('Alamat internal tidak diizinkan')
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => [])
  if (!addrs.length) throw fail('Domain tidak ditemukan')
  if (addrs.some((a) => isPrivateIp(a.address))) throw fail('Alamat internal tidak diizinkan')
  return u
}

const MAX_BYTES = 8 * 1024 * 1024

async function readLimited(res) {
  const reader = res.body?.getReader()
  if (!reader) return Buffer.alloc(0)
  const parts = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => {})
      throw fail('Halaman terlalu besar (maks 8 MB)')
    }
    parts.push(Buffer.from(value))
  }
  return Buffer.concat(parts)
}

const BLOCKS = 'p,div,section,article,li,tr,h1,h2,h3,h4,h5,h6,blockquote,pre,table,ul,ol,dl,dt,dd'

/** Teks dari elemen HTML dengan batas paragraf dipertahankan. */
function blockText(root) {
  const doc = root.ownerDocument
  root.querySelectorAll('br').forEach((n) => n.replaceWith(doc.createTextNode('\n')))
  root.querySelectorAll(BLOCKS).forEach((n) => {
    n.before(doc.createTextNode('\n\n'))
    n.after(doc.createTextNode('\n\n'))
  })
  root.querySelectorAll('td,th').forEach((n) => n.after(doc.createTextNode(' | ')))
  return root.textContent || ''
}

export function htmlToText(html, url) {
  // Script tidak dijalankan (default jsdom), CSS diabaikan, error konsol dibuang.
  const opts = { url, virtualConsole: new VirtualConsole() }
  const doc = new JSDOM(html, opts).window.document
  const fallbackTitle = doc.title || ''
  const article = new Readability(doc).parse()
  let text = ''
  if (article?.content) {
    const frag = new JSDOM(`<body>${article.content}</body>`, opts).window.document.body
    text = blockText(frag)
  }
  if (!normalizeText(text)) {
    const d2 = new JSDOM(html, opts).window.document
    d2.querySelectorAll('script,style,noscript,nav,footer,header,svg').forEach((n) => n.remove())
    text = d2.body ? blockText(d2.body) : ''
  }
  return { title: (article?.title || fallbackTitle).trim(), text: normalizeText(text) }
}

export async function fetchUrl(raw) {
  let url = (await assertPublicUrl(raw)).toString()
  let res
  for (let hop = 0; hop < 5; hop++) {
    try {
      res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(20_000),
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; WA-CS-Agent/1.0)', accept: 'text/html,application/xhtml+xml,application/pdf,text/plain;q=0.9,*/*;q=0.5' }
      })
    } catch (err) {
      throw fail(`Gagal mengambil URL: ${err.name === 'TimeoutError' ? 'waktu habis' : err.message}`)
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = (await assertPublicUrl(new URL(res.headers.get('location'), url).toString())).toString()
      continue
    }
    break
  }
  if (!res.ok) throw fail(`Gagal mengambil URL: HTTP ${res.status}`)
  const type = (res.headers.get('content-type') || '').toLowerCase()
  const body = await readLimited(res)

  if (type.includes('application/pdf')) {
    const { text } = await extractPdf(body)
    return { title: decodeURIComponent(new URL(url).pathname.split('/').pop() || url), text, finalUrl: url }
  }
  if (type.includes('text/plain')) return { title: url, text: normalizeText(body.toString('utf8')), finalUrl: url }
  if (type.includes('html') || !type) {
    const { title, text } = htmlToText(body.toString('utf8'), url)
    if (!text) throw fail('Tidak ada teks yang bisa diambil dari halaman ini.')
    return { title: title || url, text, finalUrl: url }
  }
  throw fail(`Jenis konten tidak didukung: ${type}`)
}
