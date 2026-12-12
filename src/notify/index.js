// Pusat notifikasi: dashboard (tabel notifications + Socket.IO) dan Telegram.
// Semua fungsi di sini aman dipanggil dari alur bot: error tidak pernah dilempar.
import { getDb } from '../db/index.js'
import { getContact, getSetting, setSetting } from '../db/repo.js'
import { bus } from '../events.js'
import { config } from '../config.js'
import { logger } from '../logger.js'
import { notifyTelegram, getTelegramSettings, isConfigured, esc } from './telegram.js'

const log = logger.child({ mod: 'notify' })
const now = () => Math.floor(Date.now() / 1000)

// Jenis notifikasi dashboard → jenis toggle Telegram.
const TELEGRAM_TYPE = {
  draft_pending: 'draft',
  draft_reminder: 'reminder',
  handover: 'handover',
  ai_all_failed: 'ai_failed',
  ai_primary_down: 'ai_provider',
  ai_primary_up: 'ai_provider',
  wa_down: 'wa',
  wa_up: 'wa',
  level_suggestion: 'level',
  hot_lead: 'hot_lead'
}

export const chatLink = (contactId) => (config.publicUrl && contactId ? `${config.publicUrl.replace(/\/+$/, '')}/inbox/${contactId}` : null)

export function contactLabel(c) {
  if (!c) return 'Kontak'
  const phone = c.phone ? `+${c.phone}` : null
  if (c.name && phone) return `${c.name} (${phone})`
  return c.name || phone || `Kontak #${c.id}`
}

const clip = (s, n = 600) => {
  const t = String(s ?? '').trim()
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}

/**
 * Catat notifikasi di dashboard dan kirim ke Telegram (jika jenisnya aktif).
 * @param {{type: string, title: string, body?: string, contactId?: number, draftId?: number,
 *          html?: string, dashboard?: boolean}} n
 * @returns {Promise<{id: number|null, telegram: boolean}>}
 */
export async function notify({ type, title, body = '', contactId = null, draftId = null, html = null, dashboard = true }) {
  let id = null
  try {
    if (dashboard) {
      const info = getDb()
        .prepare('INSERT INTO notifications(type, title, body, contact_id, draft_id, created_at) VALUES(?, ?, ?, ?, ?, ?)')
        .run(type, title, clip(body, 1000), contactId, draftId, now())
      id = Number(info.lastInsertRowid)
      bus.emit('notification', { notification: getNotification(id), unread: unreadCount() })
    }
  } catch (err) {
    log.error({ err, type }, 'gagal mencatat notifikasi dashboard')
  }
  let telegram = false
  const tgType = TELEGRAM_TYPE[type]
  if (tgType) {
    let text = html || `<b>${esc(title)}</b>${body ? `\n${esc(clip(body))}` : ''}`
    const link = chatLink(contactId)
    if (link && !text.includes(link)) text += `\n<a href="${esc(link)}">Buka chat di dashboard</a>`
    telegram = await notifyTelegram(tgType, text)
  }
  return { id, telegram }
}

// ---------- daftar notifikasi dashboard ----------
const NOTIF_SELECT = `SELECT n.*, c.name AS contact_name, c.phone AS contact_phone
  FROM notifications n LEFT JOIN contacts c ON c.id = n.contact_id`

export function getNotification(id) {
  return getDb().prepare(`${NOTIF_SELECT} WHERE n.id = ?`).get(id)
}

export function listNotifications(limit = 30) {
  return { items: getDb().prepare(`${NOTIF_SELECT} ORDER BY n.id DESC LIMIT ?`).all(Math.min(100, limit)), unread: unreadCount() }
}

export const unreadCount = () => getDb().prepare('SELECT COUNT(*) n FROM notifications WHERE read = 0').get().n

export function markNotificationsRead() {
  getDb().prepare('UPDATE notifications SET read = 1 WHERE read = 0').run()
  bus.emit('notification', { unread: 0 })
}

