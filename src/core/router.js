// Alur pesan masuk (lihat CLAUDE.md):
//   simpan pesan → (kontak baru: catat pesan mentah)
//   → kontak berstatus human? berhenti (dashboard sudah menerima pesannya)
//   → kata kunci handover? handover (tanpa balasan ke pelanggan)
//   → menu aktif & cocok? balasan menu (deterministik, semua mode)
//   → agen sesuai mode (core/agent/modes.js)
// Balasan manusia (HP/dashboard) dijadikan contoh lewat event bus di modes.js.
// Fase berikutnya menambahkan filter, ratelimit, hot lead, jam operasional, atribusi iklan.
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
  // Nama dari pushName hanya valid untuk pesan pelanggan (fromMe = nama kita sendiri).
  const { contact, isNew } = upsertContact(identity, { name: inbound ? msg.pushName || null : null })

  const message = insertMessage({
    contactId: contact.id,
    waId: msg.key.id,
    direction: inbound ? 'in' : 'out',
    sender: SENDER_BY_DIRECTION[direction],
    type: content.type,
    text: content.text,
    ts: messageTimestamp(msg),
    status: inbound ? null : 'sent',
    raw: isNew && inbound ? JSON.stringify(msg, BufferJSON.replacer) : null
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
