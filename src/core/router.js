// Alur pesan masuk (lihat CLAUDE.md).
// Fase 4: simpan pesan + realtime ke dashboard, catat pesan pertama kontak baru,
// lalu agen (mode Belajar: draf bayangan, tidak pernah dikirim). Balasan manusia
// (HP/dashboard) dijadikan contoh lewat event bus di core/agent/modes.js.
// Fase berikutnya menambahkan filter, ratelimit, handover, menu, dst.
import { BufferJSON } from 'baileys'
import { config } from '../config.js'
import { logger } from '../logger.js'
import { bus } from '../events.js'
import { upsertContact, insertMessage, getContact } from '../db/repo.js'
import { sendText } from '../wa/send.js'
import { logRawFirstMessage } from '../wa/firstSeen.js'
import { SENDER_BY_DIRECTION, messageTimestamp } from '../wa/message.js'
import { onCustomerMessage } from './agent/modes.js'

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

  // Agen: keputusan sesuai mode (fase 4: draf bayangan di mode Belajar).
  onCustomerMessage(contact.id)
}
