// Tes rantai fallback provider AI dan circuit breaker (pakai provider tiruan).
import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { generate, setProviderFactory, setConfigSource, setClock, resetAiState, getHealth, extractJson } from '../src/core/ai/index.js'
import { AiError, toAiError } from '../src/core/ai/errors.js'
import { bus } from '../src/events.js'
import { validateDraft, DRAFT_SCHEMA } from '../src/core/agent/draft.js'

let providers
let calls
let now
// Perilaku provider tiruan per id: fungsi (req, n) → string, atau melempar error.
let behavior

beforeEach(() => {
  calls = []
  now = 1_000_000
  behavior = {}
  providers = [
    { id: 'a', type: 'claude', label: 'Claude', model: 'm-a', enabled: true },
    { id: 'b', type: 'openai', label: 'OpenAI', model: 'm-b', enabled: true },
    { id: 'c', type: 'custom', label: 'Groq', model: 'm-c', enabled: true }
  ]
  resetAiState()
  setClock(() => now)
  setConfigSource({ providers: () => providers, options: () => ({ temperature: 0.3, breakerMinutes: 5 }) })
  setProviderFactory((cfg) => ({
    async complete(req) {
      calls.push({ id: cfg.id, req })
      const n = calls.filter((c) => c.id === cfg.id).length
      const b = behavior[cfg.id]
      if (!b) return { text: `jawaban ${cfg.id}`, model: cfg.model }
      return { text: await b(req, n), model: cfg.model }
    }
  }))
})

afterEach(() => {
  setProviderFactory((cfg) => {
    throw new Error(`factory asli tidak dipakai di tes (${cfg.type})`)
  })
  setConfigSource()
  setClock()
  bus.removeAllListeners('ai:primary')
  bus.removeAllListeners('ai:all_failed')
})

const fail = (kind) => () => {
  throw new AiError(kind, `gagal ${kind}`)
}
const msgs = [{ role: 'user', content: 'halo' }]

test('provider utama sehat: dijawab utama, tanpa fallback', async () => {
  const r = await generate({ messages: msgs })
  assert.equal(r.output, 'jawaban a')
  assert.equal(r.provider.id, 'a')
  assert.equal(r.model, 'm-a')
  assert.deepEqual(calls.map((c) => c.id), ['a'])
  assert.equal(calls[0].req.temperature, 0.3)
})

for (const kind of ['network', 'timeout', 'rate_limit', 'auth', 'quota', 'server', 'refusal']) {
  test(`fallback saat utama gagal: ${kind}`, async () => {
    behavior.a = fail(kind)
    const r = await generate({ messages: msgs })
    assert.equal(r.provider.id, 'b')
    assert.equal(r.attempts[0].ok, false)
    assert.equal(r.attempts[0].kind, kind)
    assert.equal(r.attempts[1].ok, true)
  })
}

test('error SDK mentah dipetakan ke jenis yang benar', () => {
  assert.equal(toAiError({ status: 429, message: 'x' }).kind, 'rate_limit')
  assert.equal(toAiError({ status: 503, message: 'x' }).kind, 'server')
  assert.equal(toAiError({ status: 401, message: 'x' }).kind, 'auth')
  assert.equal(toAiError({ status: 400, message: 'insufficient credit balance' }).kind, 'quota')
  assert.equal(toAiError(Object.assign(new Error('x'), { name: 'APIConnectionTimeoutError' })).kind, 'timeout')
  assert.equal(toAiError(Object.assign(new Error('x'), { code: 'ECONNREFUSED' })).kind, 'network')
})

test('circuit breaker: provider gagal dilewati selama N menit, lalu dicoba lagi', async () => {
  behavior.a = fail('server')
  await generate({ messages: msgs })
  assert.deepEqual(calls.map((c) => c.id), ['a', 'b'])
  assert.equal(getHealth().providers[0].status, 'resting')
  assert.equal(getHealth().healthy, 'degraded')

  // Masih dalam masa istirahat: 'a' dilewati.
  calls = []
  now += 4 * 60_000
  const r = await generate({ messages: msgs })
  assert.deepEqual(calls.map((c) => c.id), ['b'])
  assert.equal(r.attempts[0].skipped, true)

  // Setelah 5 menit 'a' dicoba lagi dan (sudah pulih) menjawab.
  calls = []
  now += 2 * 60_000
  delete behavior.a
  const r2 = await generate({ messages: msgs })
  assert.equal(r2.provider.id, 'a')
  assert.equal(getHealth().healthy, true)
})

