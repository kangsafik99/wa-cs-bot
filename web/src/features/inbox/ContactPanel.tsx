import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Copy, ExternalLink, X } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { qk } from '@/lib/queries'
import type { CapiStatus, ChatDetail, ContactCapi } from '@/lib/types'
import { cn } from 'cn'
import { displayName, formatDateTime, formatDay, formatPhone, formatRupiah, MODE_LABEL } from '@/lib/format'
import { useOverview } from '@/lib/queries'
import type { Contact } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ContactAvatar, SectionLabel, Tag } from './parts'
import { ClosingDialog } from './ClosingDialog'

export function ContactInfo({ contact, messageCount, capi }: { contact: Contact; messageCount: number; capi?: ContactCapi }) {
  const overview = useOverview()
  const mode = overview.data?.agentMode ?? 'belajar'
  return (
    <div className="flex h-full flex-col gap-4 text-[13px]">
      <div className="flex flex-col items-center gap-1.5 text-center">
        <ContactAvatar contact={contact} size={56} />
        <strong className="text-[15px]">{displayName(contact)}</strong>
        <span className="text-muted-foreground">{formatPhone(contact.phone) || 'Nomor belum diketahui'}</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-background p-2.5">
          <div className="text-xs text-muted-foreground">Skor lead</div>
          <div
            className={cn('text-lg font-bold', contact.lead_score == null && 'text-muted-foreground', !!contact.hot_lead && 'text-[#B42318]')}
            title={contact.lead_score == null ? 'Skor dari AI muncul setelah agen membuat draf untuk kontak ini' : 'Skor minat beli dari AI (0–100)'}
          >
            {contact.lead_score ?? '—'}
          </div>
        </div>
        <div className="rounded-xl bg-background p-2.5">
          <div className="text-xs text-muted-foreground">Pesan</div>
          <div className="text-lg font-bold">{messageCount}</div>
        </div>
      </div>
      <LeadSection contact={contact} />
      <SourceSection contact={contact} />
      <MetaEvents contact={contact} capi={capi} />
      <div className="flex flex-col gap-1.5">
        <SectionLabel>Status</SectionLabel>
        <div>
          Ditangani <strong>{contact.status === 'human' ? 'manusia' : 'agen'}</strong> · mode {MODE_LABEL[mode]}
        </div>
        {contact.status === 'human' && contact.status_reason && (
          <div className="text-[13px] text-muted-foreground">Alasan: {contact.status_reason}</div>
        )}
      </div>
      <LearningToggle contact={contact} />
    </div>
  )
}

/** Hot lead: tanda, alasan, dan tombol tandai/hapus tanda. */
function LeadSection({ contact }: { contact: Contact }) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const hot = !!contact.hot_lead
  const toggle = async () => {
    setBusy(true)
    try {
      const { contact: c } = await api<{ contact: Contact }>(`/chats/${contact.id}/lead`, { body: { hot: !hot } })
      qc.setQueryData<ChatDetail>(qk.chat(contact.id), (old) => (old ? { ...old, contact: c } : old))
      qc.invalidateQueries({ queryKey: ['chats'] })
      qc.invalidateQueries({ queryKey: qk.queues })
      toast.success(hot ? 'Tanda hot lead dihapus' : 'Kontak ditandai hot lead')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-1.5">
      <SectionLabel>Lead</SectionLabel>
      {hot ? (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Tag tone="hot">Hot lead</Tag>
            {contact.hot_lead_at && <span className="text-xs text-muted-foreground">sejak {formatDay(contact.hot_lead_at)}</span>}
          </div>
          {contact.lead_reason && <div className="text-muted-foreground">Alasan: {contact.lead_reason}</div>}
        </div>
      ) : (
        <div className="text-muted-foreground">Belum terdeteksi hot lead</div>
      )}
      <Button variant="outline" size="sm" className="self-start" onClick={toggle} disabled={busy}>
        {hot ? 'Hapus tanda hot lead' : 'Tandai hot lead'}
      </Button>
    </div>
  )
}

