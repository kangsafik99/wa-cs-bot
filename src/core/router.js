// Alur pesan masuk (lihat CLAUDE.md):
//   filter (grup/status/newsletter di wa/message.js; daftar blokir di sini)
//   → ratelimit (pesan berlebih tetap disimpan, ditandai 'spam', agen diam)
//   → simpan pesan → atribusi iklan (externalAdReply) → (kontak baru: catat pesan mentah)
//   → deteksi hot lead (+ LeadSubmitted ke Meta CAPI)
//   → kontak berstatus human? berhenti (dashboard sudah menerima pesannya)
//   → kata kunci handover? handover (tanpa balasan ke pelanggan)
//   → menu aktif & cocok? balasan menu (deterministik, semua mode)
//   → di luar jam kerja? pesan jam kerja (sekali per periode tutup), agen diam
//   → agen sesuai mode (core/agent/modes.js)
// Balasan manusia (HP/dashboard) dijadikan contoh lewat event bus di modes.js.
import { BufferJSON } from 'baileys'
import { config } from '../config.js'
import { logger } from '../logger.js'
import { bus } from '../events.js'
import { getDb } from '../db/index.js'
import { upsertContact, insertMessage, getContact } from '../db/repo.js'
import { sendText } from '../wa/send.js'
import { logRawFirstMessage } from '../wa/firstSeen.js'
import { SENDER_BY_DIRECTION, messageTimestamp } from '../wa/message.js'
import { onCustomerMessage } from './agent/modes.js'
import { detectHandoverKeyword, handoverContact } from './handover.js'
import { getMenuSettings, matchMenu, renderMenu } from './menu.js'
import { getLimits, isBlocked, exceedsPerMinute } from './ratelimit.js'
import { detectLeadKeyword } from './leads.js'
import { getHours, isOpen, needsHoursNotice } from './hours.js'
import { attributeMessage } from './attribution.js'

const log = logger.child({ mod: 'router' })

/**
 * @param {import('../wa/client.js').wa} wa
 */
export function attachRouter(wa) {
  wa.on('message', (evt) => {
    handleMessage(wa, evt).catch((err) => log.error({ err }, 'router error'))
  })
}

export async function handleMessage(wa, { msg, type, direction, identity, content }) {
  const inbound = direction === 'inbound'
  const limits = getLimits()
  // Daftar blokir: pesan masuk dari nomor ini dibuang (tidak disimpan).
  if (inbound && isBlocked(identity.phone, limits)) {
    log.info({ phone: identity.phone }, 'pesan dari nomor yang diblokir diabaikan')
    return
  }
  // Nama dari pushName hanya valid untuk pesan pelanggan (fromMe = nama kita sendiri).
  const { contact, isNew } = upsertContact(identity, { name: inbound ? msg.pushName || null : null })
  // Limit per menit (hanya pesan realtime): pesan berlebih disimpan tetapi diabaikan agen.
  const spam = inbound && type === 'notify' && exceedsPerMinute(contact, { s: limits })

  const message = insertMessage({
    contactId: contact.id,
    waId: msg.key.id,
    direction: inbound ? 'in' : 'out',
    sender: SENDER_BY_DIRECTION[direction],
    type: content.type,
    text: content.text,
    ts: messageTimestamp(msg),
    status: inbound ? null : 'sent',
    raw: isNew && inbound ? JSON.stringify(msg, BufferJSON.replacer) : null,
    ignored: spam ? 'spam' : null
  })
  // null = sudah tersimpan (mis. echo pesan yang dikirim lewat aplikasi ini).
  if (!message) return

  const summary = { type, direction, contactId: contact.id, phone: contact.phone, msgId: msg.key.id, contentType: content.type, text: content.text.slice(0, 200) }
  bus.emit('message:new', { contact: getContact(contact.id), message })

  if (direction === 'outbound_human') {
    // Balasan yang diketik CS langsung dari HP: jadi bahan belajar (lihat modes.js).
    log.info(summary, 'pesan keluar (diketik manusia di HP)')
    return
  }
  if (!inbound) {
    log.info(summary, `pesan keluar (${direction === 'outbound_bot' ? 'dari bot' : 'dari dashboard'})`)
    return
  }

  // Pesan masuk dari pelanggan. Hanya proses yang realtime (notify),
  // bukan pesan riwayat/backfill (append).
  if (type !== 'notify') return
  // Atribusi iklan Click-to-WhatsApp (sebelum deteksi hot lead, supaya LeadSubmitted tahu sumbernya).
  try {
    attributeMessage(contact.id, msg)
  } catch (err) {
    log.error({ err: err?.message }, 'atribusi iklan gagal')
  }
  if (spam) {
    log.warn({ ...summary, perMinute: limits.perMinute }, 'limit pesan per menit terlampaui: pesan disimpan, agen mengabaikan')
    return
  }
  log.info(summary, 'pesan masuk')

  if (isNew) {
    try {
      await logRawFirstMessage(msg, identity)
      log.info({ contactId: contact.id }, 'kontak baru, pesan mentah dicatat di raw-first-messages.log')
    } catch (err) {
      log.error({ err }, 'gagal mencatat pesan pertama')
    }
  }

  if (config.pingPong && content.text.trim().toLowerCase() === 'ping') {
    try {
      await sendText(wa.sock, contact, 'pong', { sender: 'bot' })
    } catch (err) {
      log.error({ err: err?.message }, 'gagal membalas pong')
    }
    return
  }

  try {
    detectLeadKeyword(contact.id, content.text)
  } catch (err) {
    log.error({ err: err?.message }, 'deteksi hot lead gagal')
  }

  const current = getContact(contact.id)
  if (current?.status === 'human') {
    log.debug({ contactId: contact.id }, 'kontak ditangani manusia: agen diam')
    return
  }

  const kw = detectHandoverKeyword(content.text)
  if (kw) {
    handoverContact(contact.id, { reason: `Pelanggan mengetik "${kw}"`, message: content.text, by: 'pelanggan' })
    return
  }

  if (await handleMenu(wa, current, content.text)) return
  if (await handleHours(wa, current)) return

  // Agen: keputusan sesuai mode.
  onCustomerMessage(contact.id)
}