test('notifikasi utama gagal/pulih hanya sekali per kejadian', async () => {
  const events = []
  bus.on('ai:primary', (e) => events.push(e.state))
  behavior.a = fail('server')
  await generate({ messages: msgs })
  now += 6 * 60_000
  await generate({ messages: msgs }) // gagal lagi, tidak ada event baru
  now += 6 * 60_000
  delete behavior.a
  await generate({ messages: msgs })
  await generate({ messages: msgs })
  assert.deepEqual(events, ['down', 'up'])
})

test('semua provider gagal: lempar all_failed + event, tidak ada output', async () => {
  const seen = []
  bus.on('ai:all_failed', (e) => seen.push(e))
  behavior.a = fail('timeout')
  behavior.b = fail('rate_limit')
  behavior.c = fail('server')
  await assert.rejects(generate({ messages: msgs, purpose: 'draf' }), (err) => {
    assert.equal(err.kind, 'all_failed')
    assert.equal(err.attempts.length, 3)
    return true
  })
  assert.equal(seen.length, 1)
  assert.equal(seen[0].purpose, 'draf')
  assert.equal(getHealth().healthy, false)
})

test('semua sedang istirahat: tetap dicoba sebagai upaya terakhir', async () => {
  behavior.a = fail('server')
  behavior.b = fail('server')
  behavior.c = fail('server')
  await assert.rejects(generate({ messages: msgs }))
  calls = []
  now += 60_000
  delete behavior.c
  const r = await generate({ messages: msgs })
  assert.equal(r.provider.id, 'c')
  assert.deepEqual(calls.map((c) => c.id), ['a', 'b', 'c'])
})

test('provider nonaktif dilewati; tanpa provider aktif → none_configured', async () => {
  providers[0].enabled = false
  const r = await generate({ messages: msgs })
  assert.equal(r.provider.id, 'b')
  providers.forEach((p) => (p.enabled = false))
  await assert.rejects(generate({ messages: msgs }), (e) => e.kind === 'none_configured')
})

const goodDraft = { reply: 'Bisa kak', confidence: 0.9, grounded: true, sources: [], topics: ['harga'], sentiment: 'netral', needs_human: false, reason: '' }

test('JSON valid langsung diterima (dengan fence ```json)', async () => {
  behavior.a = () => '```json\n' + JSON.stringify(goodDraft) + '\n```'
  const r = await generate({ messages: msgs, json: true, schema: DRAFT_SCHEMA, validate: validateDraft })
  assert.deepEqual(r.output, goodDraft)
  assert.equal(calls[0].req.json, true)
  assert.equal(calls[0].req.schema, DRAFT_SCHEMA)
})

test('JSON tidak valid: coba ulang sekali di provider yang sama', async () => {
  behavior.a = (req, n) => (n === 1 ? 'maaf, ini bukan json' : JSON.stringify(goodDraft))
  const r = await generate({ messages: msgs, json: true, validate: validateDraft })
  assert.equal(r.provider.id, 'a')
  assert.deepEqual(calls.map((c) => c.id), ['a', 'a'])
  // Percobaan ulang menyertakan jawaban lama + koreksi.
  assert.equal(calls[1].req.messages.length, 3)
})

test('JSON tetap tidak valid setelah ulang → pindah provider', async () => {
  behavior.a = () => JSON.stringify({ ...goodDraft, sentiment: 'marah' })
  behavior.b = () => JSON.stringify(goodDraft)
  const r = await generate({ messages: msgs, json: true, validate: validateDraft })
  assert.equal(r.provider.id, 'b')
  assert.deepEqual(calls.map((c) => c.id), ['a', 'a', 'b'])
  assert.equal(r.attempts[0].kind, 'invalid_json')
})

test('extractJson toleran teks pembuka', () => {
  assert.deepEqual(extractJson('Berikut: {"a":1} ya'), { a: 1 })
  assert.throws(() => extractJson('tidak ada'), (e) => e.kind === 'invalid_json')
})

test('validateDraft menolak field yang salah', () => {
  assert.equal(validateDraft(goodDraft), null)
  assert.match(validateDraft({ ...goodDraft, confidence: '0.9' }), /confidence/)
  assert.match(validateDraft({ ...goodDraft, grounded: 'ya' }), /grounded/)
  assert.match(validateDraft({ ...goodDraft, reply: '' }), /reply/)
  assert.equal(validateDraft({ ...goodDraft, reply: '', needs_human: true }), null)
})
