// Error AI yang seragam untuk semua provider, supaya rantai fallback bisa
// mencatat alasan gagal dengan jelas.
//   kind: network | timeout | rate_limit | auth | quota | server | bad_request |
//         refusal | invalid_json | empty | config | unknown
export class AiError extends Error {
  constructor(kind, message, { status, cause } = {}) {
    super(message)
    this.name = 'AiError'
    this.kind = kind
    this.status = status
    if (cause) this.cause = cause
  }
}

/** Ubah error SDK (Anthropic/OpenAI punya bentuk serupa) menjadi AiError. */
export function toAiError(err) {
  if (err instanceof AiError) return err
  const status = typeof err?.status === 'number' ? err.status : undefined
  const name = `${err?.constructor?.name || ''} ${err?.name || ''}`
  const msg = String(err?.error?.error?.message || err?.error?.message || err?.message || err || 'Error tidak dikenal').slice(0, 300)
  if (/Timeout/i.test(name) || err?.name === 'AbortError' || err?.name === 'TimeoutError') return new AiError('timeout', 'Waktu habis', { cause: err })
  if (/Connection/i.test(name) || ['ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET', 'EAI_AGAIN'].includes(err?.code)) {
    return new AiError('network', `Jaringan: ${msg}`, { cause: err })
  }
  if (status === 429) return new AiError('rate_limit', `Rate limit: ${msg}`, { status, cause: err })
  if (status === 401 || status === 403) return new AiError('auth', `Kredensial ditolak: ${msg}`, { status, cause: err })
  if (status === 402) return new AiError('quota', `Kuota/tagihan: ${msg}`, { status, cause: err })
  if (status && status >= 500) return new AiError('server', `Server ${status}: ${msg}`, { status, cause: err })
  if (status === 408) return new AiError('timeout', 'Waktu habis', { status, cause: err })
  if (status && status >= 400) {
    // Beberapa provider memakai 400 untuk saldo/kuota habis.
    if (/quota|credit|billing|balance|insufficient/i.test(msg)) return new AiError('quota', `Kuota/tagihan: ${msg}`, { status, cause: err })
    return new AiError('bad_request', `Permintaan ditolak (${status}): ${msg}`, { status, cause: err })
  }
  return new AiError('unknown', msg, { cause: err })
}

export const KIND_LABEL = {
  network: 'Jaringan bermasalah',
  timeout: 'Waktu habis',
  rate_limit: 'Rate limit',
  auth: 'Kredensial ditolak',
  quota: 'Kuota habis',
  server: 'Server provider error',
  bad_request: 'Permintaan ditolak',
  refusal: 'Model menolak menjawab',
  invalid_json: 'JSON tidak valid',
  empty: 'Jawaban kosong',
  config: 'Konfigurasi belum lengkap',
  unknown: 'Error'
}
