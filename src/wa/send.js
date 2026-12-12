// Kirim pesan keluar: status "sedang mengetik", jeda acak, pencatatan ID pesan
// (supaya echo `fromMe`-nya bisa dibedakan dari pesan yang diketik CS di HP),
// dan penyimpanan ke DB.
import { generateMessageIDV2 } from 'baileys'
import { logger } from '../logger.js'
import { bus } from '../events.js'
import { insertMessage, setMessageStatus, getContact, findOutgoingSender } from '../db/repo.js'

const MAX_IDS = 5000
// Cache memori: ID pesan → pengirim ('bot' | 'human_dashboard').
// Setelah restart, cadangannya adalah tabel messages (findOutgoingSender).
const sentIds = new Map()

export function rememberSentId(id, sender = 'bot') {
  sentIds.set(id, sender)
  if (sentIds.size > MAX_IDS) sentIds.delete(sentIds.keys().next().value)
}

/** Pengirim pesan keluar yang dikirim lewat aplikasi ini, atau null jika bukan. */
export function getSentKind(id) {
  if (!id) return null
  if (sentIds.has(id)) return sentIds.get(id)
  try {
    return findOutgoingSender(id)
  } catch {
    return null
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// Jeda acak 1–3 detik sebelum mengirim (dengan status "mengetik"). Bisa diperkecil untuk tes.
let delayRange = [1000, 3000]
export function setTypingDelay(min, max) {
  delayRange = [min, max]
}
const randomDelay = () => delayRange[0] + Math.floor(Math.random() * Math.max(0, delayRange[1] - delayRange[0]))

/**
 * Kirim teks ke kontak dan simpan ke DB.
 * @param {import('baileys').WASocket} sock
 * @param {object} contact baris tabel contacts
 * @param {string} text
 * @param {{typing?: boolean, sender?: 'bot'|'human_dashboard', draftId?: number}} [opts]
 */
export async function sendText(sock, contact, text, { typing = true, sender = 'bot', draftId = null, ignored = null } = {}) {
  if (!sock) throw new Error('WhatsApp belum terhubung')
  const jid = contact.reply_jid
  // ID dibuat dan dicatat SEBELUM mengirim, karena Baileys bisa memancarkan
  // event upsert untuk pesan sendiri sebelum sendMessage selesai.
  const messageId = generateMessageIDV2(sock.user?.id)
  rememberSentId(messageId, sender)
  const row = insertMessage({
    contactId: contact.id,
    waId: messageId,
    direction: 'out',
    sender,
    type: 'conversation',
    text,
    status: 'pending',
    draftId,
    // 'hours' = pesan otomatis "di luar jam kerja": chat tetap di "Perlu dibalas".
    ignored
  })
  if (row) bus.emit('message:new', { contact: getContact(contact.id), message: row })

  // Baris pesan dicatat SEBELUM jeda "sedang mengetik": pesan pelanggan yang masuk
  // selama jeda itu berurutan SESUDAH balasan ini, sehingga tetap dianggap belum
  // dibalas dan agen membuat draf baru untuknya.
  if (typing) {
    try {
      await sock.sendPresenceUpdate('composing', jid)
      await sleep(randomDelay())
      await sock.sendPresenceUpdate('paused', jid)
    } catch (err) {
      logger.debug({ err }, 'gagal kirim presence, lanjut kirim pesan')
    }
  }

  try {
    const sent = await sock.sendMessage(jid, { text }, { messageId })
    if (sent?.key?.id && sent.key.id !== messageId) rememberSentId(sent.key.id, sender)
    logger.info({ mod: 'send', contactId: contact.id, sender, msgId: messageId, text: text.slice(0, 200) }, `pesan keluar terkirim (${sender === 'bot' ? 'dari bot' : 'dari dashboard'})`)
    if (row) {
      setMessageStatus(row.id, 'sent', sent?.key?.id)
      bus.emit('message:update', { contactId: contact.id, message: { ...row, status: 'sent' } })
    }
    return Object.assign(sent || {}, { messageRowId: row?.id ?? null })
  } catch (err) {
    if (row) {
      setMessageStatus(row.id, 'failed')
      bus.emit('message:update', { contactId: contact.id, message: { ...row, status: 'failed' } })
    }
    throw err
  }
}
