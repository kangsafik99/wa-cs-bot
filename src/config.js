// Konfigurasi dasar dari .env.
// Mulai fase 2, config yang bisa diubah dari dashboard akan disimpan di DB.
import 'dotenv/config'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

const bool = (v, def = false) => (v === undefined || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()))

const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data')

export const config = {
  root: ROOT,
  port: Number(process.env.PORT || 3000),
  publicUrl: process.env.PUBLIC_URL || '',
  logLevel: process.env.LOG_LEVEL || 'info',
  dataDir: DATA_DIR,
  authDir: path.join(DATA_DIR, 'auth'),
  rawFirstMessagesLog: path.join(DATA_DIR, 'raw-first-messages.log'),
  seenContactsFile: path.join(DATA_DIR, 'seen-contacts.json'),
  // Nomor untuk pairing code (angka saja, dengan kode negara). Kosong = pakai QR.
  pairingNumber: (process.env.PAIRING_NUMBER || '').replace(/\D/g, ''),
  // Fase 1: balas "ping" dengan "pong" untuk tes koneksi.
  pingPong: bool(process.env.PING_PONG, true),
  // Sinkronisasi riwayat saat login pertama (dipakai penuh di fase 4).
  historySync: bool(process.env.HISTORY_SYNC, false)
}
