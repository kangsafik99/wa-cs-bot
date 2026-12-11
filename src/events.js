// Event bus internal. socket.js meneruskan event ini ke dashboard.
//   message:new     { contact, message }
//   message:update  { contactId, message }
//   contact:update  { contact }
//   wa:status       status koneksi WhatsApp
//   knowledge:update { id, source?, deleted?, stats }
//   ai:health       ringkasan kesehatan provider AI
//   ai:primary      { state: 'down'|'up', provider, error? }  (untuk notifikasi Telegram, fase 5)
//   ai:all_failed   { purpose, attempts }
//   ai:config       pengaturan AI berubah
import { EventEmitter } from 'node:events'

export const bus = new EventEmitter()
bus.setMaxListeners(50)
