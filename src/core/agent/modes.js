// Logika mode agen: belajar / persetujuan / otomatis.
// - Belajar: agen TIDAK PERNAH mengirim apa pun; ia membuat draf bayangan yang
//   dinilai terhadap balasan CS manusia.
// - Persetujuan: draf masuk antrian dan hanya terkirim jika admin mengklik Kirim
//   (approval.js). Tidak ada batas waktu dan tidak ada pengiriman otomatis.
// - Otomatis: dibangun di fase 6.
// Jika semua provider AI gagal di mode selain Belajar: tidak ada yang dikirim,
// kontak di-handover ke manusia, lalu notifikasi dashboard + Telegram.
import { getDb } from '../../db/index.js'
import { getContact, setContactStatus } from '../../db/repo.js'
import { bus } from '../../events.js'
import { logger } from '../../logger.js'
import { hasActiveProvider } from '../ai/index.js'
import { createDraft } from './draft.js'
import { searchExamples, learnFromLiveReply } from '../learning/examples.js'
import { getStyleText } from '../learning/style.js'
import { getAgentMode, getLearningSettings, ensureModeLogStarted } from '../learning/settings.js'
import { sweepShadowDrafts } from './scoring.js'
import { notifyDraftPending, notifyHandover } from '../../notify/index.js'

const log = logger.child({ mod: 'agent' })
const now = () => Math.floor(Date.now() / 1000)

const HISTORY_LIMIT = 15
const EXAMPLE_LIMIT = 5

/**
 * Keputusan murni: apa yang dilakukan agen untuk pesan pelanggan ini.
 * @returns {{action: 'none'|'shadow'|'queue'|'send', reason: string}}
 *   'send' tidak pernah dikembalikan untuk mode belajar.
 */
export function decideAction({ mode, contactStatus, shadowEnabled = true, sampleRate = 1, random = Math.random }) {
  if (contactStatus === 'human') return { action: 'none', reason: 'kontak ditangani manusia' }
  if (mode === 'belajar') {
    if (!shadowEnabled) return { action: 'none', reason: 'draf bayangan dimatikan' }
    if (!(random() < sampleRate)) return { action: 'none', reason: 'tidak masuk sampel' }
    return { action: 'shadow', reason: 'mode belajar' }
  }
  if (mode === 'persetujuan') return { action: 'queue', reason: 'mode persetujuan' }
  // Mode lain belum dibangun: jangan lakukan apa pun (aman, tidak mengirim).
  return { action: 'none', reason: `mode ${mode} belum tersedia` }
}

/**
 * Apakah agen boleh mengirim sendiri tanpa klik admin? Hanya mode otomatis
 * (fase 6). Belajar dan Persetujuan tidak pernah.
 */
export const mayAutoSend = (mode, action) => mode === 'otomatis' && action === 'send'

// ---------- draf bayangan ----------
let debounceMs = 5000
const timers = new Map() // contactId → timeout
const running = new Map() // contactId → promise

/** Untuk tes: atur jeda pengumpulan bubble pelanggan. */
export function setDebounce(ms) {
  debounceMs = ms
}

/**
 * Pesan pelanggan masuk (realtime). Draf lama yang belum dibalas manusia
 * ditandai kedaluwarsa, lalu draf baru dibuat setelah jeda singkat (pelanggan
 * sering mengirim beberapa bubble berturut-turut).
 */
export function onCustomerMessage(contactId) {
  expireUnanswered(contactId)
  clearTimeout(timers.get(contactId))
  const t = setTimeout(() => {
    timers.delete(contactId)
    runForContact(contactId).catch((err) => log.error({ err, contactId }, 'gagal memproses agen'))
  }, debounceMs)
  t.unref?.()
  timers.set(contactId, t)
}

/**
 * Pelanggan menulis lagi sebelum draf diproses: draf lama (bayangan maupun
 * persetujuan) ditandai kedaluwarsa, lalu draf baru dibuat untuk seluruh blok.
 * Draf yang sedang dikirim admin (status `mengirim`) tidak disentuh.
 */
function expireUnanswered(contactId) {
  const db = getDb()
  const open = db.prepare(`SELECT id, kind, trigger_msg_id FROM drafts WHERE contact_id = ? AND status IN ('membuat','menunggu')`).all(contactId)
  let approval = false
  for (const d of open) {
    const human = db
      .prepare(`SELECT 1 FROM messages WHERE contact_id = ? AND id > ? AND direction = 'out' AND sender IN ('human_phone','human_dashboard') LIMIT 1`)
      .get(contactId, d.trigger_msg_id)
    if (!human) {
      db.prepare(`UPDATE drafts SET status = 'kedaluwarsa', updated_at = ? WHERE id = ?`).run(now(), d.id)
      if (d.kind === 'approval') approval = true
    }
  }
  if (open.length) bus.emit('learning:update', { drafts: true })
  if (approval) bus.emit('draft:update', { contactId })
}