// ---------- notifikasi spesifik ----------
/** Draf baru di antrian persetujuan. Mengisi drafts.telegram_at jika Telegram terkirim. */
export async function notifyDraftPending(draft) {
  const c = getContact(draft.contact_id)
  const html = [
    '<b>Draf baru menunggu persetujuan</b>',
    `Pelanggan: ${esc(contactLabel(c))}`,
    '',
    `<b>Pesan:</b>\n${esc(clip(draft.question, 800))}`,
    '',
    `<b>Draf agen:</b>\n${esc(clip(draft.reply, 1200))}`,
    draft.guard_reason ? `\n<b>Alasan:</b> ${esc(draft.guard_reason)}` : null
  ]
    .filter((l) => l !== null)
    .join('\n')
  const r = await notify({
    type: 'draft_pending',
    title: `Draf menunggu persetujuan · ${contactLabel(c)}`,
    body: draft.question,
    contactId: draft.contact_id,
    draftId: draft.id,
    html
  })
  if (r.telegram) {
    getDb().prepare('UPDATE drafts SET telegram_at = ? WHERE id = ?').run(now(), draft.id)
    bus.emit('draft:update', { contactId: draft.contact_id, draftId: draft.id })
  }
  return r
}

/** Kontak dialihkan ke manusia (handover). `reason` tampil di notifikasi. */
export function notifyHandover(contactId, { reason, message = '', type = 'handover' } = {}) {
  const c = getContact(contactId)
  const title = type === 'ai_all_failed' ? 'AI gagal, perlu ditangani manusia' : 'Chat dialihkan ke CS manusia'
  const html = [
    `<b>${esc(title)}</b>`,
    `Pelanggan: ${esc(contactLabel(c))}`,
    reason ? `Alasan: ${esc(reason)}` : null,
    message ? `\n<b>Pesan pelanggan:</b>\n${esc(clip(message, 800))}` : null
  ]
    .filter((l) => l !== null)
    .join('\n')
  return notify({ type, title: `${title} · ${contactLabel(c)}`, body: message || reason, contactId, html })
}

// ---------- pengingat draf yang masih menunggu ----------
/**
 * Kirim pengingat Telegram untuk draf yang masih menunggu: pertama setelah
 * `afterMin` menit, lalu tiap `everyMin` menit, maksimal `max` kali.
 * Draf tetap menunggu tanpa batas waktu; ini hanya pengingat.
 */
export async function sweepReminders() {
  const s = getTelegramSettings()
  if (!s.enabled || !isConfigured(s) || !s.types.reminder || s.reminder.max <= 0) return 0
  const db = getDb()
  const due = db
    .prepare(`SELECT * FROM drafts WHERE kind = 'approval' AND status = 'menunggu' AND reminders < ? ORDER BY id LIMIT 50`)
    .all(s.reminder.max)
  let sent = 0
  for (const d of due) {
    const dueAt = d.reminders === 0 ? d.created_at + s.reminder.afterMin * 60 : (d.reminded_at || d.created_at) + s.reminder.everyMin * 60
    if (now() < dueAt) continue
    // Tandai dulu supaya tidak terkirim dua kali jika sweep berikutnya berjalan bersamaan.
    db.prepare('UPDATE drafts SET reminders = reminders + 1, reminded_at = ? WHERE id = ?').run(now(), d.id)
    const c = getContact(d.contact_id)
    const minutes = Math.max(1, Math.round((now() - d.created_at) / 60))
    const html = [
      `<b>Pengingat (${d.reminders + 1}/${s.reminder.max}): draf masih menunggu ${minutes} mnt</b>`,
      `Pelanggan: ${esc(contactLabel(c))}`,
      `\n<b>Pesan:</b>\n${esc(clip(d.question, 500))}`,
      `\n<b>Draf agen:</b>\n${esc(clip(d.reply, 800))}`
    ].join('\n')
    await notify({ type: 'draft_reminder', title: 'Pengingat draf', contactId: d.contact_id, draftId: d.id, html, dashboard: false })
    sent++
  }
  return sent
}

// ---------- saran naik level (maksimal sekali per kejadian) ----------
let levelTimer = null
let readinessFn = null

/** readinessStats disuntikkan dari luar supaya tidak ada import melingkar. */
export function setReadinessSource(fn) {
  readinessFn = fn
}

