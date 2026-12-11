// Pembungkus fetch ke /api (origin sama, cookie sesi ikut terkirim).
export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** Dipanggil saat sesi habis (401), supaya aplikasi kembali ke halaman login. */
let onUnauthorized: () => void = () => {}
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const isForm = init.body instanceof FormData
  const res = await fetch(`/api${path}`, {
    method: init.method || (init.body !== undefined ? 'POST' : 'GET'),
    headers: init.body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : undefined,
    body: init.body === undefined ? undefined : isForm ? (init.body as FormData) : JSON.stringify(init.body),
    credentials: 'same-origin',
  })
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    /* respons bukan JSON */
  }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) onUnauthorized()
    const msg = (data as { error?: string } | null)?.error || `Gagal (${res.status})`
    throw new ApiError(msg, res.status)
  }
  return data as T
}
