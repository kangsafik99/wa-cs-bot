// Bootstrap: Express + Socket.IO + klien WhatsApp + router pesan.
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import express from 'express'
import { config } from './config.js'
import { logger } from './logger.js'
import { getDb, closeDb } from './db/index.js'
import { initAdminPassword, makeSessionMiddleware, requireAuth } from './auth.js'
import { authRouter } from './routes/auth.js'
import { apiRouter } from './routes/api.js'
import { attachSocket } from './socket.js'
import { wa } from './wa/client.js'
import { attachRouter } from './core/router.js'

async function main() {
  await fs.mkdir(config.dataDir, { recursive: true })
  getDb() // buka DB + migrasi
  initAdminPassword()

  const app = express()
  // Di balik proxy Easypanel (HTTPS di-terminasi di proxy).
  app.set('trust proxy', 1)
  app.disable('x-powered-by')

  // Healthcheck tanpa login.
  app.get('/health', (req, res) => res.json({ ok: true, wa: wa.status, uptime: Math.round(process.uptime()) }))

  const sessionMiddleware = makeSessionMiddleware()
  app.use(sessionMiddleware)
  app.use(express.json({ limit: '1mb' }))

  app.use('/api/auth', authRouter)
  app.use('/api', requireAuth, apiRouter)

  // Halaman dashboard. Semua halaman selain login butuh sesi.
  const pub = path.join(config.root, 'public')
  app.get('/login', (req, res) => res.sendFile(path.join(pub, 'login.html')))
  app.use('/assets', express.static(path.join(pub, 'assets'), { maxAge: '1h' }))
  app.get('/', (req, res) => {
    if (!req.session?.authed) return res.redirect('/login')
    res.sendFile(path.join(pub, 'index.html'))
  })

  const server = http.createServer(app)
  attachSocket(server, sessionMiddleware)
  server.listen(config.port, () => logger.info({ port: config.port }, 'HTTP server jalan'))

  attachRouter(wa)
  await wa.start()

  // Shutdown rapi: tutup socket WA tanpa logout, server HTTP, lalu DB.
  let shuttingDown = false
  const shutdown = async (signal) => {
    if (shuttingDown) return
    shuttingDown = true
    logger.info({ signal }, 'mematikan aplikasi...')
    const force = setTimeout(() => process.exit(1), 10_000)
    force.unref()
    try {
      await wa.stop()
    } catch (err) {
      logger.error({ err }, 'gagal menutup WA')
    }
    server.close(() => {
      try {
        closeDb()
      } catch {}
      process.exit(0)
    })
    // Tutup koneksi socket.io/keep-alive supaya server.close tidak menggantung.
    server.closeAllConnections?.()
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
}

// Jangan sampai crash karena error tak tertangkap di luar alur utama.
process.on('unhandledRejection', (err) => logger.error({ err }, 'unhandledRejection'))
process.on('uncaughtException', (err) => logger.error({ err }, 'uncaughtException'))

main().catch((err) => {
  logger.fatal({ err }, 'gagal start')
  process.exit(1)
})
