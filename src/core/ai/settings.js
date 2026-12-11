// Pengaturan AI yang disimpan di DB (tabel settings), berlaku tanpa restart.
//   ai_providers      : rantai provider chat, urutan = prioritas (indeks 0 = utama)
//   ai_options        : { temperature, breakerMinutes }
//   embedding         : { type: none|openai|custom, model, apiKey, baseUrl }
//   business_identity : { name, hours, address, tone, extra }
import crypto from 'node:crypto'
import { getSetting, setSetting } from '../../db/repo.js'
import { bus } from '../../events.js'

export const PROVIDER_TYPES = ['claude', 'openai', 'custom']

export const DEFAULT_MODELS = {
  claude: 'claude-opus-5-5',
  openai: 'gpt-5-mini',
  custom: ''
}

const DEFAULT_OPTIONS = { temperature: 0.4, breakerMinutes: 5 }
const DEFAULT_EMBEDDING = { type: 'none', model: '', apiKey: '', baseUrl: '' }
const DEFAULT_IDENTITY = { name: '', hours: '', address: '', tone: '', extra: '' }

const clamp = (n, min, max, def) => {
  const v = Number(n)
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def
}
const str = (v, max = 2000) => String(v ?? '').trim().slice(0, max)

/** Samarkan secret untuk ditampilkan: "sk-…abcd". */
export function maskSecret(s) {
  if (!s) return ''
  const t = String(s)
  if (t.length <= 8) return '••••'
  return `${t.slice(0, 3)}••••${t.slice(-4)}`
}

// ---------- provider chat ----------
export function getProviders() {
  const list = getSetting('ai_providers', [])
  return Array.isArray(list) ? list : []
}

function normalizeProvider(p, existing) {
  const type = PROVIDER_TYPES.includes(p.type) ? p.type : null
  if (!type) throw Object.assign(new Error('Jenis provider tidak dikenal'), { status: 400 })
  const model = str(p.model, 200) || DEFAULT_MODELS[type]
  if (!model) throw Object.assign(new Error('Nama model wajib diisi'), { status: 400 })
  const baseUrl = str(p.baseUrl, 500)
  if (type === 'custom' && !/^https?:\/\//i.test(baseUrl)) {
    throw Object.assign(new Error('Base URL wajib diisi (http/https) untuk provider custom'), { status: 400 })
  }
  // apiKey: undefined = pakai yang lama; string = ganti (string kosong = hapus).
  const apiKey = p.apiKey === undefined ? existing?.apiKey || '' : str(p.apiKey, 500)
  return {
    id: existing?.id || p.id || crypto.randomUUID(),
    type,
    label: str(p.label, 80) || (type === 'claude' ? 'Claude' : type === 'openai' ? 'OpenAI' : 'Custom'),
    model,
    apiKey,
    baseUrl: type === 'openai' ? baseUrl : type === 'custom' ? baseUrl : '',
    timeoutSec: clamp(p.timeoutSec, 5, 300, 30),
    enabled: p.enabled !== false
  }
}

/**
 * Simpan seluruh rantai provider (urutan baru). Entri yang punya id lama
 * mempertahankan API key jika apiKey tidak dikirim.
 */
export function saveProviders(list) {
  if (!Array.isArray(list)) throw Object.assign(new Error('Format rantai provider tidak valid'), { status: 400 })
  if (list.length > 10) throw Object.assign(new Error('Maksimal 10 provider'), { status: 400 })
  const old = new Map(getProviders().map((p) => [p.id, p]))
  const next = list.map((p) => normalizeProvider(p, p.id ? old.get(p.id) : null))
  setSetting('ai_providers', next)
  bus.emit('ai:config')
  return next
}

export function publicProvider(p) {
  return { ...p, apiKey: undefined, hasKey: Boolean(p.apiKey), apiKeyMasked: maskSecret(p.apiKey) }
}

// ---------- opsi umum ----------
export function getAiOptions() {
  return { ...DEFAULT_OPTIONS, ...(getSetting('ai_options', {}) || {}) }
}

export function saveAiOptions(o = {}) {
  const cur = getAiOptions()
  const next = {
    temperature: o.temperature === undefined ? cur.temperature : clamp(o.temperature, 0, 2, DEFAULT_OPTIONS.temperature),
    breakerMinutes: o.breakerMinutes === undefined ? cur.breakerMinutes : clamp(o.breakerMinutes, 1, 120, DEFAULT_OPTIONS.breakerMinutes)
  }
  setSetting('ai_options', next)
  bus.emit('ai:config')
  return next
}

// ---------- embedding ----------
export function getEmbeddingConfig() {
  return { ...DEFAULT_EMBEDDING, ...(getSetting('embedding', {}) || {}) }
}

export function saveEmbeddingConfig(e = {}) {
  const cur = getEmbeddingConfig()
  const type = ['none', 'openai', 'custom'].includes(e.type) ? e.type : cur.type
  const next = {
    type,
    model: type === 'none' ? '' : str(e.model ?? cur.model, 200) || (type === 'openai' ? 'text-embedding-3-small' : ''),
    apiKey: e.apiKey === undefined ? cur.apiKey : str(e.apiKey, 500),
    baseUrl: str(e.baseUrl ?? cur.baseUrl, 500)
  }
  if (type === 'custom' && !/^https?:\/\//i.test(next.baseUrl)) {
    throw Object.assign(new Error('Base URL wajib diisi (http/https) untuk embedding custom'), { status: 400 })
  }
  if (type !== 'none' && !next.model) throw Object.assign(new Error('Nama model embedding wajib diisi'), { status: 400 })
  setSetting('embedding', next)
  bus.emit('ai:config')
  return next
}

export function publicEmbedding(e = getEmbeddingConfig()) {
  return { ...e, apiKey: undefined, hasKey: Boolean(e.apiKey), apiKeyMasked: maskSecret(e.apiKey) }
}

// ---------- identitas bisnis ----------
export function getIdentity() {
  return { ...DEFAULT_IDENTITY, ...(getSetting('business_identity', {}) || {}) }
}

export function saveIdentity(i = {}) {
  const next = {
    name: str(i.name, 200),
    hours: str(i.hours, 500),
    address: str(i.address, 500),
    tone: str(i.tone, 1000),
    extra: str(i.extra, 4000)
  }
  setSetting('business_identity', next)
  return next
}
