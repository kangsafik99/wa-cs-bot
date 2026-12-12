// Tab "Contoh chat": pasangan pesan pelanggan → balasan CS manusia (bahan belajar agen).
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Search, Star, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from 'cn'
import { api } from '@/lib/api'
import { EXAMPLES_PAGE, useExamples } from '@/lib/queries'
import { displayName } from '@/lib/format'
import type { Example, ExampleFilter, ExampleSource } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Card } from '@/components/layout/Placeholder'
import { formatUpdated } from '@/features/knowledge/parts'

export const SOURCE_LABEL: Record<ExampleSource, string> = {
  live: 'Chat live',
  import: 'Import',
  edit: 'Draf diedit',
  correction: 'Koreksi',
}

const FILTERS: { key: ExampleFilter; label: string }[] = [
  { key: 'semua', label: 'Semua' },
  { key: 'unggulan', label: 'Unggulan' },
  { key: 'live', label: 'Chat live' },
  { key: 'import', label: 'Import' },
]

export function ExamplesTab({ onImport }: { onImport: () => void }) {
  const qc = useQueryClient()
  const [filter, setFilter] = useState<ExampleFilter>('semua')
  const [input, setInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [toDelete, setToDelete] = useState<Example | null>(null)
  const { data, isLoading, isFetching } = useExamples(filter, search, page)

  // Cari setelah berhenti mengetik sebentar.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(input.trim())
      setPage(0)
    }, 300)
    return () => clearTimeout(t)
  }, [input])

  const stats = data?.stats
  const total = data?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / EXAMPLES_PAGE))

  const toggleStar = async (e: Example) => {
    try {
      await api(`/learning/examples/${e.id}`, { method: 'PATCH', body: { starred: !e.starred } })
      qc.invalidateQueries({ queryKey: ['learning'] })
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  const remove = async () => {
    if (!toDelete) return
    try {
      await api(`/learning/examples/${toDelete.id}`, { method: 'DELETE' })
      toast.success('Contoh dihapus')
      qc.invalidateQueries({ queryKey: ['learning'] })
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setToDelete(null)
    }
  }

  const countFor = (k: ExampleFilter) =>
    !stats ? null : k === 'semua' ? stats.total : k === 'unggulan' ? stats.starred : stats.bySource[k as ExampleSource]

  return (
    <Card className="gap-0 p-0">
      <div className="flex flex-col gap-3 px-4 pt-4 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-[15px] font-semibold">Contoh chat</h2>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label="Cari contoh" placeholder="Cari pertanyaan atau jawaban" className="pl-8" value={input} onChange={(e) => setInput(e.target.value)} />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter contoh">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => {
                setFilter(f.key)
                setPage(0)
              }}
              className={cn(
                'inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors',
                filter === f.key ? 'border-primary bg-accent text-accent-foreground' : 'bg-card text-[#3A3A47] hover:bg-muted',
              )}
            >
              {f.key === 'unggulan' && <Star className="size-3.5" aria-hidden />}
              {f.label}
              {countFor(f.key) !== null && <span className="tabular-nums text-muted-foreground">{countFor(f.key)}</span>}
            </button>
          ))}
        </div>
        {!!stats?.excludedContacts && (
          <p className="text-xs text-muted-foreground">
            {stats.excludedContacts} kontak dikecualikan dari bahan belajar; contoh dari kontak itu disembunyikan.
          </p>
        )}
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-2 p-4 pt-0">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      ) : !data?.items.length ? (
        <div className="m-4 mt-0 flex flex-col items-start gap-2 rounded-xl border border-dashed p-5 text-sm">
          {search || filter !== 'semua' ? (
            <strong>Tidak ada contoh yang cocok.</strong>
          ) : (
            <>
              <strong>Belum ada contoh chat.</strong>
              <span className="text-muted-foreground">
                Contoh terbentuk otomatis setiap CS membalas pelanggan, dari dashboard maupun langsung dari HP. Untuk mulai lebih cepat, import file ekspor chat WhatsApp.
              </span>
              <Button size="sm" onClick={onImport}>
                <Upload /> Import ekspor chat
              </Button>
            </>
          )}
        </div>
      ) : (
        <ul className={cn('flex flex-col border-t border-[#F0F0F5]', isFetching && 'opacity-70')} aria-label="Daftar contoh">
          {data.items.map((e) => (
            <li key={e.id} className="flex gap-3 border-b border-[#F0F0F5] px-4 py-3 last:border-0">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-[13px]">
                <div className="flex gap-2">
                  <span className="w-[68px] shrink-0 pt-0.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Pelanggan</span>
                  <p className="min-w-0 whitespace-pre-line break-words text-[#3A3A47]">{e.question}</p>
                </div>
                <div className="flex gap-2">
                  <span className="w-[68px] shrink-0 pt-0.5 text-[11px] font-semibold tracking-wide text-accent-foreground uppercase">CS</span>
                  <p className="min-w-0 whitespace-pre-line break-words font-medium">{e.answer}</p>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-[76px] text-xs text-muted-foreground">
                  <span className="rounded-md bg-[#F1F1F5] px-1.5 py-0.5 font-medium text-[#3A3A47]">{SOURCE_LABEL[e.source]}</span>
                  {e.contact_id && <span>{displayName({ id: e.contact_id, name: e.contact_name, phone: e.contact_phone })}</span>}
                  <span>{formatUpdated(e.a_ts ?? e.created_at)}</span>
                </div>
              </div>
              <div className="flex shrink-0 flex-col gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn('size-9', e.starred && 'text-[#B45309]')}
                  aria-pressed={e.starred}
                  aria-label={e.starred ? 'Hapus dari unggulan' : 'Tandai sebagai contoh unggulan'}
                  title={e.starred ? 'Contoh unggulan (diprioritaskan)' : 'Tandai unggulan'}
                  onClick={() => toggleStar(e)}
                >
                  <Star className={cn(e.starred && 'fill-current')} />
                </Button>
                <Button variant="ghost" size="icon" className="size-9 text-muted-foreground hover:text-danger" aria-label="Hapus contoh" onClick={() => setToDelete(e)}>
                  <Trash2 />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {total > EXAMPLES_PAGE && (
        <div className="flex items-center justify-end gap-2 border-t border-[#F0F0F5] px-4 py-2.5 text-xs text-muted-foreground">
          <span className="mr-auto tabular-nums">
            {page * EXAMPLES_PAGE + 1}–{Math.min(total, (page + 1) * EXAMPLES_PAGE)} dari {total}
          </span>
          <Button variant="outline" size="icon" className="size-8" aria-label="Halaman sebelumnya" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon" className="size-8" aria-label="Halaman berikutnya" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
            <ChevronRight />
          </Button>
        </div>
      )}

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus contoh ini?</AlertDialogTitle>
            <AlertDialogDescription>Agen tidak akan memakai contoh ini lagi sebagai acuan gaya. Tindakan ini tidak bisa dibatalkan.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
