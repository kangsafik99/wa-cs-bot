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
  exclude_learning: number
  pending_draft?: number
  status_at?: number | null
  status_reason?: string | null
  lead_score?: number | null
  hot_lead?: number
  hot_lead_at?: number | null
  lead_reason?: string | null
  ad_source_type?: string | null
  ad_clicked_at?: number | null
  closed_at?: number | null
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
  draft_id?: number | null
  draft_status?: DraftStatus | null
  draft_rating?: 'up' | 'down' | null
  draft_correction?: string | null
  /** 'spam' = melebihi limit per menit (agen mengabaikan); 'hours' = pesan otomatis di luar jam kerja */
  ignored?: 'spam' | 'hours' | null
}

export interface ChatDetail {
  contact: Contact
  messageCount: number
  messages: Message[]
  draft: ApprovalDraft | null
  capi?: ContactCapi
}

/** Draf persetujuan yang menunggu admin (Kirim / Edit lalu kirim / Tolak). */
export interface ApprovalDraft {
  id: number
  contact_id: number
  kind: 'approval'
  status: DraftStatus
  question: string
  reply: string | null
  final_reply: string | null
  confidence: number | null
  grounded: boolean | null
  needs_human: boolean | null
  sentiment: 'positif' | 'netral' | 'negatif' | null
  topics: string[]
  reason: string
  sources: { chunkId: number; sourceTitle: string; score: number }[]
  provider: string | null
  model: string | null
  error: string | null
  guard_reason: string | null
  telegram_at: number | null
  reminders: number
  rating?: 'up' | 'down' | null
  correction?: string | null
  created_at: number
}

export interface AppNotification {
  id: number
  type: string
  title: string
  body: string | null
  contact_id: number | null
  draft_id: number | null
  read: number
  created_at: number
  contact_name: string | null
  contact_phone: string | null
}

export type TelegramType = 'draft' | 'reminder' | 'handover' | 'ai_failed' | 'ai_provider' | 'wa' | 'level' | 'hot_lead'

export interface TelegramSettings {
  enabled: boolean
  chatIds: string[]
  types: Record<TelegramType, boolean>
  reminder: { afterMin: number; everyMin: number; max: number }
  hasToken: boolean
  tokenMasked: string
  configured: boolean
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
  agentMode: AgentMode
  ai: AiHealth
  pendingDrafts: number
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
  autoToday: number
  pendingDrafts: number
  humanChats: number
  needsReply: number
  contacts: number
  leads: number
  leadsToday: number
}

// ---------- belajar (fase 4) ----------
export type AgentMode = 'belajar' | 'persetujuan' | 'otomatis'
export type ExampleSource = 'live' | 'import' | 'edit' | 'correction'
export type ExampleFilter = 'semua' | 'unggulan' | ExampleSource

export interface Example {
  id: number
  question: string
  answer: string
  source: ExampleSource
  starred: boolean
  contact_id: number | null
  import_id: number | null
  q_ts: number | null
  a_ts: number | null
  created_at: number
  contact_name: string | null
  contact_phone: string | null
}

export interface ExampleStats {
  total: number
  starred: number
  bySource: Record<ExampleSource, number>
  excludedContacts: number
}

export interface ImportPreview {
  token: string
  filename: string
  files: { file: string; messages: number }[]
  messages: number
  participants: { name: string; count: number }[]
  format: { dateOrder: string; hour12: boolean }
  firstTs: number
  lastTs: number
}

export interface ImportDryRun {
  pairs: number
  skipped: number
  maxGapHours: number
  samples: { question: string; answer: string }[]
}

export interface ImportResult {
  importId: number
  pairs: number
  inserted: number
  duplicates: number
  skipped: number
}

export interface StyleVersion {
  id: number
  content?: string
  preview?: string
  source: 'ai' | 'manual' | 'restore'
  example_count: number
  provider: string | null
  model: string | null
  created_at: number
}

export interface StyleInfo {
  current: (StyleVersion & { content: string }) | null
  versions: StyleVersion[]
  generating: boolean
  exampleCount: number
  minExamples: number
}

export interface LearningSettings {
  shadowEnabled: boolean
  sampleRate: number
  maxGapHours: number
}

export interface ReadinessThresholds {
  minExamples: number
  minShadowScore: number
  shadowWindow: number
  minApprovalRate: number
  approvalWindow: number
  thumbsWindow: number
  maxDownRate: number
}

export type DraftStatus =
  | 'membuat' | 'menunggu' | 'dinilai' | 'kedaluwarsa' | 'gagal'
  | 'mengirim' | 'disetujui' | 'diedit' | 'ditolak' | 'didahului'
  | 'otomatis' | 'handover'

