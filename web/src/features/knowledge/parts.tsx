// Komponen kecil halaman Knowledge.
import { cn } from 'cn'
import type { SourceStatus, SourceType } from '@/lib/types'

const TYPE_STYLE: Record<SourceType, [string, string]> = {
  text: ['Teks', 'bg-[#F1F1F5] text-[#3A3A47]'],
  faq: ['FAQ', 'bg-accent text-accent-foreground'],
  pdf: ['PDF', 'bg-[#FDECEC] text-[#B42318]'],
  docx: ['Word', 'bg-ad-bg text-ad-fg'],
  url: ['URL', 'bg-[#E8F6EE] text-[#15803D]'],
}

export function TypeBadge({ type }: { type: SourceType }) {
  const [label, cls] = TYPE_STYLE[type]
  return <span className={cn('inline-block rounded-md px-2 py-0.5 text-xs font-medium', cls)}>{label}</span>
}

export function StatusLabel({ status, type, enabled }: { status: SourceStatus; type?: SourceType; enabled?: boolean }) {
  if (enabled === false) return <span className="text-xs font-semibold text-muted-foreground">● Nonaktif</span>
  const map: Record<SourceStatus, [string, string]> = {
    pending: ['● Menunggu', 'text-muted-foreground'],
    indexing: [type === 'url' ? '● Mengambil…' : '● Meng-index…', 'text-warn-fg'],
    indexed: ['● Ter-index', 'text-[#15803D]'],
    error: ['● Gagal', 'text-danger'],
  }
  const [label, cls] = map[status]
  return <span className={cn('text-xs font-semibold whitespace-nowrap', cls, status === 'indexing' && 'animate-pulse')}>{label}</span>
}

const DAY = 86_400_000

/** "Hari ini", "Kemarin", atau tanggal singkat (1 Des). */
export function formatUpdated(ts: number) {
  const d = new Date(ts * 1000)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  if (d.getTime() >= today.getTime()) return 'Hari ini'
  if (d.getTime() >= today.getTime() - DAY) return 'Kemarin'
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{children}</div>
}

export const score = (n: number) => n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
