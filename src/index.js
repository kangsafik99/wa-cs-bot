// Bootstrap aplikasi. Fase 1: HTTP server minimal (/health), klien WhatsApp, router.
// Dashboard + Socket.IO menyusul di fase 2.
import http from 'node:http'
import fs from 'node:fs/promises'
import { config } from './config.js'
import { logger } from './logger.js'
import { wa } from './wa/client.js'
import { attachRouter } from './core/router.js'

async function main() {
  await fs.mkdir(config.dataDir, { recursive: true })

  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      const s = wa.getStatus()
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true, wa: s.status, uptime: Math.round(process.uptime()) }))
      return
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('Dashboard tersedia mulai fase 2.')
  })
  server.listen(config.port, () => logger.info({ port: config.port }, 'HTTP server jalan'))

  attachRouter(wa)
  await wa.start()

  // Shutdown rapi: tutup socket WA tanpa logout, lalu server HTTP.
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
    server.close(() => process.exit(0))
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