export async function checkLevelSuggestion() {
  if (!readinessFn) return null
  try {
    const r = readinessFn()
    const key = r.suggestion ? `${r.mode}->${r.suggestion.to}` : null
    const last = getSetting('level_suggestion_notified', null)
    if (!key) {
      if (last) setSetting('level_suggestion_notified', null)
      return null
    }
    if (key === last) return null
    setSetting('level_suggestion_notified', key)
    const LABEL = { persetujuan: 'Persetujuan', otomatis: 'Otomatis' }
    const why =
      r.suggestion.to === 'persetujuan'
        ? `${r.examples.total} contoh terkumpul, rata-rata skor draf bayangan ${String(r.shadow.avg).replace('.', ',')} dari ${r.shadow.count} draf terakhir.`
        : `${r.approval.rate}% draf disetujui tanpa edit pada ${r.approval.count} draf terakhir.`
    const link = config.publicUrl ? `\n<a href="${esc(config.publicUrl.replace(/\/+$/, '') + '/agen')}">Buka halaman Agen</a>` : ''
    await notify({
      type: 'level_suggestion',
      title: `Agen siap naik ke mode ${LABEL[r.suggestion.to]}`,
      body: `${why} Naikkan level dari halaman Agen jika setuju.`,
      html: `<b>Agen siap naik ke mode ${LABEL[r.suggestion.to]}</b>\n${esc(why)}\nLevel tidak naik otomatis: admin yang memutuskan.${link}`
    })
    return key
  } catch (err) {
    log.error({ err }, 'cek saran naik level gagal')
    return null
  }
}

function checkLevelSoon() {
  if (levelTimer) return
  levelTimer = setTimeout(() => {
    levelTimer = null
    checkLevelSuggestion()
  }, 2000)
  levelTimer.unref?.()
}

// ---------- status WhatsApp & provider AI ----------
const WA_DOWN_DELAY_MS = 60_000 // putus sebentar (reconnect biasa) tidak perlu dinotifikasi
let waTimer = null
let waDownNotified = false

function watchWa(wa) {
  wa.on('status', (s) => {
    if (s.status === 'open') {
      clearTimeout(waTimer)
      waTimer = null
      if (waDownNotified) {
        waDownNotified = false
        notify({ type: 'wa_up', title: 'WhatsApp tersambung kembali', body: s.me?.id ? `Nomor ${s.me.id.split(':')[0].split('@')[0]}` : '' })
      }
      return
    }
    if (s.status === 'closed' && !waTimer && !waDownNotified && !wa._stopped) {
      waTimer = setTimeout(() => {
        waTimer = null
        if (wa.status === 'open' || wa._stopped || waDownNotified) return
        waDownNotified = true
        const code = wa.lastError?.statusCode
        notify({
          type: 'wa_down',
          title: 'WhatsApp terputus',
          body: `Belum tersambung lagi setelah 1 menit${code ? ` (kode ${code})` : ''}. Cek halaman Pengaturan → Koneksi WhatsApp.`
        })
      }, WA_DOWN_DELAY_MS)
      waTimer.unref?.()
    }
  })
  wa.on('logged-out', () => {
    clearTimeout(waTimer)
    waTimer = null
    waDownNotified = true
    notify({ type: 'wa_down', title: 'WhatsApp logout', body: 'Sesi dicabut dari HP. Scan QR baru di halaman Pengaturan → Koneksi WhatsApp.' })
  })
}

let started = false
let listening = false
let reminderInterval = null

/** Pasang pendengar event. Dipanggil sekali dari index.js. */
export function startNotifier({ wa } = {}) {
  if (started) return
  started = true
  reminderInterval = setInterval(() => sweepReminders().catch((err) => log.error({ err }, 'sweep pengingat gagal')), 60_000)
  reminderInterval.unref?.()
  if (listening) return
  listening = true
  if (wa) watchWa(wa)
  bus.on('ai:primary', ({ state, provider, error }) => {
    const name = provider?.label || 'Provider utama'
    if (state === 'down') {
      notify({ type: 'ai_primary_down', title: `Provider AI utama gagal: ${name}`, body: `${error || 'Error tidak diketahui'}. Agen memakai provider cadangan jika ada.` })
    } else {
      notify({ type: 'ai_primary_up', title: `Provider AI utama pulih: ${name}`, body: 'Agen kembali memakai provider utama.' })
    }
  })
  bus.on('learning:update', (p) => {
    if (p?.drafts || p?.examples) checkLevelSoon()
  })
  bus.on('agent:mode', () => checkLevelSoon())
}

export function stopNotifier() {
  clearInterval(reminderInterval)
  clearTimeout(waTimer)
  clearTimeout(levelTimer)
  started = false
}
