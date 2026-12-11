// Provider chat Claude lewat SDK resmi Anthropic (@anthropic-ai/sdk).
// Catatan API terbaru: model Claude saat ini menolak parameter `temperature`,
// jadi temperature dari pengaturan tidak dikirim ke Claude.
import Anthropic from '@anthropic-ai/sdk'
import { AiError, toAiError } from './errors.js'

// Model yang mendukung fallback sisi server saat model menolak (refusal).
const SERVER_FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5'])

export function createClaudeProvider(cfg) {
  if (!cfg.apiKey) throw new AiError('config', 'API key Claude belum diisi')
  const client = new Anthropic({ apiKey: cfg.apiKey, timeout: cfg.timeoutSec * 1000, maxRetries: 0 })

  return {
    async complete({ system, messages, json, schema }) {
      const params = {
        model: cfg.model,
        max_tokens: 8000,
        system: system || undefined,
        messages: messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }))
      }
      // Structured outputs: model dipaksa mengikuti skema JSON (tetap divalidasi lagi di index.js).
      if (json && schema) params.output_config = { format: { type: 'json_schema', schema } }

      let res
      try {
        if (SERVER_FALLBACK_MODELS.has(cfg.model)) {
          res = await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
        } else {
          res = await client.messages.create(params)
        }
      } catch (err) {
        throw toAiError(err)
      }
      if (res.stop_reason === 'refusal') {
        throw new AiError('refusal', `Model menolak (${res.stop_details?.category || 'tanpa kategori'})`)
      }
      const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim()
      if (!text) throw new AiError('empty', `Jawaban kosong (stop_reason: ${res.stop_reason})`)
      return { text, model: res.model || cfg.model }
    }
  }
}
