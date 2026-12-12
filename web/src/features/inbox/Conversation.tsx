import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ArrowLeft, Check, Clock, FileText, Image as ImageIcon, Info, SendHorizontal } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from 'cn'
import { api } from '@/lib/api'
import { qk, useChat, useWa } from '@/lib/queries'
import { useNow } from '@/lib/realtime'
import {
  displayName, formatDay, formatDuration, formatPhone, formatTime, mediaLabel, SENDER_LABEL, waitLevel, waitMinutes, WAIT_CLASS,
} from '@/lib/format'
import type { ChatDetail, Contact, Message } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ContactAvatar } from './parts'
import { ContactInfo } from './ContactPanel'
import { DraftCard } from '@/features/approval/DraftCard'
import { AutoRating } from '@/features/approval/AutoRating'

/** "Agen", "Agen · disetujui Admin", "Agen · diedit Admin", "Admin (dari HP)", ... */
function senderLabel(m: Message) {
  if (m.sender === 'bot' && m.draft_status === 'disetujui') return 'Agen · disetujui Admin'
  if (m.sender === 'bot' && m.draft_status === 'diedit') return 'Agen · diedit Admin'
  if (m.sender === 'bot' && m.draft_status === 'otomatis') return 'Agen · otomatis'
  if (m.sender === 'bot' && m.ignored === 'hours') return 'Agen · di luar jam kerja'
  return SENDER_LABEL[m.sender]
}

function StatusMark({ m }: { m: Message }) {
  if (m.direction !== 'out' || m.sender === 'human_phone') return null
  if (m.status === 'pending') return <Clock className="inline size-3" aria-label="mengirim" />
  if (m.status === 'failed') return <AlertCircle className="inline size-3 text-destructive" aria-label="gagal" />
  return <Check className="inline size-3" aria-label="terkirim" />
}

function Bubble({ m }: { m: Message }) {
  const out = m.direction === 'out'
  const media = mediaLabel(m.type)
  const MediaIcon = m.type === 'documentMessage' ? FileText : ImageIcon
  const unsupported = !m.text && !media
  return (
    <div
      className={cn(
        'max-w-[85%] px-3.5 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap md:max-w-[72%]',
        out
          ? 'self-end rounded-[16px_16px_4px_16px] bg-accent'
          : 'self-start rounded-[16px_16px_16px_4px] border bg-card',
        m.status === 'failed' && 'ring-1 ring-destructive/40',
        m.ignored === 'spam' && 'border-dashed opacity-70',
      )}
    >
      {media && (
        <div className="mb-1.5 flex h-24 w-48 max-w-full flex-col items-center justify-center gap-1.5 rounded-[10px] bg-muted text-xs text-muted-foreground">
          <MediaIcon className="size-6" strokeWidth={1.6} aria-hidden />
          {media}
        </div>
      )}
      {m.text}
      {unsupported && <span className="text-muted-foreground italic">[{m.type || 'pesan'} tidak didukung]</span>}
      <div className={cn('mt-1 flex items-center gap-1 text-[11px] text-[#5E5E6E]', !out && 'text-muted-foreground')}>
        {out && <span>{senderLabel(m)} ·</span>}
        <span>{formatTime(m.ts)}</span>
        <StatusMark m={m} />
        {m.status === 'failed' && <span className="text-destructive">Gagal terkirim</span>}
        {m.ignored === 'spam' && (
          <span className="font-medium text-warn-fg" title="Melebihi limit pesan per menit, agen tidak memproses pesan ini">
            · Diabaikan (spam)
          </span>
        )}
      </div>
      {m.sender === 'bot' && m.draft_status === 'otomatis' && <AutoRating m={m} />}
    </div>
  )
}

