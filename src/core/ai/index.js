// Factory provider chat + rantai fallback + circuit breaker.
//
// generate({ system, messages, json, schema, validate, purpose })
//   - Mencoba provider sesuai urutan di Pengaturan (indeks 0 = utama).
//   - Pindah ke provider berikutnya jika error jaringan/5xx, timeout, rate limit,
//     kredensial/kuota bermasalah, model menolak, atau JSON tetap tidak valid
//     setelah dicoba ulang sekali.
//   - Provider yang gagal "diistirahatkan" selama N menit (circuit breaker).
//     Jika SEMUA provider sedang istirahat, semuanya tetap dicoba sebagai upaya
//     terakhir supaya chat tidak langsung di-handover hanya karena breaker.
//   - Hasil: { output, provider, model, attempts }. output = string, atau objek jika json.
//   - Jika semua gagal: lempar AiError kind 'all_failed' (pemanggil wajib TIDAK
//     mengirim apa pun ke pelanggan dan melakukan handover).
//
// Event di bus:
//   ai:primary     { state: 'down'|'up', provider, error? }  (sekali per kejadian)
//   ai:all_failed  { purpose, attempts }
//   ai:health      ringkasan kesehatan (untuk header dashboard)
import { getProviders, getAiOptions } from './settings.js'
import { createClaudeProvider } from './claude.js'
import { createOpenAiProvider } from './openai.js'
import { createCustomProvider } from './custom.js'
import { AiError, toAiError, KIND_LABEL } from './errors.js'
import { bus } from '../../events.js'
import { logger } from '../../logger.js'

const log = logger.child({ mod: 'ai' })

const FACTORIES = { claude: createClaudeProvider, openai: createOpenAiProvider, custom: createCustomProvider }
let factory = (cfg) => {
  const f = FACTORIES[cfg.type]
  if (!f) throw new AiError('config', `Jenis provider tidak dikenal: ${cfg.type}`)
  return f(cfg)
}

/** Untuk tes: ganti pembuat provider (mis. provider tiruan yang sengaja gagal). */
export function setProviderFactory(fn) {
  factory = fn
}

// Untuk tes: sumber daftar provider & opsi bisa diganti.
let providersSource = getProviders
let optionsSource = getAiOptions
export function setConfigSource({ providers, options } = {}) {
  providersSource = providers || getProviders
  optionsSource = options || getAiOptions
}

let clock = () => Date.now()
export function setClock(fn) {
  clock = fn || (() => Date.now())
}

// ---------- circuit breaker & kesehatan ----------
// id provider → { openUntil, lastError, lastErrorAt, lastOkAt, lastModel }
const state = new Map()
let primaryDown = null // null = belum diketahui, false = sehat, objek = sedang gagal

export function resetAiState() {
  state.clear()
  primaryDown = null
}

function st(id) {
  if (!state.has(id)) state.set(id, { openUntil: 0, lastError: null, lastErrorAt: null, lastOkAt: null, lastModel: null })
  return state.get(id)
}

const enabledProviders = () => providersSource().filter((p) => p.enabled !== false)

/** Ada provider chat yang aktif? (untuk melewati draf bayangan saat AI belum diatur) */
export const hasActiveProvider = () => enabledProviders().length > 0
const short = (p) => ({ id: p.id, label: p.label, type: p.type, model: p.model })

function markFail(p, err, isPrimary) {
  const s = st(p.id)
  const minutes = optionsSource().breakerMinutes || 5
  s.openUntil = clock() + minutes * 60_000
  s.lastError = { kind: err.kind, message: err.message }
  s.lastErrorAt = clock()
  if (isPrimary && !primaryDown) {
    primaryDown = { since: clock(), error: s.lastError }
    bus.emit('ai:primary', { state: 'down', provider: short(p), error: s.lastError })
  }
}

function markOk(p, model, isPrimary) {
  const s = st(p.id)
  s.openUntil = 0
  s.lastOkAt = clock()
  s.lastModel = model
  if (isPrimary) {
    if (primaryDown) bus.emit('ai:primary', { state: 'up', provider: short(p) })
    primaryDown = false
  }
}

/** Ringkasan kesehatan untuk dashboard. */
export function getHealth() {
  const list = providersSource()
  const enabled = list.filter((p) => p.enabled !== false)
  const now = clock()
  const providers = list.map((p, i) => {
    const s = st(p.id)
    const resting = s.openUntil > now
    return {
      ...short(p),
      order: i,
      enabled: p.enabled !== false,
      status: p.enabled === false ? 'disabled' : resting ? 'resting' : s.lastErrorAt && !s.lastOkAt ? 'failing' : 'ok',
      restUntil: resting ? s.openUntil : null,
      lastError: s.lastError,
      lastErrorAt: s.lastErrorAt,
      lastOkAt: s.lastOkAt,
      lastModel: s.lastModel
    }
  })
  const primary = enabled[0] || null
  const primaryHealth = primary ? providers.find((p) => p.id === primary.id) : null
  const anyUsable = providers.some((p) => p.enabled && p.status !== 'resting')
  return {
    configured: enabled.length > 0,
    provider: primary ? primary.label : null,
    // healthy: true = utama normal, 'degraded' = utama istirahat tapi cadangan siap, false = semua istirahat
    healthy: !primary ? null : primaryHealth.status === 'resting' ? (anyUsable ? 'degraded' : false) : true,
    providers
  }
}

