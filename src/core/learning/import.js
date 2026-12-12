// Parser file "Ekspor chat" WhatsApp (.txt atau .zip) → contoh tanya-jawab.
// Tahan variasi format Android/iPhone dan locale (Indonesia, Inggris, dll.):
//   12/03/24 14.05 - Budi: Halo kak               (Android, Indonesia)
//   12/03/2024, 14:05 - Budi: Halo                (Android, Inggris/Eropa)
//   3/12/24, 2:05 PM - Budi: Halo                 (Android, AS)
//   [12/03/24 14.05.33] Budi: Halo                (iPhone, Indonesia)
//   [3/12/24, 2:05:33 PM] Budi: Halo              (iPhone, AS)
// Baris sistem ("Pesan dan panggilan terenkripsi…", "<Media tidak disertakan>",
// pesan dihapus, lampiran) tidak dipakai sebagai teks.
import crypto from 'node:crypto'
import { unzipSync, strFromU8 } from 'fflate'
import { getDb } from '../../db/index.js'
import { buildPairs, insertExamples } from './examples.js'
import { getLearningSettings } from './settings.js'

const MAX_TXT_BYTES = 30 * 1024 * 1024
const MAX_ZIP_TXT_TOTAL = 60 * 1024 * 1024

// Karakter arah teks / spasi khusus yang disisipkan WhatsApp (terutama iPhone).
const INVISIBLE = /[‎‏‪-‮⁦-⁩﻿]/g

const HEADER = new RegExp(
  '^\\[?' +
    '(\\d{1,4})[/.\\-](\\d{1,2})[/.\\-](\\d{1,4})' + // tanggal
    ',?\\s+(?:pukul\\s+|at\\s+|um\\s+|à\\s+)?' +
    '(\\d{1,2})[.:](\\d{2})(?:[.:](\\d{2}))?' + // jam
    '(?:[\\s\\u202f\\u00a0]*([AaPp])\\.?\\s?[Mm]\\.?)?' + // AM/PM
    '\\]?\\s*(?:[-–]\\s*)?(.*)$'
)

// Isi pesan yang sebenarnya penanda media/sistem, bukan teks.
const MEDIA_PATTERNS = [
  /^<?\s*media\s+(tidak\s+disertakan|dihilangkan|omitted)\s*>?$/i,
  /^(gambar|foto|video|stiker|audio|dokumen|gif|kartu\s+kontak|pesan\s+suara)\s+(tidak\s+disertakan|dihilangkan)$/i,
  /^(image|photo|video|sticker|audio|document|gif|contact\s+card|voice\s+message)\s+omitted$/i,
  /^<(attached|terlampir|lampiran):[^>]*>$/i,
  /\((file\s+terlampir|file\s+attached)\)$/i,
  /^(pesan\s+ini\s+(telah\s+)?dihapus|anda\s+menghapus\s+pesan\s+ini|this\s+message\s+was\s+deleted|you\s+deleted\s+this\s+message)\.?$/i,
  /^(panggilan\s+(suara|video)\s+(tak\s+terjawab|tidak\s+terjawab)|missed\s+(voice|video)\s+call)/i,
  /^(lokasi|location):\s*https?:\/\//i,
  /^null$/i,
  /^(pesan\s+sekali\s+lihat|view\s+once\s+message)/i
]
const EDITED_SUFFIX = /\s*<\s*(pesan\s+ini\s+(telah\s+)?diedit|this\s+message\s+was\s+edited)\s*>\s*$/i

export function isMediaOrSystemText(text) {
  const t = text.trim()
  return MEDIA_PATTERNS.some((re) => re.test(t))
}

/**
 * Urutan tanggal dari semua header: tahun di depan (YMD), hari dulu (DMY), atau bulan dulu (MDY).
 * Jika ambigu: format 12 jam (AM/PM) → MDY, selain itu DMY (umum di Indonesia).
 */
export function detectDateOrder(triples, hour12 = false) {
  if (triples.some(([a]) => a.length === 4)) return 'YMD'
  if (triples.some(([a]) => Number(a) > 12)) return 'DMY'
  if (triples.some(([, b]) => Number(b) > 12)) return 'MDY'
  return hour12 ? 'MDY' : 'DMY'
}