function MessageList({ detail, onLoadOlder, loadingOlder, hasOlder }: {
  detail: ChatDetail
  onLoadOlder: () => void
  loadingOlder: boolean
  hasOlder: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const nearBottom = useRef(true)
  const lastId = detail.messages[detail.messages.length - 1]?.id
  const firstId = detail.messages[0]?.id
  const prevFirst = useRef(firstId)
  const prevHeight = useRef(0)

  // Tetap di bawah saat pesan baru masuk (jika admin memang sedang di bawah);
  // jaga posisi saat memuat pesan lama di atas.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (prevFirst.current !== firstId && prevHeight.current) {
      el.scrollTop += el.scrollHeight - prevHeight.current
    } else if (nearBottom.current) {
      el.scrollTop = el.scrollHeight
    }
    prevFirst.current = firstId
    prevHeight.current = el.scrollHeight
  }, [lastId, firstId])

  useEffect(() => {
    nearBottom.current = true
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [detail.contact.id])

  const items: React.ReactNode[] = []
  let lastDay = ''
  for (const m of detail.messages) {
    const day = new Date(m.ts * 1000).toDateString()
    if (day !== lastDay) {
      lastDay = day
      items.push(
        <div key={`d${m.id}`} className="my-1 self-center rounded-full bg-card px-3 py-1 text-[11px] text-muted-foreground shadow-xs">
          {formatDay(m.ts)}
        </div>,
      )
    }
    items.push(<Bubble key={m.id} m={m} />)
  }

  return (
    <div
      ref={ref}
      onScroll={(e) => {
        const el = e.currentTarget
        nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        prevHeight.current = el.scrollHeight
      }}
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-[#FAFAFC] px-4 py-4 md:px-5"
      aria-live="polite"
    >
      {hasOlder && (
        <Button variant="outline" size="sm" className="self-center bg-card" onClick={onLoadOlder} disabled={loadingOlder}>
          {loadingOlder ? 'Memuat…' : 'Muat pesan sebelumnya'}
        </Button>
      )}
      {detail.messages.length === 0 && <p className="m-auto text-sm text-muted-foreground">Belum ada pesan.</p>}
      {items}
    </div>
  )
}

function Composer({ contact }: { contact: Contact }) {
  const [text, setText] = useState('')
  const wa = useWa()
  const ref = useRef<HTMLTextAreaElement>(null)
  const ready = wa.data?.status === 'open'
  const send = useMutation({
    mutationFn: (body: string) => api(`/chats/${contact.id}/send`, { body: { text: body } }),
    onSuccess: () => setText(''),
    onError: (err) => toast.error((err as Error).message),
  })

  // Tinggi textarea mengikuti isi (maks ~6 baris).
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 150) + 'px'
  }, [text])

  function submit() {
    const body = text.trim()
    if (!body || send.isPending || !ready) return
    send.mutate(body)
  }
  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }

  return (
    <div className="border-t">
      {!ready && (
        <div className="flex items-center gap-2 bg-warn-bg px-4 py-2 text-xs text-warn-fg">
          <AlertCircle className="size-3.5" aria-hidden />
          WhatsApp belum terhubung. <Link to="/pengaturan" className="font-semibold underline">Hubungkan</Link>
        </div>
      )}
      <form
        className="flex items-end gap-2 px-3 py-2.5"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <textarea
          ref={ref}
          rows={1}
          aria-label="Balas manual"
          placeholder="Ketik balasan manual… (Enter kirim, Shift+Enter baris baru)"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          maxLength={4000}
          className="max-h-[150px] min-h-10 flex-1 resize-none bg-transparent px-1 py-2.5 text-sm outline-none placeholder:text-muted-foreground"
        />
        <Button type="submit" size="icon-lg" className="size-10 rounded-[10px]" disabled={!ready || !text.trim() || send.isPending} aria-label="Kirim balasan">
          <SendHorizontal />
        </Button>
      </form>
    </div>
  )
}

