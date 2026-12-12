// Menu CS angka (opsional, default nonaktif). Deterministik (bukan AI), jadi
// berjalan di semua mode dan diproses sebelum agen.
//   pelanggan mengetik kata kunci (default "menu") → daftar bernomor
//   lalu membalas angka → jawaban tetap, atau aksi "Hubungi CS" (handover)
// Angka hanya dianggap pilihan menu jika menu ditampilkan ke kontak itu dalam
// `windowMin` menit terakhir, supaya "2" (mis. jumlah pesanan) tidak dibajak menu.
import { getSetting, setSetting } from '../db/repo.js'
import { bus } from '../events.js'

const MAX_ITEMS = 20

export const DEFAULT_MENU = {
  enabled: false,
  keyword: 'menu',
  header: 'Halo kak, silakan balas dengan angka pilihan:',
  items: [
    { label: 'Jam buka & alamat', action: 'reply', reply: 'Kami buka setiap hari pukul 08.00–17.00 WIB.' },
    { label: 'Hubungi CS', action: 'handover', reply: '' }
  ],
  footer: '',
  windowMin: 30
}

export function getMenuSettings() {
  const s = { ...DEFAULT_MENU, ...(getSetting('menu', {}) || {}) }
  return { ...s, items: Array.isArray(s.items) ? s.items : [] }
}

const bad = (m) => Object.assign(new Error(m), { status: 400 })

export function saveMenuSettings(i = {}) {
  const cur = getMenuSettings()
  const str = (v, max, def) => (v === undefined ? def : String(v ?? '').trim().slice(0, max))
  let items = cur.items
  if (i.items !== undefined) {
    if (!Array.isArray(i.items)) throw bad('Isi menu harus berupa daftar')
    if (i.items.length > MAX_ITEMS) throw bad(`Maksimal ${MAX_ITEMS} pilihan menu`)
    items = i.items.map((it, n) => {
      const label = String(it?.label || '').trim().slice(0, 100)
      const action = it?.action === 'handover' ? 'handover' : 'reply'
      const reply = String(it?.reply || '').trim().slice(0, 2000)
      if (!label) throw bad(`Pilihan ${n + 1}: label wajib diisi`)
      if (action === 'reply' && !reply) throw bad(`Pilihan ${n + 1}: isi jawaban wajib diisi`)
      return { label, action, reply }
    })
  }
  const keyword = str(i.keyword, 30, cur.keyword).toLowerCase()
  if (!keyword) throw bad('Kata kunci menu wajib diisi')
  const enabled = i.enabled === undefined ? cur.enabled : Boolean(i.enabled)
  if (enabled && !items.length) throw bad('Tambahkan minimal satu pilihan sebelum mengaktifkan menu')
  let windowMin = cur.windowMin
  if (i.windowMin !== undefined) {
    windowMin = Math.round(Number(i.windowMin))
    if (!Number.isFinite(windowMin) || windowMin < 1 || windowMin > 1440) throw bad('Masa berlaku pilihan angka harus 1–1440 menit')
  }
  const next = { enabled, keyword, header: str(i.header, 500, cur.header), items, footer: str(i.footer, 500, cur.footer), windowMin }
  setSetting('menu', next)
  bus.emit('settings:update', { menu: true })
  return next
}

/** Teks menu bernomor yang dikirim ke pelanggan. */
export function renderMenu(s = getMenuSettings()) {
  const lines = []
  if (s.header) lines.push(s.header, '')
  s.items.forEach((it, n) => lines.push(`${n + 1}. ${it.label}`))
  if (s.footer) lines.push('', s.footer)
  return lines.join('\n')
}

/**
 * Keputusan murni untuk satu pesan pelanggan.
 * @returns {null | {type: 'show'} | {type: 'item', index: number, item: object} | {type: 'invalid'}}
 */
export function matchMenu({ text, settings, menuAt = null, nowSec = Math.floor(Date.now() / 1000) }) {
  if (!settings?.enabled || !settings.items?.length) return null
  const t = String(text || '').trim().toLowerCase().replace(/[.!?]+$/, '')
  if (!t) return null
  if (t === settings.keyword) return { type: 'show' }
  const active = menuAt && nowSec - menuAt <= settings.windowMin * 60
  if (!active || !/^\d{1,2}$/.test(t)) return null
  const index = Number(t) - 1
  const item = settings.items[index]
  return item ? { type: 'item', index, item } : { type: 'invalid' }
}
