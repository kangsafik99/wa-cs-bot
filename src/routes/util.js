// Pembungkus route async: error dikirim sebagai JSON { error } dengan status yang sesuai.
import { logger } from '../logger.js'

const log = logger.child({ mod: 'api' })

export const asyncRoute = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    const status = err.status || 500
    if (status >= 500) log.error({ err: err?.message, path: req.path }, 'api error')
    res.status(status).json({ error: status >= 500 && !err.status ? 'Terjadi kesalahan' : err.message || 'Terjadi kesalahan' })
  })