export function Conversation({ chatId, className }: { chatId: number; className?: string }) {
  const qc = useQueryClient()
  const chat = useChat(chatId)
  const now = useNow()
  const [infoOpen, setInfoOpen] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [hasOlder, setHasOlder] = useState(true)
  const contact = chat.data?.contact

  // Tandai sudah dibaca saat dibuka dan saat ada pesan masuk baru.
  const unread = contact?.unread ?? 0
  useEffect(() => {
    if (unread > 0) api(`/chats/${chatId}/read`, { body: {} }).catch(() => {})
  }, [chatId, unread])

  useEffect(() => {
    if (chat.data) setHasOlder(chat.data.messages.length < chat.data.messageCount)
  }, [chat.data])

  const status = useMutation({
    mutationFn: (s: 'agent' | 'human') => api<{ contact: Contact }>(`/chats/${chatId}/status`, { body: { status: s } }),
    onSuccess: ({ contact }) => {
      qc.setQueryData<ChatDetail>(qk.chat(chatId), (old) => (old ? { ...old, contact } : old))
      toast.success(contact.status === 'human' ? 'Chat diambil alih manusia' : 'Chat dikembalikan ke agen')
    },
    onError: (err) => toast.error((err as Error).message),
  })

  async function loadOlder() {
    const first = chat.data?.messages[0]
    if (!first) return
    setLoadingOlder(true)
    try {
      const older = await api<ChatDetail>(`/chats/${chatId}?before=${first.id}&limit=100`)
      qc.setQueryData<ChatDetail>(qk.chat(chatId), (old) =>
        old ? { ...old, messages: [...older.messages.filter((m) => !old.messages.some((o) => o.id === m.id)), ...old.messages] } : old,
      )
      if (older.messages.length === 0) setHasOlder(false)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setLoadingOlder(false)
    }
  }

  if (chat.isPending) {
    return (
      <section className={cn('flex flex-col gap-3 rounded-2xl border bg-card p-4', className)}>
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-16 w-2/3" />
        <Skeleton className="ml-auto h-16 w-2/3" />
      </section>
    )
  }
  if (chat.isError || !contact) {
    return (
      <section className={cn('grid place-items-center rounded-2xl border bg-card p-6 text-sm', className)}>
        <div className="text-center">
          <p className="text-destructive">{(chat.error as Error)?.message || 'Chat tidak ditemukan'}</p>
          <Link to="/inbox" className="mt-2 inline-block text-primary underline">Kembali ke inbox</Link>
        </div>
      </section>
    )
  }

  const wait = contact.last_direction === 'in' ? waitMinutes(contact.waiting_since, now) : null
  const isHuman = contact.status === 'human'

  return (
    <section aria-label="Percakapan" className={cn('flex min-h-0 min-w-0 flex-col overflow-hidden border-y bg-card md:rounded-2xl md:border', className)}>
      <div className="flex items-center gap-2 border-b px-3 py-3 md:px-4">
        <Link to="/inbox" className="grid size-9 place-items-center rounded-lg hover:bg-muted md:hidden" aria-label="Kembali ke daftar chat">
          <ArrowLeft className="size-5" />
        </Link>
        <ContactAvatar contact={contact} />
        <div className="mr-auto min-w-24 flex-1">
          <div className="truncate text-[15px] font-semibold">{displayName(contact)}</div>
          {wait !== null ? (
            <div className={cn('text-xs font-medium', WAIT_CLASS[waitLevel(wait)])}>{wait < 1 ? 'Baru saja menulis' : `Menunggu ${formatDuration(wait)}`}</div>
          ) : (
            <div className="text-xs text-muted-foreground">{formatPhone(contact.phone)}</div>
          )}
        </div>
        <Button
          variant="outline"
          className="h-9 shrink-0 px-3 font-semibold"
          disabled={status.isPending}
          onClick={() => status.mutate(isHuman ? 'agent' : 'human')}
        >
          {isHuman ? 'Kembalikan ke agen' : 'Ambil alih'}
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <span tabIndex={0} className="shrink-0 max-lg:hidden">
              <Button className="h-9 bg-foreground px-3 font-semibold text-background hover:bg-foreground/85" disabled>
                Tandai closing
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent>Tersedia di fase Atribusi iklan + CAPI (fase 8)</TooltipContent>
        </Tooltip>
        <Button variant="ghost" size="icon-lg" className="size-10 min-[1400px]:hidden" onClick={() => setInfoOpen(true)} aria-label="Info kontak">
          <Info />
        </Button>
      </div>

      <MessageList detail={chat.data} onLoadOlder={loadOlder} loadingOlder={loadingOlder} hasOlder={hasOlder} />
      {chat.data.draft && <DraftCard key={chat.data.draft.id} draft={chat.data.draft} contactId={contact.id} />}
      <Composer contact={contact} />

      <Sheet open={infoOpen} onOpenChange={setInfoOpen}>
        <SheetContent side="right" className="w-[320px] max-w-[90vw] p-5">
          <SheetHeader className="p-0">
            <SheetTitle>Info kontak</SheetTitle>
          </SheetHeader>
          <ContactInfo contact={contact} messageCount={chat.data.messageCount} />
        </SheetContent>
      </Sheet>
    </section>
  )
}
