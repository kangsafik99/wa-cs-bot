// Pengaturan notifikasi Telegram: simpan, kirim tes, deteksi chat ID.
import { Router } from 'express'
import { asyncRoute } from './util.js'
import { telegramSettingsForClient, saveTelegramSettings, sendTest, detectChatIds, TELEGRAM_TYPES } from '../notify/telegram.js'

export const telegramRouter = Router()

telegramRouter.get('/settings', asyncRoute(async (req, res) => {
  res.json({ settings: telegramSettingsForClient(), types: TELEGRAM_TYPES })
}))

telegramRouter.put('/settings', asyncRoute(async (req, res) => {
  res.json({ settings: saveTelegramSettings(req.body || {}) })
}))

// Token/chat ID di body opsional: bisa dites sebelum disimpan.
telegramRouter.post('/test', asyncRoute(async (req, res) => {
  const results = await sendTest({ token: req.body?.token, chatIds: req.body?.chatIds })
  const ok = results.filter((r) => r.ok).length
  res.json({ ok: ok > 0, sent: ok, total: results.length, results })
}))

telegramRouter.post('/detect', asyncRoute(async (req, res) => {
  try {
    res.json(await detectChatIds({ token: req.body?.token }))
  } catch (err) {
    // Error Telegram (token salah, webhook aktif) ditampilkan apa adanya, bukan 5xx server kita.
    res.status(err.status && err.status < 500 && err.status !== 401 ? err.status : 400).json({ error: err.message })
  }
}))
