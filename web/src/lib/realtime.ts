// Socket.IO: event realtime dari backend → cache TanStack Query.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { io, type Socket } from 'socket.io-client'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { qk } from './queries'
import type { AiHealth, AppNotification, ChatDetail, Contact, Message, WaInfo } from './types'

// Notifikasi yang juga muncul sebagai toast (yang lain cukup di lonceng).
const TOAST_TYPES = new Set(['draft_pending', 'ai_all_failed', 'handover', 'level_suggestion', 'wa_down', 'ai_primary_down'])

function upsertMessage(qc: QueryClient, contactId: number, message: Message, contact?: Contact) {
  qc.setQueryData<ChatDetail>(qk.chat(contactId), (old) => {
    if (!old) return old
    const i = old.messages.findIndex((m) => m.id === message.id)
    const messages = i >= 0 ? old.messages.map((m, j) => (j === i ? { ...m, ...message } : m)) : [...old.messages, message]
    return {
      ...old,
      contact: contact ?? old.contact,
      messageCount: i >= 0 ? old.messageCount : old.messageCount + 1,
      messages,
    }
  })
}

/** Sambungkan socket selama komponen terpasang. Mengembalikan status koneksi socket. */
export function useRealtime() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const navRef = useRef(navigate)
  navRef.current = navigate
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    const socket: Socket = io({ withCredentials: true, transports: ['websocket', 'polling'] })
    // Banyak event bisa datang beruntun; segarkan daftar chat paling sering tiap 400 ms.
    let timer: ReturnType<typeof setTimeout> | null = null
    const refreshLists = () => {
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        qc.invalidateQueries({ queryKey: ['chats'] })
        qc.invalidateQueries({ queryKey: qk.queues })
        qc.invalidateQueries({ queryKey: qk.stats })
      }, 400)
    }

    socket.on('connect', () => {
      setConnected(true)
      // Setelah putus-sambung, pastikan tidak ada event yang terlewat.
      qc.invalidateQueries()
    })
    socket.on('disconnect', () => setConnected(false))
    socket.on('connect_error', (err) => {
      setConnected(false)
      if (err.message === 'unauthorized') qc.setQueryData(qk.me, { authed: false })
    })
    socket.on('wa:status', (s: WaInfo) => {
      qc.setQueryData(qk.wa, s)
      qc.setQueryData(qk.overview, (old: object | undefined) => (old ? { ...old, wa: s.status } : old))
    })
    socket.on('message:new', ({ contact, message }: { contact: Contact; message: Message }) => {
      upsertMessage(qc, contact.id, message, contact)
      refreshLists()
    })
    socket.on('message:update', ({ contactId, message }: { contactId: number; message: Message }) => {
      upsertMessage(qc, contactId, message)
    })
    socket.on('contact:update', ({ contact }: { contact: Contact }) => {
      if (!contact) return
      qc.setQueryData<ChatDetail>(qk.chat(contact.id), (old) => (old ? { ...old, contact } : old))
      refreshLists()
    })
    // Knowledge: status index berubah (indexing → indexed/error), sumber dihapus, dsb.
    let kTimer: ReturnType<typeof setTimeout> | null = null
    socket.on('knowledge:update', ({ id }: { id: number | null }) => {
      if (id) qc.invalidateQueries({ queryKey: qk.source(id) })
      if (kTimer) return
      kTimer = setTimeout(() => {
        kTimer = null
        qc.invalidateQueries({ queryKey: qk.knowledge })
      }, 300)
    })
    // Belajar: contoh, draf bayangan, panduan gaya, atau pengaturan berubah.
    socket.on('learning:update', () => {
      qc.invalidateQueries({ queryKey: ['learning'] })
    })
    socket.on('agent:mode', ({ mode }: { mode: string }) => {
      qc.setQueryData(qk.overview, (old: object | undefined) => (old ? { ...old, agentMode: mode } : old))
      qc.invalidateQueries({ queryKey: ['learning'] })
    })
    // Draf persetujuan dibuat/dikirim/ditolak/kedaluwarsa/didahului.
    socket.on('draft:update', ({ contactId }: { contactId: number }) => {
      if (contactId) qc.invalidateQueries({ queryKey: qk.chat(contactId) })
      qc.invalidateQueries({ queryKey: qk.overview })
      refreshLists()
    })
    socket.on('notification', ({ notification }: { notification?: AppNotification; unread: number }) => {
      qc.invalidateQueries({ queryKey: qk.notifications })
      if (!notification || !TOAST_TYPES.has(notification.type)) return
      const warn = ['ai_all_failed', 'wa_down', 'ai_primary_down', 'handover'].includes(notification.type)
      const open = notification.contact_id ? `/inbox/${notification.contact_id}` : notification.type === 'level_suggestion' ? '/agen' : null
      const opts = {
        description: notification.body?.slice(0, 140) || undefined,
        action: open ? { label: 'Buka', onClick: () => navRef.current(open) } : undefined,
      }
      if (warn) toast.warning(notification.title, opts)
      else toast.info(notification.title, opts)
    })
    // CAPI: event dibuat/terkirim/gagal → log, ringkasan, dan panel kontak.
    socket.on('capi:update', ({ contactId }: { id?: number; contactId?: number | null }) => {
      qc.invalidateQueries({ queryKey: ['capi'] })
      if (contactId) qc.invalidateQueries({ queryKey: qk.chat(contactId) })
    })
    socket.on('ai:health', (health: AiHealth) => {
      qc.setQueryData(qk.overview, (old: object | undefined) => (old ? { ...old, ai: health } : old))
      qc.invalidateQueries({ queryKey: qk.aiSettings })
    })

    return () => {
      if (timer) clearTimeout(timer)
      if (kTimer) clearTimeout(kTimer)
      socket.close()
    }
  }, [qc])

  return connected
}

/** Detak waktu (default tiap 30 dtk) agar label "menunggu X mnt" ikut berjalan. */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}
