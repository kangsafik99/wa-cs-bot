import { cn } from 'cn'
import { useQueues } from '@/lib/queries'
import type { QueueKey } from '@/lib/types'
import { Dot } from '@/components/layout/AppShell'
import { SectionLabel } from './parts'

export const QUEUES: { key: QueueKey; label: string; hint?: string }[] = [
  { key: 'semua', label: 'Semua chat' },
  { key: 'perlu_dibalas', label: 'Perlu dibalas' },
  { key: 'draf', label: 'Draf menunggu', hint: 'Aktif di mode Persetujuan (fase 5)' },
  { key: 'human', label: 'Ditangani manusia' },
  { key: 'agent', label: 'Ditangani agen' },
  { key: 'selesai', label: 'Selesai' },
]

export const LABELS: { key: QueueKey; label: string; dot: string; hint?: string }[] = [
  { key: 'iklan', label: 'Dari Iklan', dot: 'bg-[#2563EB]' },
  { key: 'hot', label: 'Hot lead', dot: 'bg-danger', hint: 'Deteksi hot lead di fase 7' },
  { key: 'closing', label: 'Closing', dot: 'bg-ok', hint: 'Tandai closing di fase 8' },
]

export const QUEUE_TITLE: Record<QueueKey, string> = Object.fromEntries(
  [...QUEUES, ...LABELS].map((q) => [q.key, q.label]),
) as Record<QueueKey, string>

function Count({ k, n, active }: { k: QueueKey; n?: number; active: boolean }) {
  if (n === undefined) return null
  if (k === 'draf' && n > 0)
    return <span className="ml-auto rounded-md bg-warn-bg px-1.5 text-xs font-semibold text-warn-fg">{n}</span>
  return <span className={cn('ml-auto text-xs', active ? 'font-semibold' : 'text-muted-foreground')}>{n}</span>
}

/** Panel antrian (desktop). */
export function QueuePanel({ value, onChange }: { value: QueueKey; onChange: (k: QueueKey) => void }) {
  const { data } = useQueues()
  const item = (k: QueueKey, label: string, dot?: string, hint?: string) => {
    const active = value === k
    return (
      <button
        key={k}
        type="button"
        title={hint}
        aria-current={active ? 'true' : undefined}
        onClick={() => onChange(k)}
        className={cn(
          'flex min-h-9 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13px] text-[#3A3A47] hover:bg-[#F3F3F8]',
          active && 'bg-accent font-semibold text-accent-foreground hover:bg-accent',
        )}
      >
        {dot && <Dot className={dot} />}
        {label}
        <Count k={k} n={data?.[k]} active={active} />
      </button>
    )
  }
  return (
    <aside aria-label="Antrian" className="hidden w-[210px] shrink-0 flex-col gap-0.5 overflow-auto rounded-2xl border bg-card px-2.5 py-3.5 xl:flex">
      <SectionLabel className="px-2.5 pb-1.5">Antrian</SectionLabel>
      {QUEUES.map((q) => item(q.key, q.label, undefined, q.hint))}
      <SectionLabel className="px-2.5 pt-4 pb-1.5">Label</SectionLabel>
      {LABELS.map((q) => item(q.key, q.label, q.dot, q.hint))}
    </aside>
  )
}

/** Versi chip horizontal untuk layar < 1280 px. */
export function QueueChips({ value, onChange }: { value: QueueKey; onChange: (k: QueueKey) => void }) {
  const { data } = useQueues()
  return (
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-2 xl:hidden" role="tablist" aria-label="Antrian">
      {[...QUEUES, ...LABELS].map((q) => {
        const active = value === q.key
        return (
          <button
            key={q.key}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(q.key)}
            className={cn(
              'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border bg-card px-3 text-xs font-medium whitespace-nowrap text-[#3A3A47]',
              active && 'border-transparent bg-accent text-accent-foreground',
            )}
          >
            {q.label}
            {data?.[q.key] !== undefined && <span className="opacity-70">{data[q.key]}</span>}
          </button>
        )
      })}
    </div>
  )
}
