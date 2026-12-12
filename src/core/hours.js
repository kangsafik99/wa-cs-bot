// Jam operasional (opsional, default nonaktif). Di luar jam kerja, pelanggan
// menerima pesan "di luar jam kerja" SEKALI per periode tutup, dan agen tidak
// membuat draf/membalas sampai jam buka (keputusan Fase 7). Bukan AI, jadi
// berlaku di semua mode.
import { getSetting, setSetting } from '../db/repo.js'
import { bus } from '../events.js'

const DAY_KEYS = ['0', '1', '2', '3', '4', '5', '6'] // 0 = Minggu (seperti Date.getDay)
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

export const DEFAULT_HOURS = {
  enabled: false,
  timezone: 'Asia/Jakarta',
  days: {
    0: null,
    1: { open: '08:00', close: '17:00' },
    2: { open: '08:00', close: '17:00' },
    3: { open: '08:00', close: '17:00' },
    4: { open: '08:00', close: '17:00' },
    5: { open: '08:00', close: '17:00' },
    6: { open: '08:00', close: '15:00' }
  },
  message: 'Terima kasih sudah menghubungi kami. Saat ini kami sedang di luar jam kerja. Pesan kakak akan kami balas begitu jam kerja dimulai ya.'
}

export function getHours() {
  const s = { ...DEFAULT_HOURS, ...(getSetting('hours', {}) || {}) }
  return { ...s, days: { ...DEFAULT_HOURS.days, ...(s.days || {}) } }
}

const bad = (m) => Object.assign(new Error(m), { status: 400 })

export function saveHours(i = {}) {
  const cur = getHours()
  let days = cur.days
  if (i.days !== undefined) {
    days = {}
    for (const k of DAY_KEYS) {
      const d = i.days?.[k]
      if (!d) {
        days[k] = null
        continue
      }
      if (!HHMM.test(d.open) || !HHMM.test(d.close)) throw bad('Format jam harus HH:MM, mis. 08:00')
      if (d.open === d.close) throw bad('Jam buka dan tutup tidak boleh sama')
      days[k] = { open: d.open, close: d.close }
    }
  }
  let timezone = cur.timezone
  if (i.timezone !== undefined) {
    try {
      new Intl.DateTimeFormat('id-ID', { timeZone: String(i.timezone) })
      timezone = String(i.timezone)
    } catch {
      throw bad('Zona waktu tidak dikenal')
    }
  }
  const message = i.message === undefined ? cur.message : String(i.message || '').trim().slice(0, 1000)
  const enabled = i.enabled === undefined ? cur.enabled : Boolean(i.enabled)
  if (enabled && !message) throw bad('Isi pesan di luar jam kerja dulu')
  if (enabled && !DAY_KEYS.some((k) => days[k])) throw bad('Pilih minimal satu hari buka')
  const next = { enabled, timezone, days, message }
  setSetting('hours', next)
  bus.emit('settings:update', { hours: true })
  return next
}

/** Hari (0–6) dan menit sejak tengah malam di zona waktu bisnis. */
function localParts(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date)
  const get = (t) => parts.find((p) => p.type === t)?.value
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'))
  return { day, minutes: Number(get('hour')) * 60 + Number(get('minute')) }
}
const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))

/**
 * Apakah bisnis buka pada waktu `date`? Jam tutup lebih kecil dari jam buka berarti
 * melewati tengah malam (mis. 20:00–02:00 → buka sampai jam 2 pagi hari berikutnya).
 */
export function isOpen(date, s = getHours()) {
  if (!s.enabled) return true
  const { day, minutes } = localParts(date, s.timezone)
  const today = s.days[String(day)]
  if (today) {
    const o = toMin(today.open)
    const c = toMin(today.close)
    if (c > o ? minutes >= o && minutes < c : minutes >= o) return true
  }
  // Sisa jam dari hari sebelumnya yang melewati tengah malam.
  const prev = s.days[String((day + 6) % 7)]
  if (prev) {
    const o = toMin(prev.open)
    const c = toMin(prev.close)
    if (c < o && minutes < c) return true
  }
  return false
}

const STEP = 5 * 60 // detik

/**
 * Perlu kirim pesan "di luar jam kerja"? Sekali per periode tutup: kirim jika belum
 * pernah, atau jika sejak pesan terakhir bisnis sempat buka.
 */
export function needsHoursNotice({ lastNoticeAt, nowSec = Math.floor(Date.now() / 1000), s = getHours() }) {
  if (!s.enabled || isOpen(new Date(nowSec * 1000), s)) return false
  if (!lastNoticeAt) return true
  if (nowSec - lastNoticeAt > 8 * 86400) return true
  for (let t = lastNoticeAt + STEP; t < nowSec; t += STEP) if (isOpen(new Date(t * 1000), s)) return true
  return false
}
