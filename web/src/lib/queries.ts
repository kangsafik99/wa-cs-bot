// Hook TanStack Query untuk data dashboard.
import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import type {
  AiSettings, BusinessIdentity, ChatDetail, Contact, KnowledgeChunk, KnowledgeSource, KnowledgeStats, Overview,
  QueueCounts, QueueKey, Stats, WaInfo,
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
