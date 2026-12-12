// Analitik (fase 8): atribusi iklan vs organik (kontak, lead, closing, omzet) dan Log CAPI.
import { Fragment, useState } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ChevronDown, ChevronRight, RotateCw } from 'lucide-react'
import { cn } from 'cn'
import { api } from '@/lib/api'
import { useAttributionStats, useCapiEvents, useCapiSettings } from '@/lib/queries'
import { formatDateTime, formatPhone, formatRupiah } from '@/lib/format'
import type { CapiEvent, CapiStatus, SourceStats } from '@/lib/types'
import { Card, Page, StatTile } from '@/components/layout/Placeholder'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tag } from '@/features/inbox/parts'

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—')

function SourceRow({ label, s }: { label: string; s: SourceStats }) {
  return (
    <TableRow>
      <TableCell className="font-medium">{label}</TableCell>
      <TableCell className="text-right tabular-nums">{s.contacts}</TableCell>
      <TableCell className="text-right tabular-nums">{s.leads} <span className="text-xs text-muted-foreground">({pct(s.leads, s.contacts)})</span></TableCell>
      <TableCell className="text-right tabular-nums">{s.buyers} <span className="text-xs text-muted-foreground">({pct(s.buyers, s.contacts)})</span></TableCell>
      <TableCell className="text-right tabular-nums">{s.closings}</TableCell>
      <TableCell className="text-right font-semibold tabular-nums">{formatRupiah(s.revenue)}</TableCell>
    </TableRow>
  )
}

function Attribution() {
  const { data } = useAttributionStats()
  if (!data) return <Skeleton className="h-56 rounded-2xl" />
  const { ad, organic } = data
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Kontak dari iklan" value={ad.contacts} hint={`${pct(ad.contacts, ad.contacts + organic.contacts)} dari semua kontak`} />
        <StatTile label="Hot lead dari iklan" value={ad.leads} hint={`${pct(ad.leads, ad.contacts)} dari kontak iklan`} />
        <StatTile label="Closing dari iklan" value={ad.closings} hint={`${ad.buyers} pembeli`} />
        <StatTile label="Omzet dari iklan" value={<span className="text-xl">{formatRupiah(ad.revenue)}</span>} hint={`Organik ${formatRupiah(organic.revenue)}`} />
      </div>
      <Card title="Iklan vs organik" desc="Dihitung dari semua kontak. Closing dan omzet berasal dari tombol Tandai closing di chat.">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Sumber</TableHead>
                <TableHead className="text-right">Kontak</TableHead>
                <TableHead className="text-right">Hot lead</TableHead>
                <TableHead className="text-right">Pembeli</TableHead>
                <TableHead className="text-right">Closing</TableHead>
                <TableHead className="text-right">Omzet</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <SourceRow label="Iklan CTWA" s={ad} />
              <SourceRow label="Organik" s={organic} />
            </TableBody>
          </Table>
        </div>
      </Card>
    </>
  )
}

const STATUS: Record<CapiStatus, { label: string; tone: 'ok' | 'warn' | 'hot' }> = {
  sent: { label: 'Terkirim', tone: 'ok' },
  pending: { label: 'Antri', tone: 'warn' },
  failed: { label: 'Gagal', tone: 'hot' },
}

function EventDetail({ e }: { e: CapiEvent }) {
  return (
    <div className="grid gap-3 py-1 md:grid-cols-2">
      <div className="min-w-0">
        <div className="mb-1 text-xs font-semibold text-muted-foreground">Payload</div>
        <pre className="max-h-64 overflow-auto rounded-lg bg-background p-2.5 text-[11px] leading-relaxed whitespace-pre-wrap break-all">{JSON.stringify(e.payload, null, 2)}</pre>
      </div>
      <div className="min-w-0">
        <div className="mb-1 text-xs font-semibold text-muted-foreground">Respons Meta</div>
        <pre className="max-h-64 overflow-auto rounded-lg bg-background p-2.5 text-[11px] leading-relaxed whitespace-pre-wrap break-all">
          {e.response == null ? '—' : typeof e.response === 'string' ? e.response : JSON.stringify(e.response, null, 2)}
        </pre>
        <div className="mt-1.5 text-xs text-muted-foreground">
          event_id <code className="text-foreground">{e.event_id}</code> · percobaan {e.attempts}
          {e.status === 'pending' && e.next_attempt_at ? ` · dicoba lagi ${formatDateTime(e.next_attempt_at)}` : ''}
        </div>
      </div>
    </div>
  )
}