export interface ShadowDraft {
  id: number
  contact_id: number
  status: DraftStatus
  question: string
  reply: string | null
  provider: string | null
  model: string | null
  error: string | null
  human_reply: string | null
  score_content: number | null
  score_style: number | null
  score_cosine: number | null
  score: number | null
  score_notes: string | null
  created_at: number
  scored_at: number | null
  contact_name: string | null
  contact_phone: string | null
  confidence: number | null
  grounded: boolean | null
  needs_human: boolean | null
  kind?: 'shadow' | 'approval'
  final_reply?: string | null
  reject_reason?: string | null
  decided_at?: number | null
  guard_reason?: string | null
  rating?: 'up' | 'down' | null
  correction?: string | null
}

export interface ModeLogEntry {
  id: number
  from_mode: AgentMode | null
  to_mode: AgentMode
  actor: string
  created_at: number
}

export interface Readiness {
  mode: AgentMode
  thresholds: ReadinessThresholds
  learning: LearningSettings
  examples: ExampleStats
  shadow: { count: number; avg: number | null; avgContent: number | null; avgStyle: number | null; statusCounts: Partial<Record<DraftStatus, number>> }
  approval: {
    rate: number | null
    window: number
    count: number
    approved: number
    edited: number
    rejected: number
    pending: number
    statusCounts: Partial<Record<DraftStatus, number>>
  }
  thumbs: { count: number; window: number; up: number; down: number; downRate: number | null; sent: number; unrated: number; today: number }
  otomatis: { tooManyDown: boolean }
  belajar: { examplesOk: boolean; shadowOk: boolean; ready: boolean }
  persetujuan: { approvalOk: boolean; ready: boolean }
  suggestion: { to: AgentMode; available: boolean } | null
  modeLog: ModeLogEntry[]
}

export interface LearningConfig {
  learning: LearningSettings
  readiness: ReadinessThresholds
  modes: AgentMode[]
  availableModes: AgentMode[]
}

// ---------- fase 6: aturan pengecualian, handover, menu ----------
export interface Guardrails {
  requireGrounded: boolean
  needsHuman: boolean
  minConfidence: number
  keywords: string[]
  topics: string[]
  negativeSentiment: boolean
  hotLeadApproval: boolean
}

export interface HandoverSettings {
  keywords: string[]
  autoReturnMin: number
}

export interface MenuItem {
  label: string
  action: 'reply' | 'handover'
  reply: string
}

export interface MenuSettings {
  enabled: boolean
  keyword: string
  header: string
  items: MenuItem[]
  footer: string
  windowMin: number
}

// ---------- fase 7 ----------
export interface LimitSettings {
  perMinute: number
  autoPerDay: number
  blocklist: string[]
  whitelist: string[]
}

export interface LeadSettings {
  enabled: boolean
  keywords: string[]
  minScore: number
}

export interface DayHours {
  open: string
  close: string
}

export interface HoursSettings {
  enabled: boolean
  timezone: string
  /** '0' = Minggu … '6' = Sabtu; null = tutup */
  days: Record<string, DayHours | null>
  message: string
}

// ---------- fase 8: atribusi iklan + Conversions API ----------
export type CapiStatus = 'pending' | 'sent' | 'failed'

export interface CapiSettings {
  enabled: boolean
  datasetId: string
  pageId: string
  wabaId: string
  graphVersion: string
  testEventCode: string
  includeOrganic: boolean
  leadMode: 'auto' | 'manual'
  hasToken: boolean
  tokenMasked: string
  ready: boolean
}

export interface CapiEvent {
  id: number
  contact_id: number | null
  closing_id: number | null
  event_name: 'LeadSubmitted' | 'Purchase'
  event_id: string
  value: number | null
  payload: Record<string, unknown> | null
  status: CapiStatus
  attempts: number
  next_attempt_at: number | null
  response: unknown
  error: string | null
  test: number
  created_by: string | null
  created_at: number
  sent_at: number | null
  contact_name?: string | null
  contact_phone?: string | null
}

export interface Closing {
  id: number
  contact_id: number
  value: number
  note: string | null
  created_by: string | null
  created_at: number
}

export interface ContactCapi {
  lead: Pick<CapiEvent, 'id' | 'status' | 'error' | 'created_at' | 'sent_at'> | null
  purchases: Pick<CapiEvent, 'id' | 'status' | 'value' | 'error' | 'created_at' | 'sent_at'>[]
  closings: Closing[]
}

export interface SourceStats {
  contacts: number
  leads: number
  closings: number
  buyers: number
  revenue: number
}

export interface AttributionStats {
  ad: SourceStats
  organic: SourceStats
  capi: Record<CapiStatus, number>
}
