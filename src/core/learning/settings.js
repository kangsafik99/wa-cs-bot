// Pengaturan belajar & mode agen (tabel settings), berlaku tanpa restart.
//   learning   : { shadowEnabled, sampleRate (0–1), maxGapHours }
//   readiness  : ambang naik level
//   agent_mode : belajar | persetujuan | otomatis  (+ log di tabel mode_log)
import { getDb } from '../../db/index.js'
import { getSetting, setSetting } from '../../db/repo.js'
import { bus } from '../../events.js'
import { hasActiveProvider } from '../ai/index.js'

export const MODES = ['belajar', 'persetujuan', 'otomatis']
// Mode yang logikanya sudah dibangun.
export const AVAILABLE_MODES = ['belajar', 'persetujuan', 'otomatis']

const DEFAULT_LEARNING = { shadowEnabled: true, sampleRate: 1, maxGapHours: 12 }
const DEFAULT_READINESS = {
  minExamples: 100,
  minShadowScore: 4.0,
  shadowWindow: 30,
  minApprovalRate: 90,
  approvalWindow: 50,
  thumbsWindow: 50, // tingkat 👎 dihitung dari N balasan otomatis terakhir yang dinilai
  maxDownRate: 10 // % 👎 di atas ini → dashboard menyarankan turun ke Persetujuan
}

const num = (v, min, max, def) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def
}

export function getLearningSettings() {
  return { ...DEFAULT_LEARNING, ...(getSetting('learning', {}) || {}) }
}

export function saveLearningSettings(i = {}) {
  const cur = getLearningSettings()
  const next = {
    shadowEnabled: i.shadowEnabled === undefined ? cur.shadowEnabled : Boolean(i.shadowEnabled),
    sampleRate: i.sampleRate === undefined ? cur.sampleRate : num(i.sampleRate, 0, 1, cur.sampleRate),
    maxGapHours: i.maxGapHours === undefined ? cur.maxGapHours : num(i.maxGapHours, 1, 168, cur.maxGapHours)
  }
  setSetting('learning', next)
  bus.emit('learning:update', { settings: true })
  return next
}

export function getReadinessThresholds() {
  return { ...DEFAULT_READINESS, ...(getSetting('readiness', {}) || {}) }
}

export function saveReadinessThresholds(i = {}) {
  const cur = getReadinessThresholds()
  const pick = (k, min, max, int = true) => {
    if (i[k] === undefined) return cur[k]
    const v = num(i[k], min, max, cur[k])
    return int ? Math.round(v) : Math.round(v * 10) / 10
  }
  const next = {
    minExamples: pick('minExamples', 1, 100000),
    minShadowScore: pick('minShadowScore', 1, 5, false),
    shadowWindow: pick('shadowWindow', 5, 500),
    minApprovalRate: pick('minApprovalRate', 1, 100),
    approvalWindow: pick('approvalWindow', 5, 500),
    thumbsWindow: pick('thumbsWindow', 5, 500),
    maxDownRate: pick('maxDownRate', 1, 100)
  }
  setSetting('readiness', next)
  bus.emit('learning:update', { settings: true })
  return next
}

// ---------- mode agen ----------
export function getAgentMode() {
  const m = getSetting('agent_mode', 'belajar')
  return MODES.includes(m) ? m : 'belajar'
}

/** Ganti mode global dan catat siapa/kapan. Mode yang belum dibangun ditolak. */
export function setAgentMode(mode, actor = 'admin') {
  if (!MODES.includes(mode)) throw Object.assign(new Error('Mode tidak dikenal'), { status: 400 })
  if (!AVAILABLE_MODES.includes(mode)) {
    throw Object.assign(new Error(`Mode ${mode} belum tersedia (dibangun di fase berikutnya)`), { status: 409 })
  }
  const from = getAgentMode()
  if (from === mode) return { mode, changed: false }
  // Mode yang membuat draf untuk dikirim butuh provider AI. Turun ke Belajar selalu boleh.
  if (mode !== 'belajar' && !hasActiveProvider()) {
    throw Object.assign(new Error('Atur minimal satu provider AI dulu (Pengaturan → Provider AI)'), { status: 409 })
  }
  setSetting('agent_mode', mode)
  logMode(from, mode, actor)
  bus.emit('agent:mode', { mode })
  return { mode, changed: true }
}

function logMode(from, to, actor) {
  getDb()
    .prepare('INSERT INTO mode_log(from_mode, to_mode, actor, created_at) VALUES(?, ?, ?, ?)')
    .run(from, to, String(actor).slice(0, 100), Math.floor(Date.now() / 1000))
}

/** Catat awal mode saat aplikasi pertama kali berjalan dengan log kosong. */
export function ensureModeLogStarted() {
  if (getDb().prepare('SELECT 1 FROM mode_log LIMIT 1').get()) return
  logMode(null, getAgentMode(), 'sistem')
}

export function getModeLog(limit = 20) {
  return getDb().prepare('SELECT * FROM mode_log ORDER BY id DESC LIMIT ?').all(limit)
}
