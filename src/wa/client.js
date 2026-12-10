// Klien WhatsApp (Baileys v7): socket, auth state, event, reconnect, QR & pairing code.
// Modul lain berlangganan lewat `wa.on('message' | 'status' | 'qr' | 'pairing-code', ...)`.
import { EventEmitter } from 'node:events'
import fs from 'node:fs/promises'
import makeWASocket, {
  Browsers,
  makeCacheableSignalKeyStore,
  proto,
  useMultiFileAuthState
} from 'baileys'
import qrcodeTerminal from 'qrcode-terminal'
import { config } from '../config.js'
import { logger, baileysLogger } from '../logger.js'
import { decideReconnect } from './reconnect.js'
import { classifyDirection, extractContent, identityFromKey, enrichIdentity, isIgnoredJid } from './message.js'
import { getSentKind } from './send.js'
import { bus } from '../events.js'

const log = logger.child({ mod: 'wa' })

/** Cache sederhana yang memenuhi interface CacheStore Baileys. */
function makeMemoryCache() {
  const m = new Map()
  return {
    get: (k) => m.get(k),
    set: (k, v) => {
      m.set(k, v)
      if (m.size > 2000) m.delete(m.keys().next().value)
    },
    del: (k) => m.delete(k),
    flushAll: () => m.clear()
  }
}

// Disimpan di luar socket supaya bertahan saat reconnect (anjuran docs).
const msgRetryCounterCache = makeMemoryCache()
// Penyimpanan pesan untuk getMessage (retry resend). Mulai fase 2 dari DB.
const messageStore = new Map()
const storeKey = (key) => `${key.remoteJid}:${key.id}:${key.fromMe ? 'me' : 'them'}`
function rememberMessage(msg) {
  if (!msg?.key?.id || !msg.message) return
  messageStore.set(storeKey(msg.key), msg.message)
  if (messageStore.size > 2000) messageStore.delete(messageStore.keys().next().value)
}

class WhatsAppClient extends EventEmitter {
  constructor() {
    super()
    this.sock = null
    this.status = 'closed' // connecting | qr | open | closed
    this.lastQr = null
    this.pairingCode = null
    this.lastError = null
    this.me = null
    this._attempt = 0
    this._timer = null
    this._stopped = false
    this._unsubscribe = null
    this._pairingRequested = false
  }

  getStatus() {
    return {
      status: this.status,
      qr: this.status === 'qr' ? this.lastQr : null,
      pairingCode: this.status === 'qr' ? this.pairingCode : null,
      me: this.me,
      lastError: this.lastError
    }
  }

  _setStatus(status) {
    if (this.status === status) return
    this.status = status
    this._emitStatus()
  }

  _emitStatus() {
    const s = this.getStatus()
    this.emit('status', s)
    bus.emit('wa:status', s)
  }

  async start() {
    this._stopped = false
    clearTimeout(this._timer)
    await this._connect()
  }

