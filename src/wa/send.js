// Kirim pesan dari bot: status "sedang mengetik", jeda acak, dan pencatatan
// ID pesan supaya echo `fromMe`-nya bisa dibedakan dari pesan yang diketik CS di HP.
import { generateMessageIDV2 } from 'baileys'
import { logger } from '../logger.js'

const MAX_IDS = 5000
// Fase 1: disimpan di memori. Mulai fase 2 juga tercatat di DB (tabel messages).
const botSentIds = new Map()

export function rememberBotId(id) {
  botSentIds.set(id, Date.now())
  if (botSentIds.size > MAX_IDS) {
    // Hapus yang paling lama (Map menjaga urutan insert).
    const oldest = botSentIds.keys().next().value
    botSentIds.delete(oldest)
  }
}

export function isBotSentId(id) {
  return Boolean(id) && botSentIds.has(id)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const randomDelay = (min = 1000, max = 3000) => min + Math.floor(Math.random() * (max - min))

/**
 * Kirim teks ke pelanggan.
 * @param {import('baileys').WASocket} sock
 * @param {string} jid JID tujuan (pakai `replyJid` dari identitas kontak)
 * @param {string} text
 * @param {{typing?: boolean}} [opts]
 */
export async function sendText(sock, jid, text, { typing = true } = {}) {
  if (!sock) throw new Error('Socket WhatsApp belum siap')
  if (typing) {
    try {
      await sock.sendPresenceUpdate('composing', jid)
      await sleep(randomDelay())
      await sock.sendPresenceUpdate('paused', jid)
    } catch (err) {
      logger.debug({ err }, 'gagal kirim presence, lanjut kirim pesan')
    }
  }
  // ID dibuat dan dicatat SEBELUM mengirim, karena Baileys bisa memancarkan
  // event upsert untuk pesan sendiri sebelum sendMessage selesai.
  const messageId = generateMessageIDV2(sock.user?.id)
  rememberBotId(messageId)
  const sent = await sock.sendMessage(jid, { text }, { messageId })
  if (sent?.key?.id && sent.key.id !== messageId) rememberBotId(sent.key.id)
  return sent
}
