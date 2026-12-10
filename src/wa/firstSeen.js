// Fase 1: catat isi mentah pesan pertama dari kontak baru ke
// data/raw-first-messages.log untuk memeriksa metadata iklan (Click-to-WhatsApp).
// Status "kontak baru" ditentukan dari tabel contacts di DB (router.js).
import fsp from 'node:fs/promises'
import { BufferJSON } from 'baileys'
import { config } from '../config.js'
import { extractContextInfo } from './message.js'

/** Tulis satu baris JSON berisi pesan mentah + ringkasan contextInfo. */
export async function logRawFirstMessage(msg, identity) {
  const ctx = extractContextInfo(msg.message)
  const line = JSON.stringify(
    {
      loggedAt: new Date().toISOString(),
      identity,
      // Ringkasan cepat. Nama field iklan harus dicek dari isi `raw` di bawah.
      hasExternalAdReply: Boolean(ctx?.externalAdReply),
      contextInfoKeys: ctx ? Object.keys(ctx) : [],
      raw: msg
    },
    BufferJSON.replacer
  )
  await fsp.mkdir(config.dataDir, { recursive: true })
  await fsp.appendFile(config.rawFirstMessagesLog, line + '\n')
}
