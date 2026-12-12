import type { Contact, Sender } from './types'

/** Nama tampilan kontak: nama WA, atau nomor yang diformat. */
export function displayName(c: Pick<Contact, 'name' | 'phone' | 'id'>) {
  return c.name?.trim() || formatPhone(c.phone) || `Kontak #${c.id}`
}

/** 6281234567890 → +62 812-3456-7890 */
export function formatPhone(phone: string | null | undefined) {
  if (!phone) return ''
  const d = phone.replace(/\D/g, '')
  if (d.startsWith('62') && d.length >= 10) {
    const rest = d.slice(2)
    return `+62 ${rest.slice(0, 3)}-${rest.slice(3, 7)}-${rest.slice(7)}`.replace(/-$/, '')
  }
  return `+${d}`
}

export function initials(name: string) {
  const clean = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim()
  if (!clean) return '?'
  const parts = clean.split(/\s+/)
  if (/^\d/.test(clean)) return clean.replace(/\D/g, '').slice(0, 2)
  return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : parts[0]?.[1] || '')).toUpperCase()
}

// Pasangan warna avatar dari kanvas acuan (latar lembut + teks gelap senada).
const AVATAR_COLORS = [
  ['#FDE8D7', '#9A3412'],
  ['#DCEBFF', '#1D4ED8'],
  ['#DDF3E6', '#166534'],
  ['#FCE7F3', '#9D174D'],
  ['#EDE9FE', '#5B21B6'],
  ['#F1F1F5', '#3A3A47'],
]
export function avatarColor(id: number) {
  const [bg, fg] = AVATAR_COLORS[Math.abs(id) % AVATAR_COLORS.length]
  return { backgroundColor: bg, color: fg }
}

/** Lama menunggu dalam menit (dari detik unix). */
export function waitMinutes(since: number | null, nowMs = Date.now()) {
  if (!since) return null
  return Math.max(0, Math.floor((nowMs / 1000 - since) / 60))
}

/** "3 mnt", "2 jam", "1 hr" */
export function formatDuration(min: number) {
  if (min < 1) return 'baru saja'
  if (min < 60) return `${min} mnt`
  if (min < 60 * 24) return `${Math.floor(min / 60)} jam`
  return `${Math.floor(min / 1440)} hr`
}

/**
 * Tingkat waktu tunggu → warna. Ambang sementara (bisa diatur di fase berikutnya):
 * < 5 mnt normal, 5–29 mnt oranye, ≥ 30 mnt merah.
 */
export function waitLevel(min: number | null): 'none' | 'ok' | 'late' | 'danger' {
  if (min === null) return 'none'
  if (min < 5) return 'ok'
  if (min < 30) return 'late'
  return 'danger'
}

export const WAIT_CLASS = {
  none: 'text-muted-foreground',
  ok: 'text-muted-foreground',
  late: 'text-late font-semibold',
  danger: 'text-danger font-semibold',
} as const

export function formatTime(ts: number) {
  return new Date(ts * 1000).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
}

/** Jam untuk hari ini, "Kemarin", atau tanggal singkat. */
export function formatListTime(ts: number | null) {
  if (!ts) return ''
  const d = new Date(ts * 1000)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return formatTime(ts)
  const y = new Date(now)
  y.setDate(now.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return 'Kemarin'
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })
}

export function formatDay(ts: number) {
  return new Date(ts * 1000).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

export const SENDER_LABEL: Record<Sender, string> = {
  customer: 'Pelanggan',
  bot: 'Agen',
  human_dashboard: 'Admin (dashboard)',
  human_phone: 'Admin (dari HP)',
}

const MEDIA_LABEL: Record<string, string> = {
  imageMessage: 'Foto',
  videoMessage: 'Video',
  audioMessage: 'Pesan suara',
  documentMessage: 'Dokumen',
  stickerMessage: 'Stiker',
  locationMessage: 'Lokasi',
  liveLocationMessage: 'Lokasi langsung',
  contactMessage: 'Kontak',
  contactsArrayMessage: 'Kontak',
}
export function mediaLabel(type: string | null) {
  if (!type) return null
  return MEDIA_LABEL[type] || null
}

export const MODE_LABEL = { belajar: 'Belajar', persetujuan: 'Persetujuan', otomatis: 'Otomatis' } as const

const RUPIAH = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })
/** 250000 → "Rp 250.000" */
export const formatRupiah = (n: number | null | undefined) => (n == null ? '—' : RUPIAH.format(n).replace(/ /g, ' '))

/** Tanggal + jam singkat dari detik unix, mis. "12 Des 14.05". */
export function formatDateTime(ts: number | null | undefined) {
  if (!ts) return '—'
  return new Date(ts * 1000).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
