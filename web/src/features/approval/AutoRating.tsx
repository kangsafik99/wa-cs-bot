// Penilaian balasan yang dikirim agen sendiri (mode Otomatis): jempol atas / bawah.
// Jempol bawah boleh disertai jawaban koreksi; koreksi itu disimpan sebagai contoh baru.
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ThumbsDown, ThumbsUp } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from 'cn'
import { api } from '@/lib/api'
import { qk } from '@/lib/queries'
import type { Message } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export function AutoRating({ m }: { m: Message }) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [correction, setCorrection] = useState(m.draft_correction ?? '')
  const [busy, setBusy] = useState(false)
  const rating = m.draft_rating ?? null

  async function rate(next: 'up' | 'down' | null, fix = '') {
    if (!m.draft_id) return
    setBusy(true)
    try {
      const r = await api<{ exampleId: number | null }>(`/drafts/${m.draft_id}/rate`, { body: { rating: next, correction: fix } })
      await qc.invalidateQueries({ queryKey: qk.chat(m.contact_id) })
      qc.invalidateQueries({ queryKey: ['learning'] })
      if (next === 'down') toast.success(r.exampleId ? 'Dinilai buruk. Koreksi disimpan sebagai contoh.' : 'Balasan dinilai buruk')
      else if (next === 'up') toast.success('Balasan dinilai bagus')
      setOpen(false)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="mt-1.5 flex items-center gap-1">
        <button
          type="button"
          aria-label="Nilai bagus"
          aria-pressed={rating === 'up'}
          disabled={busy}
          onClick={() => rate(rating === 'up' ? null : 'up')}
          className={cn('rounded-md p-1 text-[#5E5E6E] hover:bg-card', rating === 'up' && 'bg-[#E8F6EE] text-[#15803D]')}
        >
          <ThumbsUp className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Nilai buruk"
          aria-pressed={rating === 'down'}
          disabled={busy}
          onClick={() => (rating === 'down' ? rate(null) : setOpen(true))}
          className={cn('rounded-md p-1 text-[#5E5E6E] hover:bg-card', rating === 'down' && 'bg-[#FDECEC] text-[#B42318]')}
        >
          <ThumbsDown className="size-3.5" />
        </button>
        {rating === 'down' && m.draft_correction && <span className="text-[11px] text-[#5E5E6E]">koreksi tersimpan</span>}
      </div>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Balasan agen kurang tepat?</DialogTitle>
            <DialogDescription>Tulis jawaban yang seharusnya (opsional). Koreksi disimpan sebagai contoh supaya agen belajar. Pesan yang sudah terkirim tidak berubah.</DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="Jawaban koreksi (opsional)"
            value={correction}
            onChange={(e) => setCorrection(e.target.value)}
            placeholder="Jawaban yang benar…"
            className="min-h-28"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Batal</Button>
            <Button onClick={() => rate('down', correction)} disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan penilaian'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
