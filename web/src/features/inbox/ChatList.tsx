import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { ArrowDownUp, Search } from 'lucide-react'
import { cn } from 'cn'
import { useChats } from '@/lib/queries'
import { useNow } from '@/lib/realtime'
import { displayName, formatDuration, formatListTime, mediaLabel, waitLevel, waitMinutes, WAIT_CLASS } from '@/lib/format'
import type { Contact, QueueKey } from '@/lib/types'
import { Skeleton } from '@/components/ui/skeleton'
import { ContactAvatar, Tag } from './parts'
import { QUEUE_TITLE } from './QueuePanel'

function ChatRow({ c, active, now }: { c: Contact; active: boolean; now: number }) {
  const wait = c.last_direction === 'in' ? waitMinutes(c.waiting_since, now) : null
  const level = waitLevel(wait)
  const preview = c.last_message || mediaLabel(null) || ''
  return (
    <Link
      to={`/inbox/${c.id}`}
      aria-current={active ? 'page' : undefined}
      className={cn('flex gap-2.5 rounded-xl px-3 py-2.5 hover:bg-background', active && 'bg-[#F4F3FE] hover:bg-[#F4F3FE]')}
    >
      <ContactAvatar contact={c} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2 text-sm">
          <strong className="truncate">{displayName(c)}</strong>
          {wait !== null ? (
            <span className={cn('shrink-0 text-xs', WAIT_CLASS[level])} title="Lama pelanggan menunggu balasan">
              {formatDuration(wait)}
            </span>
          ) : (
            <span className="shrink-0 text-xs text-muted-foreground">{formatListTime(c.last_message_at)}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className={cn('min-w-0 flex-1 truncate text-[13px] text-[#5E5E6E]', c.unread > 0 && 'font-medium text-foreground')}>
            {c.last_direction === 'out' && <span className="text-muted-foreground">Anda: </span>}
            {preview}
          </div>
          {c.unread > 0 && (
            <span className="shrink-0 rounded-full bg-primary px-1.5 text-[10px] leading-4 font-bold text-primary-foreground" aria-label={`${c.unread} belum dibaca`}>
              {c.unread}
            </span>
          )}
        </div>
        {(c.status === 'human' || c.source === 'ad' || !!c.pending_draft || !!c.hot_lead || !!c.closed_at) && (
          <div className="mt-1 flex flex-wrap gap-1">
            {!!c.pending_draft && <Tag tone="warn">Draf menunggu</Tag>}
            {!!c.hot_lead && <Tag tone="hot">Hot lead</Tag>}
            {c.status === 'human' && <Tag tone="human">Manusia</Tag>}
            {c.source === 'ad' && <Tag tone="ad">Iklan</Tag>}
            {!!c.closed_at && <Tag tone="ok">Closing</Tag>}
          </div>
        )}
      </div>
    </Link>
  )
}

export function ChatList({
  queue, sort, onSort, activeId, className, header,
}: {
  queue: QueueKey
  sort: 'terbaru' | 'terlama'
  onSort: (s: 'terbaru' | 'terlama') => void
  activeId: number | null
  className?: string
  header?: React.ReactNode
}) {
  const [input, setInput] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setSearch(input.trim()), 250)
    return () => clearTimeout(t)
  }, [input])
  const chats = useChats(queue, search, sort)
  const now = useNow()

  return (
    <section aria-label="Daftar chat" className={cn('flex min-h-0 flex-col rounded-2xl border bg-card px-2 py-3', className)}>
      {header}
      <div className="flex items-center justify-between gap-2 px-2 pb-2.5">
        <strong className="text-[15px]">
          {QUEUE_TITLE[queue]} <span className="font-medium text-muted-foreground">{chats.data?.length ?? ''}</span>
        </strong>
        <button
          type="button"
          onClick={() => onSort(sort === 'terlama' ? 'terbaru' : 'terlama')}
          className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-input bg-card px-2.5 text-[13px] font-medium hover:bg-muted"
          aria-label={`Urutkan: ${sort === 'terlama' ? 'menunggu terlama' : 'terbaru'}`}
        >
          <ArrowDownUp className="size-3.5" aria-hidden />
          {sort === 'terlama' ? 'Terlama' : 'Terbaru'}
        </button>
      </div>
      <label className="mx-2 mb-2 flex items-center gap-2 rounded-[10px] border bg-[#FAFAFC] px-3 py-2 text-[13px] text-muted-foreground focus-within:border-ring">
        <Search className="size-4" aria-hidden />
        <input
          aria-label="Cari chat"
          placeholder="Cari nama, nomor, atau pesan"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
        />
      </label>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {chats.isPending ? (
          <div className="flex flex-col gap-3 p-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex gap-2.5">
                <Skeleton className="size-9 rounded-full" />
                <div className="flex flex-1 flex-col gap-1.5">
                  <Skeleton className="h-3.5 w-2/3" />
                  <Skeleton className="h-3 w-full" />
                </div>
              </div>
            ))}
          </div>
        ) : chats.isError ? (
          <p className="p-4 text-sm text-destructive">Gagal memuat chat: {(chats.error as Error).message}</p>
        ) : chats.data.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            {search ? 'Tidak ada chat yang cocok.' : 'Belum ada chat di antrian ini.'}
          </p>
        ) : (
          chats.data.map((c) => <ChatRow key={c.id} c={c} active={c.id === activeId} now={now} />)
        )}
      </div>
    </section>
  )
}