/** Pesan pelanggan yang belum dibalas (setelah pesan keluar terakhir) + riwayat sebelumnya. */
export function pendingConversation(contactId) {
  const rows = getDb()
    .prepare('SELECT * FROM (SELECT * FROM messages WHERE contact_id = ? ORDER BY ts DESC, id DESC LIMIT 60) ORDER BY ts ASC, id ASC')
    .all(contactId)
  let i = rows.length
  while (i > 0 && rows[i - 1].direction === 'in') i--
  const block = rows.slice(i)
  const history = rows.slice(Math.max(0, i - HISTORY_LIMIT), i)
  const question = block.map((m) => m.text.trim()).filter(Boolean).join('\n')
  return { block, history, question }
}

export async function runForContact(contactId) {
  // Satu proses per kontak; pesan yang datang saat proses berjalan memicu proses berikutnya.
  if (running.has(contactId)) await running.get(contactId).catch(() => {})
  const p = processContact(contactId)
  running.set(contactId, p)
  try {
    return await p
  } finally {
    if (running.get(contactId) === p) running.delete(contactId)
  }
}

async function processContact(contactId) {
  const contact = getContact(contactId)
  if (!contact) return null
  const mode = getAgentMode()
  const s = getLearningSettings()
  const decision = decideAction({ mode, contactStatus: contact.status, shadowEnabled: s.shadowEnabled, sampleRate: s.sampleRate })
  if (decision.action !== 'shadow' && decision.action !== 'queue') {
    log.debug({ contactId, ...decision }, 'agen tidak membuat draf')
    return null
  }
  const kind = decision.action === 'queue' ? 'approval' : 'shadow'
  if (!hasActiveProvider()) {
    log.debug({ contactId, kind }, 'provider AI belum diatur, draf dilewati')
    return null
  }
  const { block, history, question } = pendingConversation(contactId)
  if (!block.length || !question) return null // sudah dibalas, atau hanya media
  const trigger = block[block.length - 1]
  // Sudah ada draf untuk pesan yang sama (mis. dipicu dua kali).
  if (getDb().prepare(`SELECT 1 FROM drafts WHERE contact_id = ? AND trigger_msg_id = ? AND status != 'kedaluwarsa'`).get(contactId, trigger.id)) return null

  const db = getDb()
  const info = db
    .prepare(
      `INSERT INTO drafts(contact_id, kind, mode, status, trigger_msg_id, question, created_at, updated_at)
       VALUES(?, ?, ?, 'membuat', ?, ?, ?, ?)`
    )
    .run(contactId, kind, mode, trigger.id, question.slice(0, 4000), now(), now())
  const draftId = Number(info.lastInsertRowid)
  bus.emit('learning:update', { drafts: true })
  if (kind === 'approval') bus.emit('draft:update', { contactId, draftId })

  let ok = false
  try {
    const examples = await searchExamples(question, { limit: EXAMPLE_LIMIT })
    const res = await createDraft({
      message: question,
      history,
      style: getStyleText(),
      examples,
      purpose: kind === 'approval' ? 'draf persetujuan' : 'draf bayangan'
    })
    // Jika sementara itu pelanggan mengirim pesan baru (kedaluwarsa) atau manusia
    // sudah membalas (didahului), status itu dipertahankan.
    const cur = db.prepare('SELECT status FROM drafts WHERE id = ?').get(draftId)
    db.prepare(
      `UPDATE drafts SET status = ?, reply = ?, data = ?, chunks = ?, example_ids = ?, provider = ?, model = ?, updated_at = ? WHERE id = ?`
    ).run(
      cur?.status === 'membuat' ? 'menunggu' : cur?.status || 'kedaluwarsa',
      res.draft.reply,
      JSON.stringify(res.draft),
      JSON.stringify(res.chunks.map((c) => ({ chunkId: c.chunkId, sourceTitle: c.sourceTitle, score: c.score }))),
      JSON.stringify(examples.map((e) => e.id)),
      res.provider.label,
      res.model,
      now(),
      draftId
    )
    ok = cur?.status === 'membuat'
    log.info(
      { contactId, draftId, kind, provider: res.provider.label, model: res.model, confidence: res.draft.confidence },
      kind === 'approval' ? 'draf persetujuan dibuat (menunggu admin)' : 'draf bayangan dibuat (tidak dikirim)'
    )
  } catch (err) {
    db.prepare(`UPDATE drafts SET status = 'gagal', error = ?, updated_at = ? WHERE id = ?`).run(String(err.message).slice(0, 500), now(), draftId)
    log.warn({ contactId, draftId, kind, aiKind: err.kind, err: err.message }, kind === 'approval' ? 'draf persetujuan gagal' : 'draf bayangan gagal')
    // Mode belajar: pelanggan tetap dilayani manusia, jadi cukup dicatat (tanpa handover).
    if (kind === 'approval') handoverAiFailed(contactId, question, err)
  }
  bus.emit('learning:update', { drafts: true })
  if (kind === 'approval') {
    bus.emit('draft:update', { contactId, draftId })
    if (ok) {
      const d = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draftId)
      notifyDraftPending(d).catch((err) => log.error({ err }, 'notifikasi draf gagal'))
    }
  } else {
    // Manusia mungkin sudah membalas selama draf dibuat.
    sweepSoon()
  }
  return draftId
}

