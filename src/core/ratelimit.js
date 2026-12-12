// Anti-spam & limit (fase 7):
//  - maks X pesan per menit per nomor. Pesan berlebih TETAP disimpan dan tampil di
//    dashboard, tetapi agen mengabaikannya (keputusan Fase 7).
//  - maks Y balasan otomatis agen per nomor per hari. Setelah lewat, chat dialihkan
//    ke antrian persetujuan.
//  - daftar blokir: pesan dari nomor ini dibuang sebelum disimpan.
//  - whitelist: nomor bebas dari kedua limit di atas (keputusan Fase 7).
import { getDb } from '../db/index.js'
import { getSetting, setSetting } from '../db/repo.js'
import { bus } from '../events.js'

export const DEFAULT_LIMITS = { perMinute: 15, autoPerDay: 20, blocklist: [], whitelist: [] }

/** Nomor → digit saja, format 62…  ("0812-3456" → "628123456"). */
export function normalizePhone(v) {
  let d = String(v || '').replace(/\D/g, '')
  if (d.startsWith('0')) d = '62' + d.slice(1)
  return d
}

export function normalizePhones(v, { max = 1000 } = {}) {
  const list = Array.isArray(v) ? v : String(v || '').split(/[\s,;]+/)
  const out = []
  for (const raw of list) {
    const p = normalizePhone(raw)
    if (p.length >= 6 && p.length <= 16 && !out.includes(p)) out.push(p)
    if (out.length >= max) break
  }
  return out
}

export function getLimits() {
  const s = { ...DEFAULT_LIMITS, ...(getSetting('limits', {}) || {}) }
  return { ...s, blocklist: s.blocklist || [], whitelist: s.whitelist || [] }
}

export function saveLimits(i = {}) {
  const cur = getLimits()
  const int = (k, min, max) => {
    if (i[k] === undefined) return cur[k]
    const n = Math.round(Number(i[k]))
    if (!Number.isFinite(n) || n < min || n > max) throw Object.assign(new Error(`${k} harus ${min}–${max}`), { status: 400 })
    return n
  }
  const next = {
    perMinute: int('perMinute', 1, 600),
    autoPerDay: int('autoPerDay', 0, 10000),
    blocklist: i.blocklist === undefined ? cur.blocklist : normalizePhones(i.blocklist),
    whitelist: i.whitelist === undefined ? cur.whitelist : normalizePhones(i.whitelist)
  }
  setSetting('limits', next)
  bus.emit('settings:update', { limits: true })
  return next
}

const inList = (phone, list) => {
  const p = normalizePhone(phone)
  return Boolean(p) && list.includes(p)
}
export const isBlocked = (phone, s = getLimits()) => inList(phone, s.blocklist)
export const isWhitelisted = (phone, s = getLimits()) => inList(phone, s.whitelist)

/**
 * Apakah pesan masuk berikutnya dari kontak ini melebihi limit per menit?
 * Dihitung dari waktu pesan diterima server (bukan timestamp WA), termasuk pesan ini.
 */
export function exceedsPerMinute(contact, { s = getLimits(), nowSec = Math.floor(Date.now() / 1000) } = {}) {
  if (!contact || isWhitelisted(contact.phone, s)) return false
  const n = getDb()
    .prepare(`SELECT COUNT(*) n FROM messages WHERE contact_id = ? AND direction = 'in' AND created_at > ?`)
    .get(contact.id, nowSec - 60).n
  return n + 1 > s.perMinute
}

/** Awal hari ini (zona waktu server, TZ=Asia/Jakarta di produksi), detik. */
export const startOfToday = () => Math.floor(new Date().setHours(0, 0, 0, 0) / 1000)

/** Sudah mencapai limit balasan otomatis hari ini? (whitelist bebas limit, 0 = tanpa balasan otomatis) */
export function autoLimitReached(contact, s = getLimits()) {
  if (!contact || isWhitelisted(contact.phone, s)) return false
  const n = getDb()
    .prepare(`SELECT COUNT(*) n FROM drafts WHERE contact_id = ? AND status = 'otomatis' AND decided_at >= ?`)
    .get(contact.id, startOfToday()).n
  return n >= s.autoPerDay
}
