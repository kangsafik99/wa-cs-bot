// API pengaturan AI: rantai provider chat, opsi umum, embedding, dan tes koneksi.
// Secret (API key) tidak pernah dikirim balik ke dashboard, hanya versi tersamar.
import { Router } from 'express'
import { asyncRoute } from './util.js'
import {
  getProviders, saveProviders, publicProvider, getAiOptions, saveAiOptions,
  getEmbeddingConfig, saveEmbeddingConfig, publicEmbedding, PROVIDER_TYPES, DEFAULT_MODELS
} from '../core/ai/settings.js'
import { getHealth, testProvider } from '../core/ai/index.js'
import { testEmbedding, embeddingInfo } from '../core/ai/embeddings.js'
import { bus } from '../events.js'

export const aiRouter = Router()

function snapshot() {
  return {
    providers: getProviders().map(publicProvider),
    options: getAiOptions(),
    embedding: { ...publicEmbedding(), active: embeddingInfo().enabled },
    health: getHealth(),
    types: PROVIDER_TYPES,
    defaultModels: DEFAULT_MODELS
  }
}

aiRouter.get('/settings', asyncRoute(async (req, res) => res.json(snapshot())))

// Simpan seluruh rantai (urutan = prioritas). apiKey tidak dikirim = pakai yang lama.
aiRouter.put('/providers', asyncRoute(async (req, res) => {
  saveProviders(req.body?.providers)
  bus.emit('ai:health', getHealth())
  res.json(snapshot())
}))

aiRouter.put('/options', asyncRoute(async (req, res) => {
  saveAiOptions(req.body || {})
  res.json(snapshot())
}))

aiRouter.put('/embedding', asyncRoute(async (req, res) => {
  const before = getEmbeddingConfig()
  const after = saveEmbeddingConfig(req.body || {})
  res.json({ ...snapshot(), modelChanged: before.model !== after.model || before.type !== after.type })
}))

// Tes provider: pakai id yang tersimpan, atau konfigurasi yang sedang diedit (apiKey kosong = pakai yang tersimpan).
aiRouter.post('/providers/test', asyncRoute(async (req, res) => {
  const b = req.body || {}
  const saved = b.id ? getProviders().find((p) => p.id === b.id) : null
  const cfg = { ...(saved || {}), ...b, apiKey: b.apiKey === undefined || b.apiKey === '' ? saved?.apiKey || '' : b.apiKey }
  if (!PROVIDER_TYPES.includes(cfg.type)) return res.status(400).json({ error: 'Jenis provider tidak dikenal' })
  cfg.timeoutSec = Number(cfg.timeoutSec) || 30
  cfg.model = cfg.model || DEFAULT_MODELS[cfg.type]
  res.json(await testProvider(cfg))
}))

aiRouter.post('/embedding/test', asyncRoute(async (req, res) => {
  const b = req.body || {}
  const saved = getEmbeddingConfig()
  const cfg = { ...saved, ...b, apiKey: b.apiKey === undefined || b.apiKey === '' ? saved.apiKey : b.apiKey }
  if (cfg.type === 'none') return res.status(400).json({ error: 'Embedding tidak aktif' })
  res.json(await testEmbedding(cfg))
}))
