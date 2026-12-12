// Notifikasi Telegram lewat Bot API (sendMessage, parse mode HTML).
// Gagal kirim TIDAK BOLEH mengganggu alur bot: semua error ditangkap dan dicatat.
// Pengaturan disimpan di tabel settings (key `telegram`), token ditampilkan tersamar.
import { getSetting, setSetting } from '../db/repo.js'
import { bus } from '../events.js'
import { logger } from '../logger.js'
import { maskSecret } from '../core/ai/settings.js'

const log = logger.child({ mod: 'telegram' })
// Bisa diganti untuk tes (server Telegram tiruan).
const API_BASE = () => (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/+$/, '')
const TIMEOUT_MS = 10_000
const MAX_TEXT = 4000 // batas Telegram 4096 karakter

/** Jenis notifikasi yang bisa dinyalakan/dimatikan satu per satu. */
export const TELEGRAM_TYPES = {
  draft: 'Draf baru menunggu persetujuan',
  reminder: 'Pengingat draf yang masih menunggu',
  handover: 'Permintaan handover ke CS',
  ai_failed: 'Semua provider AI gagal (chat di-handover)',
  ai_provider: 'Provider AI utama gagal / pulih',
  wa: 'WhatsApp terputus atau logout',
  level: 'Saran naik level',
  hot_lead: 'Hot lead baru'
}

const DEFAULTS = {
  enabled: true,
  token: '',
  chatIds: [],
  types: Object.fromEntries(Object.keys(TELEGRAM_TYPES).map((k) => [k, true])),
  reminder: { afterMin: 10, everyMin: 10, max: 3 }
}

const clamp = (v, min, max, def) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def
}

export function getTelegramSettings() {
  const s = getSetting('telegram', {}) || {}
  return {
    ...DEFAULTS,
    ...s,
    chatIds: Array.isArray(s.chatIds) ? s.chatIds : [],
    types: { ...DEFAULTS.types, ...(s.types || {}) },
    reminder: { ...DEFAULTS.reminder, ...(s.reminder || {}) }
  }
}

/** Versi aman untuk dashboard: token tidak pernah dikirim balik. */
export function telegramSettingsForClient() {
  const s = getTelegramSettings()
  return { ...s, token: undefined, hasToken: Boolean(s.token), tokenMasked: maskSecret(s.token), configured: isConfigured(s) }
}

export const isConfigured = (s = getTelegramSettings()) => Boolean(s.token && s.chatIds.length)

const TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_-]{30,}$/

/** Simpan pengaturan. `token` kosong/undefined = pertahankan token lama. */
export function saveTelegramSettings(i = {}) {
  const cur = getTelegramSettings()
  let token = cur.token
  if (typeof i.token === 'string' && i.token.trim()) {
    token = i.token.trim()
    if (!TOKEN_RE.test(token)) throw Object.assign(new Error('Format bot token tidak valid (contoh: 123456789:AA…)'), { status: 400 })
  }
  if (i.clearToken) token = ''
  const chatIds = i.chatIds === undefined ? cur.chatIds : normalizeChatIds(i.chatIds)
  const types = { ...cur.types }
  for (const k of Object.keys(TELEGRAM_TYPES)) if (i.types && i.types[k] !== undefined) types[k] = Boolean(i.types[k])
  const r = i.reminder || {}
  const next = {
    enabled: i.enabled === undefined ? cur.enabled : Boolean(i.enabled),
    token,
    chatIds,
    types,
    reminder: {
      afterMin: clamp(r.afterMin ?? cur.reminder.afterMin, 1, 1440, 10),
      everyMin: clamp(r.everyMin ?? cur.reminder.everyMin, 1, 1440, 10),
      max: clamp(r.max ?? cur.reminder.max, 0, 50, 3)
    }
  }
  setSetting('telegram', next)
  bus.emit('telegram:config')
  return telegramSettingsForClient()
}

export function normalizeChatIds(v) {
  const list = Array.isArray(v) ? v : String(v || '').split(/[\s,]+/)
  const out = []
  for (const raw of list) {
    const id = String(raw).trim()
    if (!id) continue
    // ID numerik (bisa negatif untuk grup) atau @username kanal.
    if (!/^-?\d{3,20}$/.test(id) && !/^@[A-Za-z0-9_]{4,64}$/.test(id)) {
      throw Object.assign(new Error(`Chat ID tidak valid: ${id}`), { status: 400 })
    }
    if (!out.includes(id)) out.push(id)
  }
  return out.slice(0, 10)
}

