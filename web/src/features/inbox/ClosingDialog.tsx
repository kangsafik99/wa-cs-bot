// Dialog "Tandai closing": nilai transaksi (IDR) + catatan. Purchase ke Meta hanya dikirim dari aksi admin ini.
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { qk } from '@/lib/queries'
import { formatRupiah } from '@/lib/format'
import type { CapiEvent, ChatDetail, Closing, Contact, ContactCapi } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/** "250000" → "250.000" untuk tampilan input. */
const groupDigits = (digits: string) => (digits ? Number(digits).toLocaleString('id-ID') : '')

export function ClosingDialog({ contact, open, onOpenChange }: { contact: Contact; open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient()
  const [digits, setDigits] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const value = Number(digits || 0)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!(value > 0)) return toast.error('Isi nilai transaksi lebih dari 0')
    setBusy(true)
    try {
      const r = await api<{ closing: Closing; event: CapiEvent | null; reason: string | null; contact: Contact; capi: ContactCapi }>(
        `/chats/${contact.id}/closing`,
        { body: { value, note } },
      )
      qc.setQueryData<ChatDetail>(qk.chat(contact.id), (old) => (old ? { ...old, contact: r.contact, capi: r.capi } : old))
      qc.invalidateQueries({ queryKey: ['chats'] })
      qc.invalidateQueries({ queryKey: qk.queues })
      qc.invalidateQueries({ queryKey: ['capi'] })
      toast.success(`Closing ${formatRupiah(value)} dicatat`, {
        description: r.event ? 'Event Purchase masuk antrian kirim ke Meta.' : `Purchase tidak dikirim: ${r.reason}`,
      })
      setDigits('')
      setNote('')
      onOpenChange(false)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Tandai closing</DialogTitle>
            <DialogDescription>
              Catat transaksi dengan {contact.name || 'kontak ini'}. Jika Conversions API aktif, event Purchase dikirim ke Meta. Closing bisa dicatat lebih dari sekali untuk transaksi berbeda.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="closing-value">Nilai transaksi</Label>
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">Rp</span>
              <Input
                id="closing-value"
                autoFocus
                inputMode="numeric"
                className="h-10 pl-9 tabular-nums"
                placeholder="250.000"
                value={groupDigits(digits)}
                onChange={(e) => setDigits(e.target.value.replace(/[^\d]/g, '').replace(/^0+/, '').slice(0, 11))}
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="closing-note">Catatan (opsional)</Label>
            <Textarea id="closing-note" rows={2} maxLength={300} placeholder="mis. 2 pcs ukuran L, transfer BCA" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Batal</Button>
            <Button type="submit" disabled={busy || !(value > 0)}>{busy ? 'Menyimpan…' : 'Simpan closing'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
