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
import { startAgent, stopAgent, setAgentTransport } from './core/agent/modes.js'
import { startHandover, stopHandover } from './core/handover.js'
import { startCapi, stopCapi } from './core/capi.js'
import { backfillAttribution } from './core/attribution.js'
import { sendText } from './wa/send.js'
import { readinessStats } from './core/agent/scoring.js'
import { startNotifier, stopNotifier, setReadinessSource } from './notify/index.js'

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

  // Dashboard React (hasil build web/dist). Halaman login & proteksi rute ditangani
  // di sisi klien; semua data tetap lewat /api yang wajib login.
  const dist = path.join(config.root, 'web', 'dist')
  app.use('/api', (req, res) => res.status(404).json({ error: 'Tidak ditemukan' }))
  app.use('/assets', express.static(path.join(dist, 'assets'), { maxAge: '1y', immutable: true }))
  app.use(express.static(dist, { index: false, maxAge: '1h' }))
  // Fallback SPA: rute seperti /inbox/12 dilayani index.html.
  app.get('/{*splat}', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(path.join(dist, 'index.html'), (err) => {
      if (err) res.status(503).send('Dashboard belum di-build. Jalankan: npm run build')
    })
  })

  const server = http.createServer(app)
  attachSocket(server, sessionMiddleware)
  server.listen(config.port, () => logger.info({ port: config.port }, 'HTTP server jalan'))

  attachRouter(wa)
  // Mode Otomatis mengirim lewat WA yang sama (jeda acak + "mengetik").
  setAgentTransport({
    isReady: () => wa.status === 'open',
    send: (contact, text, draftId) => sendText(wa.sock, contact, text, { sender: 'bot', draftId })
  })
  startAgent()
  startHandover()
  // Fase 8: isi atribusi iklan kontak lama (sekali), lalu antrian Conversions API.
  try {
    backfillAttribution()
  } catch (err) {
    logger.error({ err }, 'backfill atribusi iklan gagal')
  }
  startCapi()
  setReadinessSource(readinessStats)
  startNotifier({ wa })
  await wa.start()

  // Shutdown rapi: tutup socket WA tanpa logout, server HTTP, lalu DB.
  let shuttingDown = false
  const shutdown = async (signal) => {
    if (shuttingDown) return
    shuttingDown = true
    logger.info({ signal }, 'mematikan aplikasi...')
    stopAgent()
    stopHandover()
    stopCapi()
    stopNotifier()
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