  async _connect() {
    this._detach()
    await fs.mkdir(config.authDir, { recursive: true })
    const { state, saveCreds } = await useMultiFileAuthState(config.authDir)

    this._setStatus('connecting')
    this._pairingRequested = false
    const sock = makeWASocket({
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, baileysLogger)
      },
      logger: baileysLogger,
      // Profil desktop agar opsi sinkronisasi riwayat penuh tersedia (fase 4).
      browser: Browsers.macOS('Desktop'),
      // false: HP tetap menerima notifikasi, karena CS juga membalas dari HP.
      markOnlineOnConnect: false,
      syncFullHistory: config.historySync,
      // JANGAN mematikan semua jenis sync: Baileys butuh sync awal untuk
      // pemetaan LID↔PN. Jika toggle mati, pakai default Baileys (lewati FULL saja).
      shouldSyncHistoryMessage: ({ syncType }) => config.historySync || syncType !== proto.HistorySync.HistorySyncType.FULL,
      shouldIgnoreJid: (jid) => isIgnoredJid(jid),
      msgRetryCounterCache,
      getMessage: async (key) => messageStore.get(storeKey(key))
    })
    this.sock = sock

    this._unsubscribe = sock.ev.process(async (events) => {
      if (events['creds.update']) await saveCreds()
      if (events['connection.update']) await this._onConnectionUpdate(sock, events['connection.update'])
      if (events['messaging-history.set']) {
        const { chats, contacts, messages, isLatest, progress } = events['messaging-history.set']
        log.info({ chats: chats.length, contacts: contacts.length, messages: messages.length, isLatest, progress }, 'history sync diterima (belum diproses di fase 1)')
      }
      if (events['messages.upsert']) await this._onMessagesUpsert(sock, events['messages.upsert'])
    })
  }

  async _onConnectionUpdate(sock, update) {
    const { connection, lastDisconnect, qr } = update
    if (sock !== this.sock) return // event dari socket lama

    if (qr) {
      this.lastQr = qr
      if (this.status === 'qr') this._emitStatus()
      else this._setStatus('qr')
      this.emit('qr', qr)
      if (config.pairingNumber && !sock.authState.creds.registered) {
        await this._requestPairingCode(sock)
      } else {
        log.info('Scan QR berikut di WhatsApp → Perangkat tertaut → Tautkan perangkat')
        qrcodeTerminal.generate(qr, { small: true })
      }
    }

    if (connection === 'connecting') this._setStatus('connecting')

    if (connection === 'open') {
      this._attempt = 0
      this.lastError = null
      this.lastQr = null
      this.pairingCode = null
      this.me = sock.user ? { id: sock.user.id, lid: sock.user.lid || null, name: sock.user.name || null } : null
      log.info({ me: this.me }, 'WhatsApp terhubung')
      this._setStatus('open')
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode
      this.lastError = { statusCode, message: lastDisconnect?.error?.message || null, at: new Date().toISOString() }
      this._setStatus('closed')
      this.emit('disconnected', this.lastError)
      if (this._stopped) return

      const decision = decideReconnect(statusCode, this._attempt)
      log.warn({ statusCode, decision }, 'koneksi WhatsApp tertutup')
      if (decision.action === 'reconnect') {
        this._attempt++
        this._schedule(decision.delayMs)
      } else if (decision.action === 'relogin') {
        // Sesi dicabut dari HP: hapus auth lama lalu mulai lagi untuk QR baru.
        this.emit('logged-out')
        log.warn('Sesi logout. Menghapus auth lama dan menyiapkan QR baru.')
        await this._wipeAuth()
        this._attempt = 0
        this._schedule(1000)
      } else {
        log.error({ reason: decision.reason }, 'Tidak reconnect otomatis. Restart sesi secara manual.')
      }
    }
  }

  /** Minta pairing code dari dashboard. Nomor: angka saja dengan kode negara. */
  async requestPairing(phone) {
    const number = String(phone || '').replace(/\D/g, '')
    if (number.length < 8) throw new Error('Nomor tidak valid')
    const sock = this.sock
    if (!sock || this.status !== 'qr') throw new Error('Socket belum siap untuk pairing (tunggu status qr)')
    if (sock.authState.creds.registered) throw new Error('Sudah terdaftar')
    const code = await sock.requestPairingCode(number)
    this.pairingCode = code
    this._emitStatus()
    return code
  }

  async _requestPairingCode(sock) {
    if (this._pairingRequested) return
    this._pairingRequested = true
    try {
      const code = await sock.requestPairingCode(config.pairingNumber)
      this.pairingCode = code
      this._emitStatus()
      this.emit('pairing-code', code)
      log.info(`Kode pairing: ${code}  (WhatsApp → Perangkat tertaut → Tautkan dengan nomor telepon)`)
    } catch (err) {
      // Misalnya rate-overlimit. Jangan sampai crash.
      this._pairingRequested = false
      log.error({ err: err?.message }, 'Gagal meminta kode pairing')
    }
  }

  async _onMessagesUpsert(sock, { messages, type }) {
    for (const msg of messages) {
      try {
        rememberMessage(msg)
        const key = msg.key
        if (!key?.remoteJid || isIgnoredJid(key.remoteJid)) continue
        const content = extractContent(msg.message)
        if (!content.isChat) continue

        const direction = classifyDirection(key, getSentKind)
        let identity = identityFromKey(key)
        identity = await enrichIdentity(identity, sock.signalRepository?.lidMapping)

        this.emit('message', { msg, type, direction, identity, content })
      } catch (err) {
        log.error({ err }, 'gagal memproses pesan')
      }
    }
  }

  _schedule(delayMs) {
    clearTimeout(this._timer)
    log.info({ delayMs }, 'reconnect dijadwalkan')
    this._timer = setTimeout(() => {
      this._connect().catch((err) => {
        log.error({ err }, 'gagal membuat socket, coba lagi')
        this._attempt++
        this._schedule(decideReconnect(undefined, this._attempt).delayMs)
      })
    }, delayMs)
  }

  _detach() {
    if (this._unsubscribe) {
      try {
        this._unsubscribe()
      } catch {}
      this._unsubscribe = null
    }
    if (this.sock) {
      const old = this.sock
      this.sock = null
      try {
        old.end(undefined)
      } catch {}
    }
  }

  async _wipeAuth() {
    this._detach()
    await fs.rm(config.authDir, { recursive: true, force: true })
  }

  /** Tutup socket TANPA logout (untuk shutdown/redeploy). */
  async stop() {
    this._stopped = true
    clearTimeout(this._timer)
    this._detach()
    this._setStatus('closed')
  }

  /** Restart sesi (tanpa logout). */
  async restart() {
    this._attempt = 0
    await this.start()
  }

  /** Logout dari WhatsApp, hapus auth, lalu siapkan QR baru. */
  async logout() {
    const sock = this.sock
    this._stopped = true
    try {
      await sock?.logout()
    } catch (err) {
      log.warn({ err: err?.message }, 'logout gagal, tetap menghapus auth')
    }
    await this._wipeAuth()
    this._setStatus('closed')
    await this.start()
  }
}

export const wa = new WhatsAppClient()
