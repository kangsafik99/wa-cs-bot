// Pengaturan agen fase 6: aturan pengecualian (mode Otomatis), handover, menu CS angka.
import { Router } from 'express'
import { asyncRoute } from './util.js'
import { getGuardrails, saveGuardrails, DEFAULT_GUARDRAILS } from '../core/agent/guardrails.js'
import { getHandoverSettings, saveHandoverSettings, DEFAULT_HANDOVER } from '../core/handover.js'
import { getMenuSettings, saveMenuSettings, renderMenu } from '../core/menu.js'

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
