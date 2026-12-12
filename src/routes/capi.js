// Meta Conversions API (fase 8): pengaturan, log event, kirim ulang, test event, ringkasan atribusi.
import { Router } from 'express'
import { asyncRoute } from './util.js'
import { wa } from '../wa/client.js'
import {
  capiSettingsForClient, saveCapiSettings, listEvents, resendEvent, sendTestEvent, attributionStats, DEFAULT_CAPI
} from '../core/capi.js'

export const capiRouter = Router()

capiRouter.get('/settings', asyncRoute(async (req, res) => res.json({ settings: capiSettingsForClient(), defaults: { ...DEFAULT_CAPI, accessToken: undefined } })))
capiRouter.put('/settings', asyncRoute(async (req, res) => res.json({ settings: saveCapiSettings(req.body || {}) })))

capiRouter.get('/events', asyncRoute(async (req, res) => {
  const status = ['pending', 'sent', 'failed'].includes(req.query.status) ? req.query.status : null
  res.json(listEvents({ status, limit: Number(req.query.limit) || 100, before: req.query.before ? Number(req.query.before) : null }))
}))

capiRouter.post('/events/:id/resend', asyncRoute(async (req, res) => res.json({ event: await resendEvent(Number(req.params.id)) })))

// Test event: kontak tertentu (opsional) atau nomor WA bisnis sendiri.
capiRouter.post('/test', asyncRoute(async (req, res) => {
  const contactId = req.body?.contactId ? Number(req.body.contactId) : null
  const ownPhone = wa.me?.id ? String(wa.me.id).split(/[:@]/)[0] : null
  res.json({ event: await sendTestEvent({ contactId, ownPhone }) })
}))

capiRouter.get('/stats', asyncRoute(async (req, res) => res.json(attributionStats())))