/**
 * Menu CS angka. @returns {Promise<boolean>} true jika pesan sudah ditangani menu.
 */
export async function handleMenu(wa, contact, text) {
  const settings = getMenuSettings()
  const m = matchMenu({ text, settings, menuAt: contact.menu_at })
  if (!m) return false
  const setMenuAt = (v) => getDb().prepare('UPDATE contacts SET menu_at = ? WHERE id = ?').run(v, contact.id)
  if (m.type === 'item' && m.item.action === 'handover') {
    setMenuAt(null)
    handoverContact(contact.id, { reason: `Pelanggan memilih menu "${m.item.label}"`, message: text, by: 'pelanggan' })
    return true
  }
  const reply =
    m.type === 'item' ? m.item.reply : m.type === 'invalid' ? `Pilihan tidak tersedia.\n\n${renderMenu(settings)}` : renderMenu(settings)
  if (m.type !== 'item') setMenuAt(Math.floor(Date.now() / 1000))
  try {
    await sendText(wa.sock, contact, reply, { sender: 'bot' })
    log.info({ contactId: contact.id, menu: m.type, item: m.index }, 'balasan menu terkirim')
  } catch (err) {
    log.error({ err: err?.message, contactId: contact.id }, 'gagal mengirim balasan menu')
  }
  return true
}

/**
 * Jam operasional. @returns {Promise<boolean>} true jika di luar jam kerja (agen diam).
 * Pesan "di luar jam kerja" dikirim sekali per periode tutup.
 */
export async function handleHours(wa, contact, { nowSec = Math.floor(Date.now() / 1000), settings = getHours() } = {}) {
  if (!settings.enabled) return false
  if (isOpen(new Date(nowSec * 1000), settings)) return false
  if (needsHoursNotice({ lastNoticeAt: contact.hours_notice_at, nowSec, s: settings })) {
    getDb().prepare('UPDATE contacts SET hours_notice_at = ? WHERE id = ?').run(nowSec, contact.id)
    try {
      await sendText(wa.sock, contact, settings.message, { sender: 'bot', ignored: 'hours' })
      log.info({ contactId: contact.id }, 'pesan di luar jam kerja terkirim')
    } catch (err) {
      log.error({ err: err?.message, contactId: contact.id }, 'gagal mengirim pesan di luar jam kerja')
    }
  } else {
    log.debug({ contactId: contact.id }, 'di luar jam kerja: pesan jam kerja sudah dikirim periode ini, agen diam')
  }
  return true
}
