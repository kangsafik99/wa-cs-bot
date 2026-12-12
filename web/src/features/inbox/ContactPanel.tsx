import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, X } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { qk } from '@/lib/queries'
import type { ChatDetail } from '@/lib/types'
import { cn } from 'cn'
import { displayName, formatDay, formatPhone, MODE_LABEL } from '@/lib/format'
import { useOverview } from '@/lib/queries'
import type { Contact } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ContactAvatar, SectionLabel, Tag } from './parts'

export function ContactInfo({ contact, messageCount }: { contact: Contact; messageCount: number }) {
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
          <div className="text-lg font-bold text-muted-foreground" title="Skor lead dihitung mulai fase 7">—</div>
        </div>
        <div className="rounded-xl bg-background p-2.5">
          <div className="text-xs text-muted-foreground">Pesan</div>
          <div className="text-lg font-bold">{messageCount}</div>
        </div>
      </div>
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
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  Click ID <X className="size-3.5" aria-label="tidak ada" />
                </span>
              )}
            </div>
            {contact.ad_headline && <div className="text-[#3A3A47]">“{contact.ad_headline}”</div>}
          </>
        ) : (
          <div className="text-[#3A3A47]">Organik</div>
        )}
        <div className="text-xs text-muted-foreground">Pertama chat {formatDay(contact.first_seen_at)}</div>
      </div>
      <div className="flex flex-col gap-1.5">
        <SectionLabel>Event Meta</SectionLabel>
        <div className="flex justify-between">
          <span>LeadSubmitted</span>
          <span className="text-muted-foreground">Belum</span>
        </div>
        <div className="flex justify-between">
          <span>Purchase</span>
          <span className="text-muted-foreground">Belum</span>
        </div>
      </div>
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

export function ContactPanel({ contact, messageCount, className }: { contact: Contact; messageCount: number; className?: string }) {
  return (
    <aside aria-label="Info kontak" className={cn('w-[290px] shrink-0 overflow-y-auto rounded-2xl border bg-card p-[18px]', className)}>
      <ContactInfo contact={contact} messageCount={messageCount} />
    </aside>
  )
}
