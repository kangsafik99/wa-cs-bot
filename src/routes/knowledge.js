// API knowledge base: sumber, potongan, index, identitas bisnis, dan "Uji tanya".
import { Router } from 'express'
import multer from 'multer'
import { asyncRoute } from './util.js'
import {
  listSources, getSource, getChunks, createSource, createSourceFromFile, updateSource, deleteSource,
  refetchSource, rebuildIndex, knowledgeStats
} from '../core/knowledge/ingest.js'
import { searchKnowledge } from '../core/knowledge/search.js'
import { createDraft } from '../core/agent/draft.js'
import { getIdentity, saveIdentity } from '../core/ai/settings.js'
import { KIND_LABEL } from '../core/ai/errors.js'

export const knowledgeRouter = Router()

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } })
const idParam = (req) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id) || id <= 0) throw Object.assign(new Error('ID tidak valid'), { status: 400 })
  return id
}

knowledgeRouter.get('/', asyncRoute(async (req, res) => res.json({ sources: listSources(), stats: knowledgeStats() })))

knowledgeRouter.post('/', asyncRoute(async (req, res) => res.status(201).json(createSource(req.body || {}))))

knowledgeRouter.post('/upload', (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'File terlalu besar (maks 20 MB)' : `Upload gagal: ${err.message}`
      return res.status(400).json({ error: msg })
    }
    next()
  })
}, asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Pilih file PDF atau .docx' })
  // multer membaca nama file sebagai latin1; kembalikan ke UTF-8.
  const originalname = Buffer.from(req.file.originalname, 'latin1').toString('utf8')
  const src = await createSourceFromFile({ buffer: req.file.buffer, originalname, mimetype: req.file.mimetype, title: req.body?.title })
  res.status(201).json(src)
}))

// Identitas bisnis (selalu disertakan di prompt agen).
knowledgeRouter.get('/identity', asyncRoute(async (req, res) => res.json(getIdentity())))
knowledgeRouter.put('/identity', asyncRoute(async (req, res) => res.json(saveIdentity(req.body || {}))))

// Bangun ulang index (FTS5 + embedding untuk model saat ini).
knowledgeRouter.post('/reindex', asyncRoute(async (req, res) => res.json(rebuildIndex())))

// Cari potongan saja (tanpa AI).
knowledgeRouter.post('/search', asyncRoute(async (req, res) => {
  const q = String(req.body?.query || '').trim()
  if (!q) return res.status(400).json({ error: 'Pertanyaan kosong' })
  res.json(await searchKnowledge(q, { limit: 8 }))
}))

// "Uji tanya": potongan yang ditemukan + draf jawaban agen.
knowledgeRouter.post('/test', asyncRoute(async (req, res) => {
  const question = String(req.body?.question || '').trim().slice(0, 2000)
  if (!question) return res.status(400).json({ error: 'Pertanyaan kosong' })
  try {
    const r = await createDraft({ message: question, purpose: 'uji_tanya' })
    res.json({ ok: true, ...r })
  } catch (err) {
    // AI gagal/belum diatur: tetap tampilkan potongan yang ditemukan.
    const search = await searchKnowledge(question, { limit: 5 })
    res.json({
      ok: false,
      error: err.message,
      kind: err.kind,
      kindLabel: KIND_LABEL[err.kind],
      attempts: err.attempts || [],
      chunks: search.results,
      searchMode: search.mode,
      searchWarning: search.warning
    })
  }
}))

knowledgeRouter.get('/:id', asyncRoute(async (req, res) => {
  const src = getSource(idParam(req))
  if (!src) return res.status(404).json({ error: 'Sumber tidak ditemukan' })
  res.json({ source: src, chunks: getChunks(src.id) })
}))

knowledgeRouter.patch('/:id', asyncRoute(async (req, res) => res.json(updateSource(idParam(req), req.body || {}))))

knowledgeRouter.delete('/:id', asyncRoute(async (req, res) => {
  deleteSource(idParam(req))
  res.json({ ok: true })
}))

knowledgeRouter.post('/:id/refetch', asyncRoute(async (req, res) => res.json(refetchSource(idParam(req)))))
