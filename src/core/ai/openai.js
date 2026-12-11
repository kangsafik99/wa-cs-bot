// Provider chat OpenAI lewat SDK resmi `openai`. Dipakai juga oleh provider custom
// (endpoint kompatibel OpenAI: OpenRouter, Groq, Gemini, DeepSeek, Ollama, ...).
import OpenAI from 'openai'
import { AiError, toAiError } from './errors.js'

export function createOpenAiCompatProvider(cfg, { name = 'OpenAI', requireKey = true } = {}) {
  if (requireKey && !cfg.apiKey) throw new AiError('config', `API key ${name} belum diisi`)
  const client = new OpenAI({
    // Ollama lokal tidak butuh key, tapi SDK mewajibkan string.
    apiKey: cfg.apiKey || 'tidak-dipakai',
    baseURL: cfg.baseUrl || undefined,
    timeout: cfg.timeoutSec * 1000,
    maxRetries: 0
  })

  return {
    async complete({ system, messages, json, temperature }) {
      const body = {
        model: cfg.model,
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          ...messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }))
        ]
      }
      if (typeof temperature === 'number') body.temperature = temperature
      if (json) body.response_format = { type: 'json_object' }

      let res
      try {
        res = await client.chat.completions.create(body)
      } catch (err) {
        const e = toAiError(err)
        // Sebagian model/endpoint menolak temperature atau response_format: coba sekali tanpa keduanya.
        if (e.kind === 'bad_request' && /temperature|response_format|json_object/i.test(e.message)) {
          delete body.temperature
          delete body.response_format
          try {
            res = await client.chat.completions.create(body)
          } catch (err2) {
            throw toAiError(err2)
          }
        } else {
          throw e
        }
      }
      const choice = res.choices?.[0]
      if (choice?.message?.refusal) throw new AiError('refusal', `Model menolak: ${String(choice.message.refusal).slice(0, 200)}`)
      const text = String(choice?.message?.content || '').trim()
      if (!text) throw new AiError('empty', `Jawaban kosong (finish_reason: ${choice?.finish_reason || '-'})`)
      return { text, model: res.model || cfg.model }
    }
  }
}

export function createOpenAiProvider(cfg) {
  return createOpenAiCompatProvider(cfg, { name: 'OpenAI' })
}
