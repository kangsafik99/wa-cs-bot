// Keputusan reconnect berdasarkan kode status saat koneksi tertutup.
// Mengikuti tabel "Stream error status codes" di baileys.wiki (v7.2.0).
import { DisconnectReason } from 'baileys'

const MAX_DELAY_MS = 60_000
const BASE_DELAY_MS = 2_000

/**
 * @param {number|undefined} statusCode kode dari lastDisconnect.error.output.statusCode
 * @param {number} attempt jumlah percobaan reconnect berturut-turut sebelumnya
 * @returns {{action: 'reconnect', delayMs: number} | {action: 'relogin', reason: string} | {action: 'stop', reason: string}}
 */
export function decideReconnect(statusCode, attempt = 0) {
  switch (statusCode) {
    case DisconnectReason.loggedOut: // 401: perangkat dihapus / logout
      return { action: 'relogin', reason: 'logout' }
    case DisconnectReason.connectionReplaced: // 440: sesi diambil klien lain
      return { action: 'stop', reason: 'connectionReplaced' }
    case DisconnectReason.forbidden: // 403
      return { action: 'stop', reason: 'forbidden' }
    case DisconnectReason.multideviceMismatch: // 411
      return { action: 'stop', reason: 'multideviceMismatch' }
    case DisconnectReason.restartRequired: // 515: normal setelah pairing
      return { action: 'reconnect', delayMs: 0 }
    default: {
      // 408, 428, 500, 503, error jaringan, dll.: coba lagi dengan backoff.
      const delayMs = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** Math.max(0, attempt))
      return { action: 'reconnect', delayMs }
    }
  }
}