/** "Kecualikan dari bahan belajar": chat kontak ini tidak dijadikan contoh (contoh lamanya disembunyikan). */
function LearningToggle({ contact }: { contact: Contact }) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const excluded = !!contact.exclude_learning
  const toggle = async () => {
    setBusy(true)
    try {
      const { contact: c } = await api<{ contact: Contact }>(`/chats/${contact.id}/learning`, { body: { exclude: !excluded } })
      qc.setQueryData<ChatDetail>(qk.chat(contact.id), (old) => (old ? { ...old, contact: c } : old))
      qc.invalidateQueries({ queryKey: ['learning'] })
      toast.success(excluded ? 'Kontak diikutkan lagi sebagai bahan belajar' : 'Kontak dikecualikan dari bahan belajar')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-auto flex flex-col gap-1.5">
      {excluded && <p className="text-xs text-muted-foreground">Chat kontak ini tidak dipakai sebagai contoh belajar agen.</p>}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="outline" className="h-10 w-full font-medium text-[#5E5E6E]" aria-pressed={excluded} onClick={toggle} disabled={busy}>
            {excluded ? 'Ikutkan lagi sebagai bahan belajar' : 'Kecualikan dari bahan belajar'}
          </Button>
        </TooltipTrigger>
        <TooltipContent>Mis. kontak pribadi, teman, atau chat yang bukan contoh layanan yang baik</TooltipContent>
      </Tooltip>
    </div>
  )
}

export function ContactPanel({ contact, messageCount, capi, className }: { contact: Contact; messageCount: number; capi?: ContactCapi; className?: string }) {
  return (
    <aside aria-label="Info kontak" className={cn('w-[290px] shrink-0 overflow-y-auto rounded-2xl border bg-card p-[18px]', className)}>
      <ContactInfo contact={contact} messageCount={messageCount} capi={capi} />
    </aside>
  )
}