// ---------- JSON ----------
/** Ambil objek JSON dari teks model (toleran terhadap ```json fence atau teks pembuka). */
export function extractJson(text) {
  let t = String(text || '').trim()
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) t = fence[1].trim()
  try {
    return JSON.parse(t)
  } catch {
    const a = t.indexOf('{')
    const b = t.lastIndexOf('}')
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(t.slice(a, b + 1))
      } catch {
        /* lanjut */
      }
    }
  }
  throw new AiError('invalid_json', 'Jawaban bukan JSON yang valid')
}

async function callProvider(p, req, temperature) {
  const provider = factory(p)
  const base = { system: req.system, messages: req.messages, json: Boolean(req.json), schema: req.schema, temperature }
  const first = await provider.complete(base)
  if (!req.json) return { output: first.text, model: first.model }

  const check = (text) => {
    const obj = extractJson(text)
    const problem = req.validate ? req.validate(obj) : null
    if (problem) throw new AiError('invalid_json', `JSON tidak sesuai format: ${problem}`)
    return obj
  }
  try {
    return { output: check(first.text), model: first.model }
  } catch (err) {
    if (!(err instanceof AiError) || err.kind !== 'invalid_json') throw err
    // Coba ulang sekali di provider yang sama, dengan menyebut masalahnya.
    log.warn({ provider: p.label, err: err.message }, 'JSON tidak valid, coba ulang sekali')
    const retry = await provider.complete({
      ...base,
      messages: [
        ...req.messages,
        { role: 'assistant', content: String(first.text).slice(0, 4000) },
        { role: 'user', content: `Balasan sebelumnya tidak valid (${err.message}). Kirim ulang HANYA objek JSON yang sesuai format, tanpa teks lain.` }
      ]
    })
    return { output: check(retry.text), model: retry.model }
  }
}

/**
 * Jalankan rantai fallback. Lihat komentar di atas file.
 * @param {{system?: string, messages: {role:'user'|'assistant', content:string}[], json?: boolean,
 *          schema?: object, validate?: (obj:any)=>string|null, purpose?: string}} req
 */
export async function generate(req) {
  const purpose = req.purpose || 'umum'
  const list = enabledProviders()
  if (!list.length) throw new AiError('none_configured', 'Belum ada provider AI yang aktif. Atur di Pengaturan → Provider AI.')

  const { temperature } = optionsSource()
  const now = clock()
  let queue = list.filter((p) => st(p.id).openUntil <= now)
  const skipped = list.filter((p) => st(p.id).openUntil > now)
  if (!queue.length) queue = list // semua istirahat → coba semuanya sebagai upaya terakhir

  const attempts = (queue === list ? [] : skipped).map((p) => ({ ...short(p), ok: false, skipped: true, kind: 'resting', message: 'Diistirahatkan (circuit breaker)' }))
  for (const p of queue) {
    const isPrimary = p.id === list[0].id
    const started = clock()
    try {
      const res = await callProvider(p, req, temperature)
      markOk(p, res.model, isPrimary)
      attempts.push({ ...short(p), ok: true, ms: clock() - started })
      bus.emit('ai:health', getHealth())
      if (attempts.length > 1) log.info({ purpose, provider: p.label, model: res.model }, 'dijawab oleh provider cadangan')
      return { output: res.output, provider: short(p), model: res.model, attempts }
    } catch (raw) {
      const err = toAiError(raw)
      markFail(p, err, isPrimary)
      attempts.push({ ...short(p), ok: false, kind: err.kind, message: err.message, ms: clock() - started })
      log.warn({ purpose, provider: p.label, kind: err.kind, err: err.message }, 'provider AI gagal, coba berikutnya')
    }
  }

  bus.emit('ai:health', getHealth())
  bus.emit('ai:all_failed', { purpose, attempts })
  log.error({ purpose, attempts }, 'semua provider AI gagal')
  const summary = attempts.filter((a) => !a.skipped).map((a) => `${a.label}: ${KIND_LABEL[a.kind] || a.kind}`).join('; ')
  const err = new AiError('all_failed', `Semua provider AI gagal (${summary})`)
  err.attempts = attempts
  throw err
}

/** Tes satu provider dari dashboard (tanpa memengaruhi circuit breaker). */
export async function testProvider(cfg) {
  const started = Date.now()
  try {
    const provider = factory(cfg)
    const res = await provider.complete({
      system: 'Kamu sedang dites koneksinya.',
      messages: [{ role: 'user', content: 'Balas dengan satu kata: OK' }],
      temperature: optionsSource().temperature
    })
    return { ok: true, ms: Date.now() - started, model: res.model, reply: res.text.slice(0, 100) }
  } catch (raw) {
    const err = toAiError(raw)
    return { ok: false, ms: Date.now() - started, kind: err.kind, error: err.message }
  }
}
