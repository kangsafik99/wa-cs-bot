// Kartu draf agen di percakapan (mode Persetujuan): Kirim, Edit lalu kirim, Tolak.
// Draf menunggu tanpa batas waktu; tidak ada yang terkirim tanpa klik admin.
import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Loader2, Send } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from 'cn'
import { api } from '@/lib/api'
import { qk, useWa } from '@/lib/queries'
import { useNow } from '@/lib/realtime'
import { formatDuration, waitMinutes } from '@/lib/format'
import type { ApprovalDraft, ChatDetail } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

const fmtNum = (n: number) => n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function Chip({ children, tone = 'plain', title }: { children: React.ReactNode; tone?: 'plain' | 'warn' | 'bad'; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex max-w-full items-center truncate rounded-md border px-1.5 py-0.5 text-xs',
        tone === 'plain' && 'border-[#F1E2D2] bg-card',
        tone === 'warn' && 'border-[#F3C79B] bg-warn-bg font-medium text-warn-fg',
        tone === 'bad' && 'border-[#F5C2C0] bg-[#FDECEC] font-medium text-[#B42318]',
      )}
    >
      {children}
    </span>
  )
}

export function DraftCard({ draft, contactId }: { draft: ApprovalDraft; contactId: number }) {
  const qc = useQueryClient()
  const wa = useWa()
  const now = useNow()
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(draft.reply ?? '')
  const [busy, setBusy] = useState<'send' | 'reject' | null>(null)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [reason, setReason] = useState('')
  const editRef = useRef<HTMLTextAreaElement>(null)

  // Draf baru (pelanggan menulis lagi) → reset editor.
  useEffect(() => {
    setEditing(false)
    setText(draft.reply ?? '')
  }, [draft.id, draft.reply])
  useEffect(() => {
    if (editing) editRef.current?.focus()
  }, [editing])

  const waReady = wa.data?.status === 'open'
  const sending = busy === 'send' || draft.status === 'mengirim'
  const refresh = () => {
    qc.invalidateQueries({ queryKey: qk.chat(contactId) })
    qc.invalidateQueries({ queryKey: ['chats'] })
    qc.invalidateQueries({ queryKey: qk.queues })
    qc.invalidateQueries({ queryKey: qk.overview })
  }
  // Sembunyikan kartu segera setelah keputusan (event realtime menyusul).
  const clearDraft = () => qc.setQueryData<ChatDetail>(qk.chat(contactId), (old) => (old ? { ...old, draft: null } : old))

  async function send(body?: string) {
    setBusy('send')
    try {
      const r = await api<{ edited: boolean }>(`/drafts/${draft.id}/send`, { body: body === undefined ? {} : { text: body } })
      toast.success(r.edited ? 'Versi editan dikirim dan disimpan sebagai contoh' : 'Draf dikirim')
      clearDraft()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(null)
      refresh()
    }
  }

  async function reject() {
    setBusy('reject')
    try {
      await api(`/drafts/${draft.id}/reject`, { body: { reason } })
      toast.success('Draf ditolak. Balas manual jika perlu.')
      setRejectOpen(false)
      setReason('')
      clearDraft()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(null)
      refresh()
    }
  }

  if (draft.status === 'membuat') {
    return (
      <div className="mx-3 mb-3 flex items-center gap-2 rounded-[14px] border border-dashed px-3.5 py-3 text-[13px] text-muted-foreground md:mx-4" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden />
        Agen sedang menyiapkan draf balasan…
      </div>
    )
  }

  const waited = waitMinutes(draft.created_at, now) ?? 0
  const sources = [...new Set(draft.sources.map((s) => s.sourceTitle))]
  const edited = text.trim() !== (draft.reply ?? '').trim()

  return (
    <section aria-label="Draf agen menunggu persetujuan" className="mx-3 mb-3 flex flex-col gap-2.5 rounded-[14px] border border-[#F3C79B] bg-[#FFFAF4] px-3.5 py-3 md:mx-4">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <strong className="mr-1 text-[13px] text-[#9A3412]">Draf agen menunggu persetujuan</strong>
        {draft.confidence !== null && <Chip>Keyakinan {fmtNum(draft.confidence)}</Chip>}
        {sources.length > 0 && <Chip title={sources.join(', ')}>Sumber: {sources.slice(0, 2).join(', ')}{sources.length > 2 ? ` +${sources.length - 2}` : ''}</Chip>}
        {draft.grounded === false && <Chip tone="warn">Tidak berdasar knowledge</Chip>}
        {draft.needs_human && <Chip tone="warn">Perlu manusia</Chip>}
        {draft.sentiment === 'negatif' && <Chip tone="bad">Sentimen negatif</Chip>}
        <span className="ml-auto text-muted-foreground">
          {draft.telegram_at ? `Telegram terkirim · ` : ''}menunggu {formatDuration(waited)}
        </span>
      </div>

      {draft.guard_reason && <p className="text-xs text-warn-fg">Alasan masuk antrian: {draft.guard_reason}</p>}
      {draft.needs_human && draft.reason && <p className="text-xs text-warn-fg">Catatan agen: {draft.reason}</p>}

      {editing ? (
        <Textarea
          ref={editRef}
          aria-label="Edit draf"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={4000}
          className="max-h-60 min-h-24 bg-card text-sm leading-relaxed"
        />
      ) : (
        <p className="max-h-48 overflow-y-auto text-sm leading-relaxed break-words whitespace-pre-wrap">{draft.reply}</p>
      )}

      {draft.error && <p className="text-xs text-[#B42318]">{draft.error}</p>}

      <div className="flex flex-wrap items-center gap-2">
        {editing ? (
          <>
            <Button onClick={() => send(text)} disabled={!waReady || sending || !text.trim()}>
              {sending ? <Loader2 className="animate-spin" /> : <Send />}
              {sending ? 'Mengirim…' : edited ? 'Kirim versi ini' : 'Kirim'}
            </Button>
            <Button variant="outline" className="bg-card" onClick={() => { setEditing(false); setText(draft.reply ?? '') }} disabled={sending}>
              Batal
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => send()} disabled={!waReady || sending || busy !== null}>
              {sending && <Loader2 className="animate-spin" />}
              {sending ? 'Mengirim…' : 'Kirim'}
            </Button>
            <Button variant="outline" className="bg-card" onClick={() => setEditing(true)} disabled={sending || busy !== null}>
              Edit lalu kirim
            </Button>
            <Button variant="outline" className="bg-card text-[#B42318] hover:text-[#B42318]" onClick={() => setRejectOpen(true)} disabled={sending || busy !== null}>
              Tolak
            </Button>
          </>
        )}
        {!waReady && <span className="text-xs text-warn-fg">WhatsApp belum terhubung</span>}
        {draft.provider && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span tabIndex={0} className="ml-auto max-w-[45%] truncate text-[11px] text-muted-foreground">
                {draft.provider}
              </span>
            </TooltipTrigger>
            <TooltipContent>Dibuat oleh {draft.provider}{draft.model ? ` · ${draft.model}` : ''}</TooltipContent>
          </Tooltip>
        )}
      </div>

      <Dialog open={rejectOpen} onOpenChange={(o) => !busy && setRejectOpen(o)}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Tolak draf ini?</DialogTitle>
            <DialogDescription>Tidak ada yang dikirim ke pelanggan. Kamu bisa membalas manual setelahnya.</DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="Alasan menolak (opsional)"
            placeholder="Alasan (opsional), mis. harga tidak bisa nego"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            className="min-h-20"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)} disabled={busy !== null}>
              Batal
            </Button>
            <Button variant="destructive" onClick={reject} disabled={busy !== null}>
              {busy === 'reject' ? 'Menolak…' : 'Tolak draf'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