function toTs(h, order) {
  let [a, b, c] = [h.d1, h.d2, h.d3]
  let y, mo, d
  if (order === 'YMD') [y, mo, d] = [a, b, c]
  else if (order === 'MDY') [mo, d, y] = [a, b, c]
  else [d, mo, y] = [a, b, c]
  y = Number(y)
  if (y < 100) y += 2000
  let hour = Number(h.hh)
  if (h.ampm) {
    const pm = h.ampm.toLowerCase() === 'p'
    if (pm && hour < 12) hour += 12
    if (!pm && hour === 12) hour = 0
  }
  // Waktu di file ekspor adalah waktu lokal HP; diartikan dengan zona waktu server (TZ).
  const date = new Date(y, Number(mo) - 1, Number(d), hour, Number(h.mm), Number(h.ss || 0))
  const t = date.getTime()
  return Number.isFinite(t) ? Math.floor(t / 1000) : null
}

/**
 * Parse teks ekspor chat.
 * @returns {{messages: {ts:number, sender:string, text:string, media:boolean}[], participants: {name:string, count:number}[],
 *            format: {dateOrder:string, hour12:boolean}, lines:number, systemLines:number}}
 */
export function parseChatExport(raw) {
  const text = String(raw).replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  const lines = text.split('\n')
  const entries = []
  let systemLines = 0

  for (const original of lines) {
    const line = original.replace(INVISIBLE, '').replace(/[  ]/g, ' ')
    const m = line.match(HEADER)
    if (m) {
      const [, d1, d2, d3, hh, mm, ss, ampm, rest] = m
      if (Number(hh) > 23 || Number(mm) > 59) {
        appendContinuation(entries, line)
        continue
      }
      // "Nama: isi" — nama pengirim tidak berisi ": " dan tidak terlalu panjang.
      const sep = rest.indexOf(': ')
      const sender = sep > 0 ? rest.slice(0, sep).trim() : ''
      const isSystem = !sender || sender.length > 80
      entries.push({ d1, d2, d3, hh, mm, ss, ampm, sender: isSystem ? null : sender, body: isSystem ? rest : rest.slice(sep + 2), rawBody: original })
      if (isSystem) systemLines++
    } else {
      appendContinuation(entries, line)
    }
  }

  const hour12 = entries.some((e) => e.ampm)
  const dateOrder = detectDateOrder(entries.map((e) => [e.d1, e.d2, e.d3]), hour12)
  const messages = []
  const counts = new Map()
  for (const e of entries) {
    if (!e.sender) continue
    const ts = toTs(e, dateOrder)
    if (ts == null) continue
    // iPhone menandai pesan sistem/lampiran dengan U+200E di awal isi.
    const iosMarked = /‎/.test(e.rawBody.slice(e.rawBody.indexOf(': ') + 2, e.rawBody.indexOf(': ') + 4))
    let body = e.body.replace(EDITED_SUFFIX, '').trim()
    const media = iosMarked || isMediaOrSystemText(body)
    if (media) body = ''
    messages.push({ ts, sender: e.sender, text: body, media })
    counts.set(e.sender, (counts.get(e.sender) || 0) + 1)
  }
  const participants = [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
  return { messages, participants, format: { dateOrder, hour12 }, lines: lines.length, systemLines }
}

function appendContinuation(entries, line) {
  const last = entries[entries.length - 1]
  if (!last || !last.sender) return
  last.body += `\n${line}`
}

/** Ambil semua file .txt dari .zip ekspor (media diabaikan, dengan batas ukuran). */
export function textsFromZip(buffer) {
  let total = 0
  const files = unzipSync(new Uint8Array(buffer), {
    filter: (f) => {
      if (!/\.txt$/i.test(f.name) || f.name.includes('__MACOSX')) return false
      if (f.originalSize > MAX_TXT_BYTES) throw Object.assign(new Error('File teks di dalam zip terlalu besar'), { status: 400 })
      total += f.originalSize
      if (total > MAX_ZIP_TXT_TOTAL) throw Object.assign(new Error('Isi zip terlalu besar'), { status: 400 })
      return true
    }
  })
  return Object.entries(files).map(([name, data]) => ({ name, text: strFromU8(data) }))
}

// ---------- alur import dua langkah (upload → pilih nama bisnis → simpan) ----------
const pending = new Map() // token → { filename, chats, createdAt }
const TTL_MS = 60 * 60 * 1000

function cleanup() {
  const t = Date.now()
  for (const [k, v] of pending) if (t - v.createdAt > TTL_MS) pending.delete(k)
}

/**
 * Langkah 1: baca file, kembalikan peserta chat supaya admin memilih pihak bisnis.
 */
export function previewImport({ buffer, originalname }) {
  cleanup()
  const name = String(originalname || 'chat.txt')
  const isZip = /\.zip$/i.test(name) || (buffer[0] === 0x50 && buffer[1] === 0x4b)
  let texts
  if (isZip) {
    try {
      texts = textsFromZip(buffer)
    } catch (err) {
      if (err.status) throw err
      throw Object.assign(new Error('File zip tidak bisa dibaca'), { status: 400 })
    }
    if (!texts.length) throw Object.assign(new Error('Tidak ada file .txt di dalam zip'), { status: 400 })
  } else if (/\.txt$/i.test(name)) {
    if (buffer.length > MAX_TXT_BYTES) throw Object.assign(new Error('File terlalu besar'), { status: 400 })
    texts = [{ name, text: buffer.toString('utf8') }]
  } else {
    throw Object.assign(new Error('Format tidak didukung. Pakai file .txt atau .zip dari menu "Ekspor chat" WhatsApp.'), { status: 400 })
  }

  const chats = texts.map((t) => ({ file: t.name, ...parseChatExport(t.text) })).filter((c) => c.messages.length)
  if (!chats.length) {
    throw Object.assign(new Error('Tidak ada pesan yang dikenali. Pastikan file berasal dari "Ekspor chat" WhatsApp.'), { status: 400 })
  }
  const counts = new Map()
  for (const c of chats) for (const p of c.participants) counts.set(p.name, (counts.get(p.name) || 0) + p.count)
  const participants = [...counts.entries()].map(([n, count]) => ({ name: n, count })).sort((a, b) => b.count - a.count)
  const token = crypto.randomUUID()
  pending.set(token, { filename: name, chats, createdAt: Date.now() })
  const all = chats.flatMap((c) => c.messages)
  return {
    token,
    filename: name,
    files: chats.map((c) => ({ file: c.file, messages: c.messages.length })),
    messages: all.length,
    participants,
    format: chats[0].format,
    firstTs: Math.min(...all.map((m) => m.ts)),
    lastTs: Math.max(...all.map((m) => m.ts))
  }
}

function pairsFor(chats, businessNames, maxGapHours) {
  const biz = new Set(businessNames)
  let skipped = 0
  const pairs = []
  for (const c of chats) {
    const input = c.messages.map((m, i) => ({ id: i, ts: m.ts, text: m.text, role: biz.has(m.sender) ? 'business' : 'customer' }))
    const r = buildPairs(input, { maxGapHours })
    pairs.push(...r.pairs)
    skipped += r.skipped
  }
  return { pairs, skipped }
}

/**
 * Langkah 2: bentuk pasangan dengan nama bisnis terpilih. dryRun = hanya hitung + contoh.
 */
export function commitImport(token, businessNames, { dryRun = false } = {}) {
  const p = pending.get(token)
  if (!p) throw Object.assign(new Error('Sesi import kedaluwarsa. Upload ulang file-nya.'), { status: 410 })
  const names = [...new Set((Array.isArray(businessNames) ? businessNames : []).map(String))]
  const known = new Set(p.chats.flatMap((c) => c.participants.map((x) => x.name)))
  if (!names.length || names.some((n) => !known.has(n))) {
    throw Object.assign(new Error('Pilih minimal satu nama pengirim pihak bisnis'), { status: 400 })
  }
  if (names.length === known.size) throw Object.assign(new Error('Harus ada minimal satu pengirim pelanggan'), { status: 400 })
  const { maxGapHours } = getLearningSettings()
  const { pairs, skipped } = pairsFor(p.chats, names, maxGapHours)
  if (dryRun) {
    return { pairs: pairs.length, skipped, maxGapHours, samples: pairs.slice(0, 3).map(({ question, answer }) => ({ question, answer })) }
  }
  const db = getDb()
  const messages = p.chats.reduce((n, c) => n + c.messages.length, 0)
  const info = db
    .prepare('INSERT INTO imports(filename, business_names, messages, examples, skipped, created_at) VALUES(?, ?, ?, 0, ?, ?)')
    .run(p.filename.slice(0, 255), JSON.stringify(names), messages, skipped, Math.floor(Date.now() / 1000))
  const importId = Number(info.lastInsertRowid)
  const { inserted, duplicates } = insertExamples(pairs, { source: 'import', importId })
  db.prepare('UPDATE imports SET examples = ? WHERE id = ?').run(inserted, importId)
  pending.delete(token)
  return { importId, pairs: pairs.length, inserted, duplicates, skipped }
}

export function listImports(limit = 20) {
  return getDb()
    .prepare('SELECT * FROM imports ORDER BY id DESC LIMIT ?')
    .all(limit)
    .map((r) => ({ ...r, business_names: JSON.parse(r.business_names) }))
}
