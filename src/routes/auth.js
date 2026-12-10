import { Router } from 'express'
import { verifyPassword, changePassword, loginBlocked, recordLoginFail, clearLoginFails, requireAuth } from '../auth.js'

export const authRouter = Router()

authRouter.post('/login', async (req, res) => {
  const ip = req.ip
  if (loginBlocked(ip)) return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi nanti.' })
  const ok = await verifyPassword(req.body?.password)
  if (!ok) {
    recordLoginFail(ip)
    return res.status(401).json({ error: 'Password salah' })
  }
  clearLoginFails(ip)
  req.session.regenerate((err) => {
    if (err) return res.status(500).json({ error: 'Gagal membuat sesi' })
    req.session.authed = true
    req.session.save(() => res.json({ ok: true }))
  })
})

authRouter.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('wacs.sid')
    res.json({ ok: true })
  })
})

authRouter.get('/me', (req, res) => {
  res.json({ authed: Boolean(req.session?.authed) })
})

authRouter.post('/password', requireAuth, async (req, res) => {
  try {
    await changePassword(req.body?.current, req.body?.next)
    req.session.destroy(() => res.json({ ok: true }))
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message })
  }
})
