// Alur pesan masuk. Fase 1: log, catat pesan pertama kontak baru, ping → pong,
// dan bedakan pesan fromMe dari HP (CS manusia) dengan pesan yang dikirim bot.
// Fase berikutnya menambahkan filter, ratelimit, DB, agen, dst. (lihat CLAUDE.md).
import { config } from '../config.js'
import { logger } from '../logger.js'
import { sendText } from '../wa/send.js'
import { markSeen, logRawFirstMessage } from '../wa/firstSeen.js'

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
  const summary = {
    type,
    direction,
    contact: identity.id,
    phone: identity.phone,
    msgId: msg.key.id,
    contentType: content.type,
    text: content.text.slice(0, 200)
  }

  if (direction === 'outbound_bot') {
    log.info(summary, 'pesan keluar (dari bot)')
    return
  }
  if (direction === 'outbound_human') {
    // Balasan yang diketik CS langsung dari HP. Fase 4: jadi bahan belajar.
    log.info(summary, 'pesan keluar (diketik manusia di HP)')
    return
  }

  // Pesan masuk dari pelanggan. Hanya proses yang realtime (notify),
  // bukan pesan riwayat/backfill (append).
  if (type !== 'notify') return
  log.info(summary, 'pesan masuk')

  if (markSeen(identity)) {
    try {
      await logRawFirstMessage(msg, identity)
      log.info({ contact: identity.id }, 'kontak baru, pesan mentah dicatat di raw-first-messages.log')
    } catch (err) {
      log.error({ err }, 'gagal mencatat pesan pertama')
    }
  }

  if (config.pingPong && content.text.trim().toLowerCase() === 'ping') {
    try {
      await sendText(wa.sock, identity.replyJid, 'pong')
    } catch (err) {
      log.error({ err: err?.message }, 'gagal membalas pong')
    }
  }
}