/** Escape teks untuk parse mode HTML Telegram. */
export function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

async function call(token, method, body) {
  const res = await fetch(`${API_BASE()}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  })
  let data = null
  try {
    data = await res.json()
  } catch {}
  if (!res.ok || !data?.ok) {
    const desc = data?.description || `HTTP ${res.status}`
    const err = new Error(friendlyError(res.status, desc))
    err.status = res.status
    throw err
  }
  return data.result
}

function friendlyError(status, desc) {
  if (status === 401) return 'Bot token salah atau sudah dicabut (401 Unauthorized)'
  if (status === 403) return `Bot diblokir atau belum di-/start di chat ini (${desc})`
  if (status === 400 && /chat not found/i.test(desc)) return 'Chat tidak ditemukan. Kirim /start ke bot dulu, lalu cek chat ID.'
  if (status === 409) return 'Bot sedang memakai webhook, jadi getUpdates tidak bisa dipakai. Hapus webhook dulu.'
  return `Telegram: ${desc}`
}

/** Kirim HTML ke semua chat ID. Mengembalikan hasil per chat. Tidak pernah melempar. */
export async function sendTelegram(html, { settings = getTelegramSettings() } = {}) {
  if (!isConfigured(settings)) return []
  const text = html.length > MAX_TEXT ? html.slice(0, MAX_TEXT - 1) + '…' : html
  return Promise.all(
    settings.chatIds.map(async (chatId) => {
      try {
        await call(settings.token, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } })
        return { chatId, ok: true }
      } catch (err) {
        log.warn({ chatId, err: err.message }, 'gagal kirim notifikasi Telegram')
        return { chatId, ok: false, error: err.message }
      }
    })
  )
}

/**
 * Kirim notifikasi jika jenisnya aktif. Dipakai notify/index.js.
 * @returns {Promise<boolean>} true jika minimal satu chat menerima
 */
export async function notifyTelegram(type, html) {
  try {
    const s = getTelegramSettings()
    if (!s.enabled || !isConfigured(s) || s.types[type] === false) return false
    const results = await sendTelegram(html, { settings: s })
    return results.some((r) => r.ok)
  } catch (err) {
    log.warn({ err: err.message }, 'notifikasi Telegram gagal')
    return false
  }
}

/** Tombol "Kirim tes" (memakai token tersimpan jika tidak diberikan). */
export async function sendTest({ token, chatIds } = {}) {
  const cur = getTelegramSettings()
  const settings = {
    ...cur,
    token: (typeof token === 'string' && token.trim()) || cur.token,
    chatIds: chatIds === undefined ? cur.chatIds : normalizeChatIds(chatIds)
  }
  if (!settings.token) throw Object.assign(new Error('Isi bot token dulu'), { status: 400 })
  if (!settings.chatIds.length) throw Object.assign(new Error('Isi minimal satu chat ID (atau klik Deteksi chat ID)'), { status: 400 })
  return sendTelegram('<b>Tes notifikasi</b>\nNotifikasi agen CS WhatsApp sudah tersambung ke chat ini.', { settings })
}

/** Tombol "Deteksi chat ID": baca getUpdates setelah admin mengirim /start ke bot. */
export async function detectChatIds({ token } = {}) {
  const t = (typeof token === 'string' && token.trim()) || getTelegramSettings().token
  if (!t) throw Object.assign(new Error('Isi bot token dulu'), { status: 400 })
  const me = await call(t, 'getMe')
  const updates = await call(t, 'getUpdates', { limit: 100, allowed_updates: ['message', 'channel_post', 'my_chat_member'] })
  const chats = new Map()
  for (const u of updates || []) {
    const chat = u.message?.chat || u.channel_post?.chat || u.my_chat_member?.chat
    if (!chat) continue
    const name = chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || String(chat.id)
    chats.set(String(chat.id), { id: String(chat.id), name, type: chat.type, username: chat.username || null })
  }
  return { bot: { username: me?.username || null, name: me?.first_name || null }, chats: [...chats.values()] }
}
