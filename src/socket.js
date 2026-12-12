// Socket.IO untuk dashboard realtime. Hanya klien yang sudah login yang boleh terhubung.
import { Server } from 'socket.io'
import { bus } from './events.js'
import { logger } from './logger.js'
import { waStatusForClient } from './routes/api.js'

export function attachSocket(httpServer, sessionMiddleware) {
  const io = new Server(httpServer, { serveClient: false })

  // Pakai sesi express yang sama untuk autentikasi socket.
  io.engine.use(sessionMiddleware)
  io.use((socket, next) => {
    if (socket.request.session?.authed) return next()
    next(new Error('unauthorized'))
  })

  io.on('connection', async (socket) => {
    try {
      socket.emit('wa:status', await waStatusForClient())
    } catch (err) {
      logger.error({ err }, 'gagal kirim status awal')
    }
  })

  const forward = (event) => (payload) => io.emit(event, payload)
  bus.on('message:new', forward('message:new'))
  bus.on('message:update', forward('message:update'))
  bus.on('contact:update', forward('contact:update'))
  bus.on('knowledge:update', forward('knowledge:update'))
  bus.on('ai:health', forward('ai:health'))
  // Event belajar bisa beruntun (import, sweep); diteruskan paling sering tiap 500 ms.
  let pendingLearning = null
  bus.on('learning:update', (p) => {
    pendingLearning = { ...(pendingLearning || {}), ...p }
    if (pendingLearning.timer) return
    pendingLearning.timer = setTimeout(() => {
      const { timer, ...payload } = pendingLearning
      pendingLearning = null
      io.emit('learning:update', payload)
    }, 500)
  })
  bus.on('agent:mode', forward('agent:mode'))
  bus.on('draft:update', forward('draft:update'))
  bus.on('capi:update', forward('capi:update'))
  bus.on('notification', forward('notification'))
  bus.on('wa:status', async () => {
    try {
      io.emit('wa:status', await waStatusForClient())
    } catch (err) {
      logger.error({ err }, 'gagal kirim status WA')
    }
  })

  return io
}
