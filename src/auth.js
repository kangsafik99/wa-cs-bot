// Autentikasi dashboard: password admin (bcrypt), session store SQLite,
// pembatas percobaan login, dan middleware untuk route & socket.
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import session from 'express-session'
import { getDb } from './db/index.js'
import { getSetting, setSetting } from './db/repo.js'
import { logger } from './logger.js'

const log = logger.child({ mod: 'auth' })

/**
 * Siapkan hash password admin. Password awal diambil dari ADMIN_PASSWORD
 * saat pertama kali jalan. Setelah itu, yang berlaku adalah hash di DB
 * (bisa diganti dari dashboard).
 */
export function initAdminPassword() {
  if (getSetting('admin_password_hash')) return
  let pw = process.env.ADMIN_PASSWORD
  if (!pw) {
    pw = crypto.randomBytes(9).toString('base64url')
    log.warn(`ADMIN_PASSWORD belum diisi. Password sementara: ${pw}  (segera ganti dari dashboard)`)
  }
  setSetting('admin_password_hash', bcrypt.hashSync(pw, 12))
}

export async function verifyPassword(pw) {
  const hash = getSetting('admin_password_hash')
  if (!hash || typeof pw !== 'string') return false
  return bcrypt.compare(pw, hash)
}

export async function changePassword(current, next) {
  if (!(await verifyPassword(current))) throw Object.assign(new Error('Password lama salah'), { status: 400 })
  if (typeof next !== 'string' || next.length < 8) throw Object.assign(new Error('Password baru minimal 8 karakter'), { status: 400 })
  setSetting('admin_password_hash', await bcrypt.hash(next, 12))
  // Keluarkan semua sesi lain.
  getDb().prepare('DELETE FROM sessions').run()
}

/** Secret sesi: dari env, atau dibuat sekali lalu disimpan di DB. */
export function getSessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET
  let s = getSetting('session_secret')
  if (!s) {
    s = crypto.randomBytes(32).toString('hex')
    setSetting('session_secret', s)
    log.warn('SESSION_SECRET belum diisi, memakai secret acak yang disimpan di DB')
  }
  return s
}

/** Session store di tabel sessions. */
export class SqliteSessionStore extends session.Store {
  constructor() {
    super()
    this._timer = setInterval(() => {
      try {
        getDb().prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now())
      } catch {}
    }, 15 * 60 * 1000)
    this._timer.unref()
  }

  get(sid, cb) {
    try {
      const row = getDb().prepare('SELECT data, expires FROM sessions WHERE sid = ?').get(sid)
      if (!row || row.expires < Date.now()) return cb(null, null)
      cb(null, JSON.parse(row.data))
    } catch (err) {
      cb(err)
    }
  }

  set(sid, sess, cb) {
    try {
      const expires = sess.cookie?.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 86400000
      getDb()
        .prepare('INSERT INTO sessions(sid, expires, data) VALUES(?, ?, ?) ON CONFLICT(sid) DO UPDATE SET expires = excluded.expires, data = excluded.data')
        .run(sid, expires, JSON.stringify(sess))
      cb?.(null)
    } catch (err) {
      cb?.(err)
    }
  }

  destroy(sid, cb) {
    try {
      getDb().prepare('DELETE FROM sessions WHERE sid = ?').run(sid)
      cb?.(null)
    } catch (err) {
      cb?.(err)
    }
  }

  touch(sid, sess, cb) {
    this.set(sid, sess, cb)
  }
}

export function makeSessionMiddleware() {
  return session({
    name: 'wacs.sid',
    secret: getSessionSecret(),
    store: new SqliteSessionStore(),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      // 'auto': secure jika request lewat HTTPS (proxy Easypanel, trust proxy aktif).
      secure: 'auto',
      maxAge: 7 * 24 * 60 * 60 * 1000
    }
  })
}

// Pembatas percobaan login: maksimal 10 gagal per 15 menit per IP.
const attempts = new Map()
const WINDOW_MS = 15 * 60 * 1000
const MAX_FAILS = 10

export function loginBlocked(ip) {
  const a = attempts.get(ip)
  if (!a) return false
  if (Date.now() - a.first > WINDOW_MS) {
    attempts.delete(ip)
    return false
  }
  return a.count >= MAX_FAILS
}

export function recordLoginFail(ip) {
  const a = attempts.get(ip)
  if (!a || Date.now() - a.first > WINDOW_MS) attempts.set(ip, { first: Date.now(), count: 1 })
  else a.count++
}

export function clearLoginFails(ip) {
  attempts.delete(ip)
}

/** Middleware: wajib login untuk route API. */
export function requireAuth(req, res, next) {
  if (req.session?.authed) return next()
  res.status(401).json({ error: 'Belum login' })
}
