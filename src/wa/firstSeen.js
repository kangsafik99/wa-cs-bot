// Fase 1: catat isi mentah pesan pertama dari kontak baru ke
// data/raw-first-messages.log untuk memeriksa metadata iklan (Click-to-WhatsApp).
// Daftar kontak yang sudah terlihat disimpan di data/seen-contacts.json.
// Mulai fase 2, status "kontak baru" dibaca dari tabel contacts di DB.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import { BufferJSON } from 'baileys'
import { config } from '../config.js'
import { logger } from '../logger.js'
import { extractContextInfo } from './message.js'

let seen = null

function load() {
  if (seen) return seen
  try {
    seen = new Set(JSON.parse(fs.readFileSync(config.seenContactsFile, 'utf8')))
  } catch {
    seen = new Set()
  }
  return seen
}

let saving = Promise.resolve()
function save() {
  const data = JSON.stringify([...seen])
  saving = saving.then(() => fsp.writeFile(config.seenContactsFile, data)).catch((err) => logger.error({ err }, 'gagal simpan seen-contacts'))
  return saving
}

/** Tandai kontak sudah terlihat. Mengembalikan true jika kontak ini baru. */
export function markSeen(identity) {
  const s = load()
  const ids = [identity.id, identity.lid, identity.pn].filter(Boolean)
  const isNew = !ids.some((i) => s.has(i))
  let changed = false
  for (const i of ids) {
    if (!s.has(i)) {
      s.add(i)
      changed = true
    }
  }
  if (changed) save()
  return isNew
}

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
