import { Router } from 'express'
import QRCode from 'qrcode'
import { wa } from '../wa/client.js'
import { sendText } from '../wa/send.js'
import {
  listChats, listMessages, getContact, markRead, getStats, getQueueCounts, countMessages, QUEUE_FILTERS
} from '../db/repo.js'
import { bus } from '../events.js'
import { asyncRoute } from './util.js'
import { knowledgeRouter } from './knowledge.js'
import { aiRouter } from './ai.js'
import { learningRouter } from './learning.js'
import { setContactExcluded } from '../core/learning/examples.js'
import { getAgentMode } from '../core/learning/settings.js'
import { getHealth } from '../core/ai/index.js'
import { getPendingDraft, approveDraft, rejectDraft, pendingApprovalCount, rateDraft } from '../core/agent/approval.js'
import { telegramRouter } from './telegram.js'
import { agentRouter } from './agent.js'
import { handoverContact, returnToAgent } from '../core/handover.js'
import { listNotifications, markNotificationsRead } from '../notify/index.js'
import { markHotLead, clearHotLead } from '../core/leads.js'
import { capiRouter } from './capi.js'
import { recordClosing, queueEvent, contactCapiSummary } from '../core/capi.js'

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

export const apiRouter = Router()

apiRouter.use('/knowledge', knowledgeRouter)
apiRouter.use('/ai', aiRouter)
apiRouter.use('/learning', learningRouter)
apiRouter.use('/telegram', telegramRouter)
apiRouter.use('/agent', agentRouter)
apiRouter.use('/capi', capiRouter)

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
  res.json({
    contact,
    messageCount: countMessages(contact.id),
    messages: listMessages(contact.id, { before, limit: Math.min(200, Number(req.query.limit) || 50) }),
    draft: getPendingDraft(contact.id),
    capi: contactCapiSummary(contact.id)
  })
}))

// ---------- closing & event Meta (fase 8) ----------
// "Tandai Closing": body { value (IDR), note? }. Purchase dikirim hanya dari aksi admin ini.
apiRouter.post('/chats/:id/closing', asyncRoute(async (req, res) => {
  const id = Number(req.params.id)
  const r = recordClosing(id, { value: req.body?.value, note: req.body?.note, by: 'admin' })
  res.json({ ...r, contact: getContact(id), capi: contactCapiSummary(id) })
}))

// LeadSubmitted manual (mode "manual saja", atau kirim ulang setelah CAPI baru diaktifkan).
apiRouter.post('/chats/:id/lead-event', asyncRoute(async (req, res) => {
  const id = Number(req.params.id)
  if (!getContact(id)) return res.status(404).json({ error: 'Kontak tidak ditemukan' })
  const r = queueEvent(id, 'LeadSubmitted', { by: 'admin' })
  if (!r.event) return res.status(409).json({ error: r.reason })
  res.json({ ...r, capi: contactCapiSummary(id) })
}))

// ---------- antrian persetujuan ----------
// Kirim (apa adanya) atau Edit lalu kirim: body { text? }. Jeda acak + "mengetik" seperti balasan agen.
apiRouter.post('/drafts/:id/send', asyncRoute(async (req, res) => {
  if (wa.status !== 'open') return res.status(409).json({ error: 'WhatsApp belum terhubung' })
  const text = req.body?.text === undefined ? undefined : String(req.body.text)
  const result = await approveDraft(Number(req.params.id), {
    text,
    actor: 'admin',
    send: (contact, body, draftId) => sendText(wa.sock, contact, body, { sender: 'bot', draftId })
  })
  res.json(result)
}))

apiRouter.post('/drafts/:id/reject', asyncRoute(async (req, res) => {
  res.json({ draft: rejectDraft(Number(req.params.id), { reason: String(req.body?.reason || ''), actor: 'admin' }) })
}))

// 👍/👎 balasan otomatis: body { rating: 'up'|'down'|null, correction? }
apiRouter.post('/drafts/:id/rate', asyncRoute(async (req, res) => {
  const rating = req.body?.rating ?? null
  res.json(rateDraft(Number(req.params.id), { rating, correction: String(req.body?.correction || ''), actor: 'admin' }))
}))

// ---------- notifikasi dashboard ----------
apiRouter.get('/notifications', asyncRoute(async (req, res) => res.json(listNotifications(Number(req.query.limit) || 30))))
apiRouter.post('/notifications/read', asyncRoute(async (req, res) => {
  markNotificationsRead()
  res.json({ ok: true })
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

// Ambil alih (human) / kembalikan ke agen. Ambil alih oleh admin tidak dinotifikasi
// ke Telegram (admin sendiri yang melakukannya).
apiRouter.post('/chats/:id/status', asyncRoute(async (req, res) => {
  const id = Number(req.params.id)
  if (!getContact(id)) return res.status(404).json({ error: 'Kontak tidak ditemukan' })
  const status = String(req.body?.status || '')
  if (status === 'human') handoverContact(id, { reason: 'Diambil alih admin', by: 'admin', notify: false })
  else if (status === 'agent') returnToAgent(id, { by: 'admin' })
  else return res.status(400).json({ error: 'Status tidak valid' })
  res.json({ contact: getContact(id) })
}))

// Tandai / hapus tanda hot lead (admin).
apiRouter.post('/chats/:id/lead', asyncRoute(async (req, res) => {
  const id = Number(req.params.id)
  if (!getContact(id)) return res.status(404).json({ error: 'Kontak tidak ditemukan' })
  if (typeof req.body?.hot !== 'boolean') return res.status(400).json({ error: 'hot wajib boolean' })
  if (req.body.hot) markHotLead(id, { reason: 'Ditandai admin', by: 'admin', notifyAdmin: false })
  else clearHotLead(id)
  res.json({ contact: getContact(id) })
}))

// Kecualikan / ikutkan kontak sebagai bahan belajar.
apiRouter.post('/chats/:id/learning', asyncRoute(async (req, res) => {
  if (typeof req.body?.exclude !== 'boolean') return res.status(400).json({ error: 'exclude wajib boolean' })
  const contact = setContactExcluded(Number(req.params.id), req.body.exclude)
  bus.emit('contact:update', { contact })
  res.json({ contact })
}))

// ---------- ringkasan status (header dashboard) ----------
apiRouter.get('/overview', asyncRoute(async (req, res) => {
  res.json({
    wa: wa.getStatus().status,
    agentMode: getAgentMode(),
    ai: getHealth(),
    pendingDrafts: pendingApprovalCount()
  })
}))

// ---------- statistik ----------
apiRouter.get('/stats', asyncRoute(async (req, res) => res.json(getStats())))
