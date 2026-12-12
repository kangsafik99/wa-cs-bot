// Hook TanStack Query untuk data dashboard.
import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import type {
  AiSettings, AppNotification, BusinessIdentity, TelegramSettings, TelegramType, ChatDetail, Contact, Example, ExampleFilter, ExampleStats, KnowledgeChunk, KnowledgeSource,
  KnowledgeStats, LearningConfig, Overview, QueueCounts, QueueKey, Readiness, ShadowDraft, Stats, StyleInfo, WaInfo, Guardrails, HandoverSettings, MenuSettings, LimitSettings, LeadSettings, HoursSettings,
  CapiSettings, CapiEvent, CapiStatus, AttributionStats,
} from './types'

export const qk = {
  me: ['me'] as const,
  wa: ['wa'] as const,
  overview: ['overview'] as const,
  stats: ['stats'] as const,
  queues: ['queues'] as const,
  chats: (queue: QueueKey, search: string, sort: string) => ['chats', queue, search, sort] as const,
  chat: (id: number) => ['chat', id] as const,
  knowledge: ['knowledge'] as const,
  source: (id: number) => ['knowledge', 'source', id] as const,
  identity: ['identity'] as const,
  aiSettings: ['ai-settings'] as const,
  examples: (filter: string, search: string, page: number) => ['learning', 'examples', filter, search, page] as const,
  style: ['learning', 'style'] as const,
  readiness: ['learning', 'readiness'] as const,
  drafts: (contactId: number | null, kind: 'shadow' | 'approval' = 'shadow') => ['learning', 'drafts', kind, contactId] as const,
  notifications: ['notifications'] as const,
  telegram: ['telegram'] as const,
  learningConfig: ['learning', 'config'] as const,
  guardrails: ['agent', 'guardrails'] as const,
  handover: ['agent', 'handover'] as const,
  menu: ['agent', 'menu'] as const,
  limits: ['agent', 'limits'] as const,
  leads: ['agent', 'leads'] as const,
  hours: ['agent', 'hours'] as const,
  capiSettings: ['capi', 'settings'] as const,
  capiEvents: (status: string) => ['capi', 'events', status] as const,
  capiStats: ['capi', 'stats'] as const,
}

export const useMe = () =>
  useQuery({ queryKey: qk.me, queryFn: () => api<{ authed: boolean }>('/auth/me'), staleTime: Infinity })

export const useWa = () => useQuery({ queryKey: qk.wa, queryFn: () => api<WaInfo>('/wa/status') })

export const useOverview = () =>
  useQuery({ queryKey: qk.overview, queryFn: () => api<Overview>('/overview'), refetchInterval: 60_000 })

export const useStats = () => useQuery({ queryKey: qk.stats, queryFn: () => api<Stats>('/stats') })

export const useQueues = () => useQuery({ queryKey: qk.queues, queryFn: () => api<QueueCounts>('/queues') })

export const useChats = (queue: QueueKey, search: string, sort: 'terbaru' | 'terlama') =>
  useQuery({
    queryKey: qk.chats(queue, search, sort),
    queryFn: () =>
      api<Contact[]>(`/chats?${new URLSearchParams({ queue, search, sort }).toString()}`),
    placeholderData: (prev) => prev,
  })

export const useChat = (id: number | null) =>
  useQuery({
    queryKey: qk.chat(id ?? 0),
    queryFn: () => api<ChatDetail>(`/chats/${id}?limit=100`),
    enabled: id !== null,
  })

export const useKnowledge = () =>
  useQuery({
    queryKey: qk.knowledge,
    queryFn: () => api<{ sources: KnowledgeSource[]; stats: KnowledgeStats }>('/knowledge'),
  })

export const useSource = (id: number | null) =>
  useQuery({
    queryKey: qk.source(id ?? 0),
    queryFn: () => api<{ source: KnowledgeSource; chunks: KnowledgeChunk[] }>(`/knowledge/${id}`),
    enabled: id !== null,
  })

export const useIdentity = () =>
  useQuery({ queryKey: qk.identity, queryFn: () => api<BusinessIdentity>('/knowledge/identity') })

export const useAiSettings = () =>
  useQuery({ queryKey: qk.aiSettings, queryFn: () => api<AiSettings>('/ai/settings') })

export const EXAMPLES_PAGE = 30

export const useExamples = (filter: ExampleFilter, search: string, page: number) =>
  useQuery({
    queryKey: qk.examples(filter, search, page),
    queryFn: () =>
      api<{ items: Example[]; total: number; stats: ExampleStats }>(
        `/learning/examples?${new URLSearchParams({ filter, search, limit: String(EXAMPLES_PAGE), offset: String(page * EXAMPLES_PAGE) })}`,
      ),
    placeholderData: (prev) => prev,
  })

export const useStyle = () => useQuery({ queryKey: qk.style, queryFn: () => api<StyleInfo>('/learning/style') })

export const useReadiness = () => useQuery({ queryKey: qk.readiness, queryFn: () => api<Readiness>('/learning/readiness') })

export const useDrafts = (contactId: number | null = null, limit = 20, kind: 'shadow' | 'approval' = 'shadow') =>
  useQuery({
    queryKey: qk.drafts(contactId, kind),
    queryFn: () => api<ShadowDraft[]>(`/learning/drafts?kind=${kind}&limit=${limit}${contactId ? `&contactId=${contactId}` : ''}`),
  })

export const useNotifications = () =>
  useQuery({ queryKey: qk.notifications, queryFn: () => api<{ items: AppNotification[]; unread: number }>('/notifications') })

export const useTelegram = () =>
  useQuery({
    queryKey: qk.telegram,
    queryFn: () => api<{ settings: TelegramSettings; types: Record<TelegramType, string> }>('/telegram/settings'),
  })

export const useLearningConfig = () => useQuery({ queryKey: qk.learningConfig, queryFn: () => api<LearningConfig>('/learning/settings') })

export const useGuardrails = () =>
  useQuery({ queryKey: qk.guardrails, queryFn: () => api<{ settings: Guardrails; defaults: Guardrails }>('/agent/guardrails') })

export const useHandoverSettings = () =>
  useQuery({ queryKey: qk.handover, queryFn: () => api<{ settings: HandoverSettings; defaults: HandoverSettings }>('/agent/handover') })

export const useMenuSettings = () =>
  useQuery({ queryKey: qk.menu, queryFn: () => api<{ settings: MenuSettings; preview: string }>('/agent/menu') })

export const useLimitSettings = () =>
  useQuery({ queryKey: qk.limits, queryFn: () => api<{ settings: LimitSettings; defaults: LimitSettings }>('/agent/limits') })

export const useLeadSettings = () =>
  useQuery({ queryKey: qk.leads, queryFn: () => api<{ settings: LeadSettings; defaults: LeadSettings }>('/agent/leads') })

export const useHoursSettings = () =>
  useQuery({ queryKey: qk.hours, queryFn: () => api<{ settings: HoursSettings; openNow: boolean; defaults?: HoursSettings }>('/agent/hours') })

export const useCapiSettings = () =>
  useQuery({ queryKey: qk.capiSettings, queryFn: () => api<{ settings: CapiSettings }>('/capi/settings') })

export const useCapiEvents = (status: CapiStatus | 'semua') =>
  useQuery({
    queryKey: qk.capiEvents(status),
    queryFn: () => api<CapiEvent[]>(`/capi/events${status === 'semua' ? '' : `?status=${status}`}`),
    placeholderData: (prev) => prev,
  })

export const useAttributionStats = () => useQuery({ queryKey: qk.capiStats, queryFn: () => api<AttributionStats>('/capi/stats') })
