// Pengaturan agen: aturan pengecualian (mode Otomatis), handover, menu CS angka (fase 6);
// limit & anti-spam, hot lead, jam operasional (fase 7).
import { Router } from 'express'
import { asyncRoute } from './util.js'
import { getGuardrails, saveGuardrails, DEFAULT_GUARDRAILS } from '../core/agent/guardrails.js'
import { getHandoverSettings, saveHandoverSettings, DEFAULT_HANDOVER } from '../core/handover.js'
import { getMenuSettings, saveMenuSettings, renderMenu } from '../core/menu.js'
import { getLimits, saveLimits, DEFAULT_LIMITS } from '../core/ratelimit.js'
import { getLeadSettings, saveLeadSettings, DEFAULT_LEADS } from '../core/leads.js'
import { getHours, saveHours, isOpen, DEFAULT_HOURS } from '../core/hours.js'

export const agentRouter = Router()

agentRouter.get('/guardrails', asyncRoute(async (req, res) => res.json({ settings: getGuardrails(), defaults: DEFAULT_GUARDRAILS })))
agentRouter.put('/guardrails', asyncRoute(async (req, res) => res.json({ settings: saveGuardrails(req.body || {}) })))

agentRouter.get('/handover', asyncRoute(async (req, res) => res.json({ settings: getHandoverSettings(), defaults: DEFAULT_HANDOVER })))
agentRouter.put('/handover', asyncRoute(async (req, res) => res.json({ settings: saveHandoverSettings(req.body || {}) })))

agentRouter.get('/menu', asyncRoute(async (req, res) => {
  const settings = getMenuSettings()
  res.json({ settings, preview: renderMenu(settings) })
}))
agentRouter.put('/menu', asyncRoute(async (req, res) => {
  const settings = saveMenuSettings(req.body || {})
  res.json({ settings, preview: renderMenu(settings) })
}))

// ---------- fase 7: limit & anti-spam, hot lead, jam operasional ----------
agentRouter.get('/limits', asyncRoute(async (req, res) => res.json({ settings: getLimits(), defaults: DEFAULT_LIMITS })))
agentRouter.put('/limits', asyncRoute(async (req, res) => res.json({ settings: saveLimits(req.body || {}) })))

agentRouter.get('/leads', asyncRoute(async (req, res) => res.json({ settings: getLeadSettings(), defaults: DEFAULT_LEADS })))
agentRouter.put('/leads', asyncRoute(async (req, res) => res.json({ settings: saveLeadSettings(req.body || {}) })))

const hoursPayload = (settings) => ({ settings, openNow: !settings.enabled || isOpen(new Date(), settings) })
agentRouter.get('/hours', asyncRoute(async (req, res) => res.json({ ...hoursPayload(getHours()), defaults: DEFAULT_HOURS })))
agentRouter.put('/hours', asyncRoute(async (req, res) => res.json(hoursPayload(saveHours(req.body || {})))))
