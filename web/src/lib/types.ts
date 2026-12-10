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
  ai: { configured: boolean; provider: string | null; healthy: boolean | null }
}

export interface Stats {
  messagesToday: number
  outToday: number
  humanChats: number
  needsReply: number
  contacts: number
}