/** Sumber chat: iklan CTWA (headline, Click ID, ad/source ID, link) atau organik. */
function SourceSection({ contact }: { contact: Contact }) {
  const copy = (v: string) => navigator.clipboard?.writeText(v).then(() => toast.success('Disalin'), () => {})
  return (
    <div className="flex flex-col gap-1.5">
      <SectionLabel>Sumber</SectionLabel>
      {contact.source === 'ad' ? (
        <>
          <div className="flex items-center gap-2">
            <Tag tone="ad">Iklan CTWA</Tag>
            {contact.ctwa_clid ? (
              <span className="inline-flex items-center gap-1 font-medium text-[#15803D]">
                Click ID <Check className="size-3.5" aria-label="ada" />
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-muted-foreground" title="Tanpa Click ID, event dikirim memakai nomor HP yang di-hash">
                Click ID <X className="size-3.5" aria-label="tidak ada" />
              </span>
            )}
          </div>
          {contact.ad_headline && <div className="text-[#3A3A47]">“{contact.ad_headline}”</div>}
          {contact.ctwa_clid && (
            <button
              type="button"
              onClick={() => copy(contact.ctwa_clid!)}
              className="group flex items-center gap-1.5 rounded-lg bg-background px-2 py-1.5 text-left"
              title="Salin CTWA Click ID"
            >
              <span className="text-xs text-muted-foreground">CTWA Click ID</span>
              <code className="min-w-0 flex-1 truncate text-xs">{contact.ctwa_clid}</code>
              <Copy className="size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden />
            </button>
          )}
          {contact.ad_id && (
            <div className="text-xs text-muted-foreground">
              ID iklan/sumber: <code className="text-foreground">{contact.ad_id}</code>
            </div>
          )}
          {contact.ad_source_url && (
            <a href={contact.ad_source_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-xs text-primary underline">
              Buka iklan <ExternalLink className="size-3" aria-hidden />
            </a>
          )}
          {contact.ad_clicked_at && <div className="text-xs text-muted-foreground">Klik iklan terakhir {formatDateTime(contact.ad_clicked_at)}</div>}
        </>
      ) : (
        <div className="text-[#3A3A47]">Organik</div>
      )}
      <div className="text-xs text-muted-foreground">Pertama chat {formatDay(contact.first_seen_at)}</div>
    </div>
  )
}

const EV_STATUS: Record<CapiStatus, { label: string; cls: string }> = {
  sent: { label: 'Terkirim', cls: 'text-[#15803D] font-medium' },
  pending: { label: 'Antri', cls: 'text-warn-fg font-medium' },
  failed: { label: 'Gagal', cls: 'text-destructive font-medium' },
}

/** Event Meta (LeadSubmitted / Purchase), riwayat closing, dan tombol Tandai closing. */
function MetaEvents({ contact, capi }: { contact: Contact; capi?: ContactCapi }) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [closingOpen, setClosingOpen] = useState(false)
  const lead = capi?.lead
  const purchases = capi?.purchases ?? []
  const closings = capi?.closings ?? []
  const total = closings.reduce((a, c) => a + c.value, 0)

  const sendLead = async () => {
    setBusy(true)
    try {
      const r = await api<{ capi: ContactCapi }>(`/chats/${contact.id}/lead-event`, { body: {} })
      qc.setQueryData<ChatDetail>(qk.chat(contact.id), (old) => (old ? { ...old, capi: r.capi } : old))
      qc.invalidateQueries({ queryKey: ['capi'] })
      toast.success('LeadSubmitted masuk antrian kirim ke Meta')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const st = (s: CapiStatus, error?: string | null) => (
    <span className={EV_STATUS[s].cls} title={error || undefined}>{EV_STATUS[s].label}</span>
  )

  return (
    <div className="flex flex-col gap-1.5">
      <SectionLabel>Event Meta</SectionLabel>
      <div className="flex items-center justify-between gap-2">
        <span>LeadSubmitted</span>
        {lead ? st(lead.status, lead.error) : <span className="text-muted-foreground">Belum</span>}
      </div>
      {lead?.status === 'failed' && lead.error && <div className="text-xs text-destructive">{lead.error}</div>}
      {!lead && (
        <Button variant="outline" size="sm" className="self-start" onClick={sendLead} disabled={busy}>
          Kirim LeadSubmitted
        </Button>
      )}
      <div className="flex items-center justify-between gap-2">
        <span>Purchase</span>
        {purchases.length ? (
          <span className="flex items-center gap-1.5">
            {purchases.length > 1 && <span className="text-xs text-muted-foreground">{purchases.length}×</span>}
            {st(purchases[0].status, purchases[0].error)}
          </span>
        ) : (
          <span className="text-muted-foreground">Belum</span>
        )}
      </div>
      {closings.length > 0 && (
        <div className="flex flex-col gap-1 rounded-xl bg-background p-2.5">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{closings.length} closing</span>
            <span className="font-semibold text-foreground tabular-nums">{formatRupiah(total)}</span>
          </div>
          {closings.slice(0, 3).map((c) => (
            <div key={c.id} className="flex justify-between gap-2 text-xs" title={c.note || undefined}>
              <span className="truncate text-muted-foreground">{formatDateTime(c.created_at)}{c.note ? ` · ${c.note}` : ''}</span>
              <span className="shrink-0 tabular-nums">{formatRupiah(c.value)}</span>
            </div>
          ))}
        </div>
      )}
      <Button size="sm" className="self-start bg-foreground text-background hover:bg-foreground/85" onClick={() => setClosingOpen(true)}>
        Tandai closing
      </Button>
      <ClosingDialog contact={contact} open={closingOpen} onOpenChange={setClosingOpen} />
    </div>
  )
}
