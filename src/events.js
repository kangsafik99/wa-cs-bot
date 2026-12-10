// Event bus internal. socket.js meneruskan event ini ke dashboard.
//   message:new     { contact, message }
//   message:update  { contactId, message }
//   contact:update  { contact }
//   wa:status       status koneksi WhatsApp
import { EventEmitter } from 'node:events'

export const bus = new EventEmitter()
bus.setMaxListeners(50)