/**
 * Semua provider AI gagal (mode selain Belajar): jangan kirim apa pun ke
 * pelanggan, alihkan kontak ke manusia, beri tahu dashboard + Telegram.
 */
function handoverAiFailed(contactId, question, err) {
  try {
    const contact = setContactStatus(contactId, 'human')
    bus.emit('contact:update', { contact })
    log.error({ contactId, aiKind: err.kind, err: err.message }, 'semua provider AI gagal: kontak di-handover ke manusia')
    const reason = err.kind === 'none_configured' ? 'Provider AI belum diatur atau semuanya nonaktif' : `Semua provider AI gagal (${String(err.message).slice(0, 200)})`
    notifyHandover(contactId, { type: 'ai_all_failed', reason, message: question }).catch(() => {})
  } catch (e) {
    log.error({ err: e, contactId }, 'handover setelah AI gagal juga gagal')
  }
}

// ---------- balasan manusia → contoh + penilaian ----------
let sweepTimer = null
function sweepSoon(ms = 1000) {
  if (sweepTimer) return
  sweepTimer = setTimeout(() => {
    sweepTimer = null
    sweepShadowDrafts().catch((err) => log.error({ err }, 'sweep draf gagal'))
  }, ms)
  sweepTimer.unref?.()
}

/** Manusia membalas sendiri saat draf persetujuan masih menunggu → draf "didahului". */
function markPreempted(contactId, messageId) {
  const db = getDb()
  const msg = db.prepare('SELECT text FROM messages WHERE id = ?').get(messageId)
  const r = db
    .prepare(
      `UPDATE drafts SET status = 'didahului', human_reply = ?, updated_at = ?
       WHERE contact_id = ? AND kind = 'approval' AND status IN ('membuat','menunggu') AND trigger_msg_id < ?`
    )
    .run(msg?.text || null, now(), contactId, messageId)
  if (r.changes) {
    log.info({ contactId, drafts: r.changes }, 'draf persetujuan didahului balasan manusia')
    bus.emit('draft:update', { contactId })
    bus.emit('learning:update', { drafts: true })
  }
}

function onHumanReply(contactId, messageId) {
  try {
    markPreempted(contactId, messageId)
  } catch (err) {
    log.error({ err, contactId }, 'gagal menandai draf didahului')
  }
  try {
    const ex = learnFromLiveReply(contactId, messageId)
    if (ex) log.info({ contactId, exampleId: ex.id }, 'contoh dari balasan manusia disimpan')
  } catch (err) {
    log.error({ err, contactId }, 'gagal membentuk contoh')
  }
}

let started = false
let interval = null

/** Pasang pendengar event + penilai berkala. Dipanggil sekali dari index.js. */
export function startAgent() {
  if (started) return
  started = true
  ensureModeLogStarted()
  bus.on('message:new', ({ message }) => {
    // Balasan diketik di HP langsung jadi bahan belajar.
    if (message.direction === 'out' && message.sender === 'human_phone') onHumanReply(message.contact_id, message.id)
  })
  bus.on('message:update', ({ contactId, message }) => {
    // Balasan dari dashboard dipakai setelah benar-benar terkirim.
    if (message.direction === 'out' && message.sender === 'human_dashboard' && message.status === 'sent') onHumanReply(contactId, message.id)
  })
  interval = setInterval(() => sweepShadowDrafts().catch((err) => log.error({ err }, 'sweep draf gagal')), 15_000)
  interval.unref?.()
  sweepSoon(3000)
}

export function stopAgent() {
  clearInterval(interval)
  for (const t of timers.values()) clearTimeout(t)
  timers.clear()
  started = false
}
