// Provider custom: endpoint kompatibel OpenAI (base URL + API key + nama model),
// misalnya OpenRouter, Groq, Gemini (endpoint OpenAI-compatible), DeepSeek, atau Ollama.
import { createOpenAiCompatProvider } from './openai.js'
import { AiError } from './errors.js'

export function createCustomProvider(cfg) {
  if (!cfg.baseUrl) throw new AiError('config', 'Base URL provider custom belum diisi')
  // API key opsional (mis. Ollama lokal).
  return createOpenAiCompatProvider(cfg, { name: 'custom', requireKey: false })
}
