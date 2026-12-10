import { Router } from 'express'
import QRCode from 'qrcode'
import { wa } from '../wa/client.js'
import { sendText } from '../wa/send.js'
import {
  listChats, listMessages, getContact, markRead, getStats, getQueueCounts, setContactStatus, countMessages, getSetting, QUEUE_FILTERS
} from '../db/repo.js'
import { bus } from '../events.js'
import { logger } from '../logger.js'

const log = logger.child({ mod: 'api' })

/** Status WA untuk dashboard, QR sudah dalam bentuk gambar (data URL). */
export async function waStatusForClient() {
  const s = wa.getStatus()
  return {
    status: s.status,
    me: s.me,
    lastError: s.lastError,
    pairingCode: s.pairingCode,
    qrImage: s.qr ? await QRCode.toDataURL(s.qr, { width: 300, margin: 2 }) : null
  }
}

const asyncRoute = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    log.error({ err: err?.message, path: req.path }, 'api error')
    res.status(err.status || 500).json({ error: err.message || 'Terjadi kesalahan' })
  })

export const apiRouter = Router()

// ---------- koneksi WhatsApp ----------
apiRouter.get('/wa/status', asyncRoute(async (req, res) => res.json(await waStatusForClient())))

apiRouter.post('/wa/pairing', asyncRoute(async (req, res) => {
  try {
    const code = await wa.requestPairing(req.body?.phone)
    res.json({ code })
  } catch (err) {
    // WhatsApp bisa menolak, mis. rate-overlimit.
    res.status(400).json({ error: err.message })
  }
}))

apiRouter.post('/wa/restart', asyncRoute(async (req, res) => {
  await wa.restart()
  res.json({ ok: true })
}))

apiRouter.post('/wa/logout', asyncRoute(async (req, res) => {
  await wa.logout()
  res.json({ ok: true })
}))

// ---------- chat ----------
apiRouter.get('/chats', asyncRoute(async (req, res) => {
  const queue = String(req.query.queue || 'semua')
  if (!(queue in QUEUE_FILTERS)) return res.status(400).json({ error: 'Antrian tidak dikenal' })
  res.json(
    listChats({
      search: String(req.query.search || ''),
      queue,
      sort: req.query.sort === 'terlama' ? 'terlama' : 'terbaru',
      limit: Math.min(500, Number(req.query.limit) || 200)
    })
  )
}))

apiRouter.get('/queues', asyncRoute(async (req, res) => res.json(getQueueCounts())))

apiRouter.get('/chats/:id', asyncRoute(async (req, res) => {
  const contact = getContact(Number(req.params.id))
  if (!contact) return res.status(404).json({ error: 'Kontak tidak ditemukan' })
  const before = req.query.before ? Number(req.query.before) : null
  res.json({ contact, messageCount: countMessages(contact.id), messages: listMessages(contact.id, { before, limit: Math.min(200, Number(req.query.limit) || 50) }) })
}))

apiRouter.post('/chats/:id/read', asyncRoute(async (req, res) => {
  const id = Number(req.params.id)
  markRead(id)
  bus.emit('contact:update', { contact: getContact(id) })
  res.json({ ok: true })
}))

apiRouter.post('/chats/:id/send', asyncRoute(async (req, res) => {
  const contact = getContact(Number(req.params.id))
  if (!contact) return res.status(404).json({ error: 'Kontak tidak ditemukan' })
  const text = String(req.body?.text || '').trim()
  if (!text) return res.status(400).json({ error: 'Pesan kosong' })
  if (text.length > 4000) return res.status(400).json({ error: 'Pesan terlalu panjang' })
  if (wa.status !== 'open') return res.status(409).json({ error: 'WhatsApp belum terhubung' })
  // Balasan manual admin: tanpa jeda mengetik, tercatat sebagai human_dashboard.
  await sendText(wa.sock, contact, text, { typing: false, sender: 'human_dashboard' })
  res.json({ ok: true })
}))

// Ambil alih / kembalikan ke agen. Logika handover lengkap (timeout, notifikasi) di fase 6.
apiRouter.post('/chats/:id/status', asyncRoute(async (req, res) => {
  const id = Number(req.params.id)
  if (!getContact(id)) return res.status(404).json({ error: 'Kontak tidak ditemukan' })
  const contact = setContactStatus(id, String(req.body?.status || ''))
  bus.emit('contact:update', { contact })
  res.json({ contact })
}))

// ---------- ringkasan status (header dashboard) ----------
apiRouter.get('/overview', asyncRoute(async (req, res) => {
  res.json({
    wa: wa.getStatus().status,
    // Mode agen & provider AI baru aktif di fase 3–6; default sesuai spesifikasi.
    agentMode: getSetting('agent_mode', 'belajar'),
    ai: { configured: false, provider: null, healthy: null }
  })
}))

// ---------- statistik ----------
apiRouter.get('/stats', asyncRoute(async (req, res) => res.json(getStats())))
