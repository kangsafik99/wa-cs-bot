import { useParams, useSearchParams } from 'react-router'
import { MessagesSquare } from 'lucide-react'
import { cn } from 'cn'
import { useChat } from '@/lib/queries'
import type { QueueKey } from '@/lib/types'
import { ChatList } from './ChatList'
import { ContactPanel } from './ContactPanel'
import { Conversation } from './Conversation'
import { LABELS, QUEUES, QueueChips, QueuePanel } from './QueuePanel'

const VALID = new Set<string>([...QUEUES, ...LABELS].map((q) => q.key))

export function InboxPage() {
  const { chatId } = useParams()
  const id = chatId ? Number(chatId) : null
  const [params, setParams] = useSearchParams()
  const q = params.get('q') || 'semua'
  const queue = (VALID.has(q) ? q : 'semua') as QueueKey
  const sort = params.get('sort') === 'terlama' ? 'terlama' : 'terbaru'
  const chat = useChat(id)

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) next.set(k, v)
    setParams(next, { replace: true })
  }
  const setQueue = (k: QueueKey) => update({ q: k, sort: k === 'perlu_dibalas' ? 'terlama' : sort })

  return (
    <div className="flex h-full min-h-0 gap-3 md:px-5 md:pb-5">
      <QueuePanel value={queue} onChange={setQueue} />
      <ChatList
        queue={queue}
        sort={sort}
        onSort={(s) => update({ sort: s })}
        activeId={id}
        className={cn('mx-3 min-w-0 flex-1 md:mx-0 md:w-[320px] md:flex-none', id !== null && 'max-md:hidden')}
        header={<div className="px-2"><QueueChips value={queue} onChange={setQueue} /></div>}
      />
      {id !== null ? (
        <>
          <Conversation key={id} chatId={id} className="min-w-0 flex-1" />
          {chat.data && <ContactPanel contact={chat.data.contact} messageCount={chat.data.messageCount} capi={chat.data.capi} className="hidden min-[1400px]:block" />}
        </>
      ) : (
        <div className="hidden flex-1 place-items-center rounded-2xl border bg-card md:grid">
          <div className="flex flex-col items-center gap-2 text-center text-sm text-muted-foreground">
            <MessagesSquare className="size-10 text-[#C9C9D6]" strokeWidth={1.4} aria-hidden />
            Pilih chat untuk melihat percakapan.
          </div>
        </div>
      )}
    </div>
  )
}
