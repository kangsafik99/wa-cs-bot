// Tipe data dari API backend (src/db/repo.js).
export type WaStatus = 'connecting' | 'qr' | 'open' | 'closed'

export interface Contact {
  id: number
  lid: string | null
  pn: string | null
  phone: string | null
  reply_jid: string
  name: string | null
  status: 'agent' | 'human'
  source: 'ad' | 'organic'
  ctwa_clid: string | null
  ad_id: string | null
  ad_source_url: string | null
  ad_headline: string | null
  first_seen_at: number
  last_message_at: number | null
  last_message: string | null
  last_direction: 'in' | 'out' | null
  waiting_since: number | null
  unread: number
}

export type Sender = 'customer' | 'bot' | 'human_dashboard' | 'human_phone'

export interface Message {
  id: number
  contact_id: number
  wa_id: string | null
  direction: 'in' | 'out'
  sender: Sender
  type: string | null
  text: string
  ts: number
  status: 'pending' | 'sent' | 'failed' | null
}

export interface ChatDetail {
  contact: Contact
  messageCount: number
  messages: Message[]
}

export type QueueKey =
  | 'semua' | 'perlu_dibalas' | 'draf' | 'human' | 'agent' | 'selesai' | 'iklan' | 'hot' | 'closing'

export type QueueCounts = Record<QueueKey, number>

export interface WaInfo {
  status: WaStatus
  me: { id?: string; name?: string } | null
  lastError: { statusCode?: number; message?: string | null; at?: string } | null
  pairingCode: string | null
  qrImage: string | null
}

export interface Overview {
  wa: WaStatus
  agentMode: 'belajar' | 'persetujuan' | 'otomatis'
  ai: AiHealth
}

// ---------- AI ----------
export type ProviderType = 'claude' | 'openai' | 'custom'
export type ProviderStatus = 'ok' | 'resting' | 'failing' | 'disabled'

export interface AiHealth {
  configured: boolean
  provider: string | null
  /** true = utama normal, 'degraded' = utama istirahat tapi cadangan siap, false = semua istirahat */
  healthy: boolean | 'degraded' | null
  providers: {
    id: string
    label: string
    type: ProviderType
    model: string
    order: number
    enabled: boolean
    status: ProviderStatus
    restUntil: number | null
    lastError: { kind: string; message: string } | null
    lastErrorAt: number | null
    lastOkAt: number | null
    lastModel: string | null
  }[]
}

export interface AiProvider {
  id: string
  type: ProviderType
  label: string
  model: string
  baseUrl: string
  timeoutSec: number
  enabled: boolean
  hasKey: boolean
  apiKeyMasked: string
}

export interface EmbeddingSettings {
  type: 'none' | 'openai' | 'custom'
  model: string
  baseUrl: string
  hasKey: boolean
  apiKeyMasked: string
  active: boolean
}

export interface AiSettings {
  providers: AiProvider[]
  options: { temperature: number; breakerMinutes: number }
  embedding: EmbeddingSettings
  health: AiHealth
  types: ProviderType[]
  defaultModels: Record<ProviderType, string>
}

// ---------- knowledge ----------
export type SourceType = 'text' | 'faq' | 'pdf' | 'docx' | 'url'
export type SourceStatus = 'pending' | 'indexing' | 'indexed' | 'error'

export interface KnowledgeSource {
  id: number
  type: SourceType
  title: string
  url: string | null
  filename: string | null
  enabled: 0 | 1
  status: SourceStatus
  error: string | null
  chunk_count: number
  created_at: number
  updated_at: number
  content_length?: number
  content?: string
  faq?: { q: string; a: string }[]
}

export interface KnowledgeStats {
  sources: number
  enabledSources: number
  errorSources: number
  chunks: number
  totalChunks: number
  embeddedChunks: number
  embedding: { enabled: boolean; type: string; model: string | null }
  searchMode: 'fts' | 'hybrid'
  needsReindex: boolean
  reindex: { running: boolean; done: number; total: number; error: string | null; finishedAt: number | null }
}

export interface KnowledgeChunk {
  id: number
  idx: number
  text: string
  tokens: number
  embedded: boolean
}

export interface FoundChunk {
  chunkId: number
  sourceId: number
  sourceTitle: string
  sourceType: SourceType
  idx: number
  text: string
  score: number
  fts: number
  cos?: number
}

export interface Draft {
  reply: string
  confidence: number
  grounded: boolean
  sources: string[]
  topics: string[]
  sentiment: 'positif' | 'netral' | 'negatif'
  needs_human: boolean
  reason: string
}

export interface AiAttempt {
  id: string
  label: string
  model: string
  ok: boolean
  skipped?: boolean
  kind?: string
  message?: string
  ms?: number
}

export interface TestAskResult {
  ok: boolean
  draft?: Draft
  chunks: FoundChunk[]
  searchMode: 'fts' | 'embedding' | 'hybrid'
  searchWarning?: string
  provider?: { id: string; label: string; type: ProviderType; model: string }
  model?: string
  attempts?: AiAttempt[]
  error?: string
  kind?: string
  kindLabel?: string
}

export interface BusinessIdentity {
  name: string
  hours: string
  address: string
  tone: string
  extra: string
}

export interface Stats {
  messagesToday: number
  outToday: number
  humanChats: number
  needsReply: number
  contacts: number
}