function CapiLog() {
  const qc = useQueryClient()
  const [status, setStatus] = useState<CapiStatus | 'semua'>('semua')
  const [open, setOpen] = useState<number | null>(null)
  const [busy, setBusy] = useState<number | 'test' | null>(null)
  const events = useCapiEvents(status)
  const settings = useCapiSettings()
  const stats = useAttributionStats()
  const rows = events.data ?? []
  const c = stats.data?.capi

  const resend = async (id: number) => {
    setBusy(id)
    try {
      const { event } = await api<{ event: CapiEvent }>(`/capi/events/${id}/resend`, { body: {} })
      if (event.status === 'sent') toast.success('Event terkirim')
      else toast.error(`Masih gagal: ${event.error || 'tidak diketahui'}`)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(null)
      qc.invalidateQueries({ queryKey: ['capi'] })
    }
  }

  const test = async () => {
    setBusy('test')
    try {
      const { event } = await api<{ event: CapiEvent }>('/capi/test', { body: {} })
      if (event.status === 'sent') toast.success('Test event diterima Meta. Cek Events Manager → Test events.')
      else toast.error(`Test event gagal: ${event.error || 'tidak diketahui'}`)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(null)
      qc.invalidateQueries({ queryKey: ['capi'] })
    }
  }

  const s = settings.data?.settings
  return (
    <Card
      id="log-capi"
      title="Log CAPI"
      desc={c ? `${c.sent} terkirim · ${c.pending} antri · ${c.failed} gagal. Event gagal sementara dicoba ulang otomatis (1 mnt, 5 mnt, 30 mnt, 2 jam).` : undefined}
      right={
        <Button variant="outline" size="sm" onClick={test} disabled={busy !== null} title="Kirim LeadSubmitted percobaan dengan test_event_code">
          {busy === 'test' ? 'Mengirim…' : 'Kirim test event'}
        </Button>
      }
    >
      {s && !s.ready && (
        <div className="rounded-xl border border-dashed px-3.5 py-2.5 text-[13px] text-muted-foreground">
          Conversions API belum aktif. Isi Dataset ID, access token, dan WABA ID di{' '}
          <Link to="/pengaturan#capi" className="text-primary underline">Pengaturan</Link>.
        </div>
      )}
      <Tabs value={status} onValueChange={(v) => setStatus(v as CapiStatus | 'semua')}>
        <TabsList>
          <TabsTrigger value="semua">Semua</TabsTrigger>
          <TabsTrigger value="sent">Terkirim</TabsTrigger>
          <TabsTrigger value="pending">Antri</TabsTrigger>
          <TabsTrigger value="failed">Gagal</TabsTrigger>
        </TabsList>
      </Tabs>
      {events.isLoading ? (
        <Skeleton className="h-40" />
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Belum ada event.</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" />
                <TableHead>Waktu</TableHead>
                <TableHead>Event</TableHead>
                <TableHead>Kontak</TableHead>
                <TableHead className="text-right">Nilai</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((e) => (
                <Fragment key={e.id}>
                  <TableRow className={cn(open === e.id && 'border-b-0')}>
                    <TableCell>
                      <button
                        type="button"
                        className="grid size-7 place-items-center rounded-md hover:bg-muted"
                        aria-label={open === e.id ? 'Tutup detail' : 'Lihat payload dan respons'}
                        aria-expanded={open === e.id}
                        onClick={() => setOpen(open === e.id ? null : e.id)}
                      >
                        {open === e.id ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                      </button>
                    </TableCell>
                    <TableCell className="text-xs whitespace-nowrap text-muted-foreground">{formatDateTime(e.created_at)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium">{e.event_name}</span>
                        {!!e.test && <Tag tone="neutral">Test</Tag>}
                      </div>
                    </TableCell>
                    <TableCell>
                      {e.contact_id ? (
                        <Link to={`/inbox/${e.contact_id}`} className="hover:underline">
                          {e.contact_name || formatPhone(e.contact_phone) || `#${e.contact_id}`}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">Nomor bisnis</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{e.value ? formatRupiah(e.value) : <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-0.5">
                        <Tag tone={STATUS[e.status].tone} className="self-start">{STATUS[e.status].label}</Tag>
                        {e.error && <span className="max-w-64 truncate text-xs text-destructive" title={e.error}>{e.error}</span>}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      {e.status === 'failed' && !e.test && (
                        <Button variant="outline" size="sm" onClick={() => resend(e.id)} disabled={busy !== null}>
                          <RotateCw /> {busy === e.id ? 'Mengirim…' : 'Kirim ulang'}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                  {open === e.id && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={7} className="whitespace-normal">
                        <EventDetail e={e} />
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Card>
  )
}

export function AnalyticsPage() {
  return (
    <Page>
      <Attribution />
      <CapiLog />
    </Page>
  )
}
