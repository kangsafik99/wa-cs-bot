// API belajar: contoh chat, import ekspor chat, panduan gaya, draf bayangan,
// statistik kesiapan, pengaturan belajar, dan mode agen.
import { Router } from 'express'
import multer from 'multer'
import { asyncRoute } from './util.js'
import { listExamples, exampleStats, setStarred, deleteExample } from '../core/learning/examples.js'
import { previewImport, commitImport, listImports } from '../core/learning/import.js'
import {
  getCurrentStyle, listStyleVersions, getStyleVersion, saveManualStyle, restoreStyleVersion, generateStyleGuide,
  isGeneratingStyle, MIN_EXAMPLES_FOR_STYLE
} from '../core/learning/style.js'
import {
  getLearningSettings, saveLearningSettings, getReadinessThresholds, saveReadinessThresholds, setAgentMode, MODES, AVAILABLE_MODES
} from '../core/learning/settings.js'
import { readinessStats, listDrafts } from '../core/agent/scoring.js'
import { AiError, KIND_LABEL } from '../core/ai/errors.js'

export const learningRouter = Router()

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 1 } })
const idParam = (req) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id) || id <= 0) throw Object.assign(new Error('ID tidak valid'), { status: 400 })
  return id
}

// ---------- contoh ----------
learningRouter.get('/examples', asyncRoute(async (req, res) => {
  const r = listExamples({
    search: String(req.query.search || '').slice(0, 200),
    filter: String(req.query.filter || 'semua'),
    limit: Number(req.query.limit) || 50,
    offset: Number(req.query.offset) || 0
  })
  res.json({ ...r, stats: exampleStats() })
}))

learningRouter.patch('/examples/:id', asyncRoute(async (req, res) => {
  if (typeof req.body?.starred !== 'boolean') return res.status(400).json({ error: 'starred wajib boolean' })
  res.json(setStarred(idParam(req), req.body.starred))
}))

learningRouter.delete('/examples/:id', asyncRoute(async (req, res) => {
  deleteExample(idParam(req))
  res.json({ ok: true })
}))

// ---------- import ekspor chat ----------
learningRouter.post('/import/preview', (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'File terlalu besar (maks 50 MB)' : `Upload gagal: ${err.message}`
      return res.status(400).json({ error: msg })
    }
    next()
  })
}, asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Pilih file .txt atau .zip hasil "Ekspor chat" WhatsApp' })
  const originalname = Buffer.from(req.file.originalname, 'latin1').toString('utf8')
  res.json(previewImport({ buffer: req.file.buffer, originalname }))
}))

learningRouter.post('/import/commit', asyncRoute(async (req, res) => {
  const { token, businessNames, dryRun } = req.body || {}
  if (typeof token !== 'string') return res.status(400).json({ error: 'Token import tidak valid' })
  res.json(commitImport(token, businessNames, { dryRun: Boolean(dryRun) }))
}))

learningRouter.get('/imports', asyncRoute(async (req, res) => res.json(listImports())))

// ---------- panduan gaya ----------
learningRouter.get('/style', asyncRoute(async (req, res) => {
  res.json({
    current: getCurrentStyle(),
    versions: listStyleVersions(),
    generating: isGeneratingStyle(),
    exampleCount: exampleStats().total,
    minExamples: MIN_EXAMPLES_FOR_STYLE
  })
}))

learningRouter.get('/style/:id', asyncRoute(async (req, res) => {
  const v = getStyleVersion(idParam(req))
  if (!v) return res.status(404).json({ error: 'Versi tidak ditemukan' })
  res.json(v)
}))

learningRouter.put('/style', asyncRoute(async (req, res) => {
  res.json(saveManualStyle(String(req.body?.content || '')))
}))

learningRouter.post('/style/generate', asyncRoute(async (req, res) => {
  try {
    res.json(await generateStyleGuide())
  } catch (err) {
    if (err instanceof AiError) {
      return res.status(502).json({ error: err.message, kind: err.kind, kindLabel: KIND_LABEL[err.kind] || err.kind, attempts: err.attempts })
    }
    throw err
  }
}))

learningRouter.post('/style/:id/restore', asyncRoute(async (req, res) => res.json(restoreStyleVersion(idParam(req)))))

// ---------- draf & kesiapan ----------
learningRouter.get('/readiness', asyncRoute(async (req, res) => res.json(readinessStats())))

learningRouter.get('/drafts', asyncRoute(async (req, res) => {
  const contactId = req.query.contactId ? Number(req.query.contactId) : null
  const kind = req.query.kind === 'approval' ? 'approval' : 'shadow'
  res.json(listDrafts({ kind, limit: Number(req.query.limit) || 20, contactId }))
}))

// ---------- pengaturan & mode ----------
learningRouter.get('/settings', asyncRoute(async (req, res) => {
  res.json({ learning: getLearningSettings(), readiness: getReadinessThresholds(), modes: MODES, availableModes: AVAILABLE_MODES })
}))

learningRouter.put('/settings', asyncRoute(async (req, res) => {
  const b = req.body || {}
  const learning = b.learning ? saveLearningSettings(b.learning) : getLearningSettings()
  const readiness = b.readiness ? saveReadinessThresholds(b.readiness) : getReadinessThresholds()
  res.json({ learning, readiness, modes: MODES, availableModes: AVAILABLE_MODES })
}))

learningRouter.put('/mode', asyncRoute(async (req, res) => {
  res.json(setAgentMode(String(req.body?.mode || ''), 'admin'))
}))
