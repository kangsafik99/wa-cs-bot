// Halaman Kesiapan Agen (sesuai kanvas): tahap mode, saran naik level, statistik, draf bayangan, riwayat mode.
import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowUp, Info } from 'lucide-react'
import { cn } from 'cn'
import { useDrafts, useOverview, useReadiness } from '@/lib/queries'
import { displayName, formatListTime, MODE_LABEL } from '@/lib/format'
import type { AgentMode, DraftStatus, Readiness, ShadowDraft } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Card, Page } from '@/components/layout/Placeholder'

const num1 = (n: number) => n.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const num2 = (n: number) => n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fmtDateTime = (ts: number) => new Date(ts * 1000).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const STAGES: { mode: AgentMode; title: string; desc: string; phase?: string }[] = [
  { mode: 'belajar', title: '1 · Belajar', desc: 'Manusia menjawab semua chat, agen diam-diam membuat draf bayangan yang dinilai.' },
  { mode: 'persetujuan', title: '2 · Persetujuan', desc: 'Setiap draf menunggu Kirim, Edit, atau Tolak dari admin.', phase: 'fase 5' },
  { mode: 'otomatis', title: '3 · Otomatis', desc: 'Agen membalas sendiri, kecuali kena aturan pengecualian.', phase: 'fase 6' },
]

export function ReadinessPage() {
  const { data, isLoading } = useReadiness()
  const overview = useOverview()
  const aiConfigured = overview.data?.ai?.configured

  if (isLoading || !data) {
    return (
      <Page>
        <Skeleton className="h-44 rounded-2xl" />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      </Page>
    )
  }

  return (
    <Page>
      {aiConfigured === false && (
        <Notice>
          Draf bayangan butuh provider AI. Tambahkan API key di{' '}
          <Link to="/pengaturan#provider-ai" className="font-semibold underline">
            Pengaturan → Provider AI
          </Link>
          .
        </Notice>
      )}
      {data.mode === 'belajar' && !data.learning.shadowEnabled && (
        <Notice>
          Draf bayangan sedang dimatikan, jadi skor tidak bertambah.{' '}
          <Link to="/pengaturan#belajar" className="font-semibold underline">
            Nyalakan di Pengaturan
          </Link>
          .
        </Notice>
      )}
      <StagesCard data={data} />
      <StatTiles data={data} />
      <div className="flex flex-wrap items-start gap-4">
        <DraftsCard />
        <ModeLogCard data={data} />
      </div>
    </Page>
  )
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-2xl border bg-card px-4 py-3 text-[13px] text-[#3A3A47]">
      <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div>{children}</div>
    </div>
  )
}

function StagesCard({ data }: { data: Readiness }) {
  const idx = STAGES.findIndex((s) => s.mode === data.mode)
  const started = data.modeLog.find((l) => l.to_mode === data.mode)
  const t = data.thresholds
  const ex = data.examples.total
  const sh = data.shadow
  return (
    <Card className="gap-5">
      <div className="grid gap-3 sm:grid-cols-3">
        {STAGES.map((s, i) => (
          <div key={s.mode} className="flex flex-col gap-2">
            <div className={cn('h-1.5 rounded-full', i < idx ? 'bg-[#16A34A]' : i === idx ? 'bg-primary' : 'bg-[#E6E6EE]')} />
            <div className="flex items-center gap-2 text-sm">
              <strong className={cn(i > idx && 'text-[#5E5E6E]')}>{s.title}</strong>
              {i === idx && <span className="rounded-md bg-accent px-1.5 py-0.5 text-[11px] font-bold text-accent-foreground">AKTIF</span>}
              {i < idx && <span className="text-xs font-semibold text-[#15803D]">Selesai</span>}
              {i > idx && s.phase && <span className="text-xs text-muted-foreground">Dibangun di {s.phase}</span>}
            </div>
            <p className="text-[13px] leading-relaxed text-[#5E5E6E]">
              {s.desc}
              {i === idx && started && <> Sejak {fmtDateTime(started.created_at)}.</>}
            </p>
          </div>
        ))}
      </div>

      {data.mode === 'belajar' &&
        (data.suggestion ? (
          <div className="flex flex-wrap items-center gap-3.5 rounded-xl bg-[#F4F3FE] px-4 py-3.5">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-primary text-white">
              <ArrowUp className="size-[18px]" aria-hidden />
            </div>
            <div className="min-w-0 flex-[1_1_280px]">
              <div className="text-sm font-bold">Agen siap naik ke mode Persetujuan</div>
              <div className="mt-0.5 text-[13px] text-[#3A3A47]">
                {ex} contoh terkumpul dan rata-rata skor draf bayangan {num1(sh.avg ?? 0)} pada {sh.count} draf terakhir. Ambang kamu {t.minExamples} contoh dan skor {num1(t.minShadowScore)}.
              </div>
            </div>
            <Button disabled title="Mode Persetujuan dibangun di fase 5">
              Naikkan ke Persetujuan
            </Button>
            <span className="w-full text-xs text-muted-foreground">Tombol aktif setelah mode Persetujuan selesai dibangun (fase 5). Naik level selalu diputuskan admin.</span>
          </div>
        ) : (
          <div className="flex flex-col gap-3 rounded-xl bg-background px-4 py-3.5">
            <div className="text-sm font-semibold">Syarat naik ke mode Persetujuan</div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Progress label="Contoh terkumpul" value={ex} target={t.minExamples} text={`${ex} / ${t.minExamples}`} ok={data.belajar.examplesOk} />
              <Progress
                label={`Rata-rata skor bayangan (${t.shadowWindow} draf terakhir)`}
                value={sh.count >= t.shadowWindow ? (sh.avg ?? 0) : 0}
                target={t.minShadowScore}
                text={sh.avg === null ? `belum ada draf dinilai` : `${num1(sh.avg)} dari ${sh.count}/${t.shadowWindow} draf · target ${num1(t.minShadowScore)}`}
                ok={data.belajar.shadowOk}
                partial={sh.count < t.shadowWindow ? sh.count / t.shadowWindow : undefined}
              />
            </div>
          </div>
        ))}
    </Card>
  )
}

function Progress({ label, value, target, text, ok, partial }: { label: string; value: number; target: number; text: string; ok: boolean; partial?: number }) {
  const pct = Math.round(Math.min(1, partial ?? value / target) * 100)
  return (
    <div className="flex flex-col gap-1.5 text-[13px]">
      <div className="flex items-center justify-between gap-2">
        <span>{label}</span>
        <span className={cn('text-xs font-semibold', ok ? 'text-[#15803D]' : 'text-muted-foreground')}>{ok ? 'Tercapai' : `${pct}%`}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-accent" role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={cn('h-full rounded-full', ok ? 'bg-[#16A34A]' : 'bg-primary')} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-muted-foreground">{text}</span>
    </div>
  )
}

function Tile({ label, value, hint, children }: { label: string; value: React.ReactNode; hint?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1.5 text-[26px] leading-tight font-bold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
      {children}
    </div>
  )
}

function StatTiles({ data }: { data: Readiness }) {
  const sh = data.shadow
  const c = sh.statusCounts
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Tile label="Contoh terkumpul" value={data.examples.total.toLocaleString('id-ID')} hint={`${data.examples.bySource.live} chat live · ${data.examples.bySource.import} import`} />
      <Tile
        label="Skor draf bayangan"
        value={
          sh.avg === null ? (
            '—'
          ) : (
            <>
              {num1(sh.avg)}
              <span className="text-[15px] font-medium text-muted-foreground"> / 5</span>
            </>
          )
        }
        hint={sh.avg === null ? 'belum ada draf dinilai' : `isi ${num1(sh.avgContent ?? 0)} · gaya ${num1(sh.avgStyle ?? 0)} · ${sh.count} terakhir`}
      />
      <Tile label="Disetujui tanpa edit" value="—" hint="dihitung di mode Persetujuan" />
      <Tile
        label="Draf bayangan"
        value={((c.dinilai ?? 0) + (c.menunggu ?? 0) + (c.kedaluwarsa ?? 0) + (c.gagal ?? 0) + (c.membuat ?? 0)).toLocaleString('id-ID')}
        hint={`${c.dinilai ?? 0} dinilai · ${c.menunggu ?? 0} menunggu balasan · ${c.gagal ?? 0} gagal`}
      />
    </div>
  )
}

const STATUS: Record<DraftStatus, [string, string]> = {
  membuat: ['Membuat…', 'bg-[#F1F1F5] text-[#3A3A47]'],
  menunggu: ['Menunggu balasan CS', 'bg-accent text-accent-foreground'],
  dinilai: ['Dinilai', 'bg-[#E8F6EE] text-[#15803D]'],
  kedaluwarsa: ['Kedaluwarsa', 'bg-[#F1F1F5] text-[#5E5E6E]'],
  gagal: ['Gagal', 'bg-[#FDECEC] text-[#B42318]'],
}

function ScoreBadge({ d }: { d: ShadowDraft }) {
  if (d.status === 'dinilai' && d.score !== null) {
    const good = d.score >= 4
    const bad = d.score < 3
    return (
      <span
        className={cn(
          'rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap',
          good ? 'bg-[#E8F6EE] text-[#15803D]' : bad ? 'bg-[#FDECEC] text-[#B42318]' : 'bg-warn-bg text-warn-fg',
        )}
      >
        Skor {num1(d.score)}
      </span>
    )
  }
  const [label, cls] = STATUS[d.status]
  return <span className={cn('rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap', cls)}>{label}</span>
}

function DraftsCard() {
  const { data, isLoading } = useDrafts(null, 20)
  const [open, setOpen] = useState<ShadowDraft | null>(null)
  return (
    <Card className="min-w-0 flex-[2_1_520px] gap-0 overflow-hidden p-0">
      <div className="px-4 pt-4 pb-2">
        <h2 className="text-[15px] font-semibold">Draf bayangan terakhir</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">Tidak pernah dikirim ke pelanggan. Dibandingkan dengan balasan CS setelah CS membalas.</p>
      </div>
      {isLoading ? (
        <div className="flex flex-col gap-2 p-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-10" />
          ))}
        </div>
      ) : !data?.length ? (
        <div className="m-4 rounded-xl border border-dashed p-5 text-[13px] text-muted-foreground">
          Belum ada draf bayangan. Draf dibuat otomatis untuk setiap pesan pelanggan baru di mode Belajar.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] sm:min-w-[560px]">
            <thead>
              <tr className="border-b border-[#F0F0F5] text-left text-xs text-muted-foreground">
                <th scope="col" className="hidden px-4 py-2.5 font-semibold sm:table-cell">Waktu</th>
                <th scope="col" className="px-4 py-2.5 font-semibold">Pelanggan</th>
                <th scope="col" className="px-4 py-2.5 font-semibold sm:w-[40%]">Pertanyaan</th>
                <th scope="col" className="hidden px-4 py-2.5 font-semibold sm:table-cell">Keyakinan</th>
                <th scope="col" className="px-4 py-2.5 font-semibold">Hasil</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr
                  key={d.id}
                  tabIndex={0}
                  aria-label={`Detail draf untuk ${displayName({ id: d.contact_id, name: d.contact_name, phone: d.contact_phone })}`}
                  className="cursor-pointer border-b border-[#F0F0F5] last:border-0 hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
                  onClick={() => setOpen(d)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setOpen(d))}
                >
                  <td className="hidden px-4 py-2.5 whitespace-nowrap text-muted-foreground sm:table-cell">{formatListTime(d.created_at)}</td>
                  <td className="max-w-[140px] truncate px-4 py-2.5">{displayName({ id: d.contact_id, name: d.contact_name, phone: d.contact_phone })}</td>
                  <td className="px-4 py-2.5 sm:max-w-0">
                    <span className="line-clamp-2 sm:block sm:truncate">{d.question}</span>
                  </td>
                  <td className="hidden px-4 py-2.5 tabular-nums sm:table-cell">{d.confidence === null ? '—' : num2(d.confidence)}</td>
                  <td className="px-4 py-2.5">
                    <ScoreBadge d={d} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <DraftDialog draft={open} onClose={() => setOpen(null)} />
    </Card>
  )
}

function Bubble({ who, children, tone }: { who: string; children: React.ReactNode; tone: 'in' | 'agent' | 'human' }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{who}</span>
      <div
        className={cn(
          'rounded-xl px-3 py-2 text-[13px] whitespace-pre-line break-words',
          tone === 'in' && 'bg-background',
          tone === 'agent' && 'border border-dashed border-primary/50 bg-accent/40',
          tone === 'human' && 'bg-[#E8F6EE]',
        )}
      >
        {children}
      </div>
    </div>
  )
}

function DraftDialog({ draft: d, onClose }: { draft: ShadowDraft | null; onClose: () => void }) {
  return (
    <Dialog open={!!d} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>Draf bayangan</DialogTitle>
          <DialogDescription>
            {d && `${displayName({ id: d.contact_id, name: d.contact_name, phone: d.contact_phone })} · ${fmtDateTime(d.created_at)}`}
          </DialogDescription>
        </DialogHeader>
        {d && (
          <div className="flex flex-col gap-3">
            <Bubble who="Pelanggan" tone="in">
              {d.question}
            </Bubble>
            <Bubble who={`Draf agen${d.provider ? ` · ${d.provider}${d.model ? ` · ${d.model}` : ''}` : ''} (tidak dikirim)`} tone="agent">
              {d.reply || <span className="text-muted-foreground">{d.status === 'membuat' ? 'Sedang dibuat…' : 'Tidak ada draf.'}</span>}
            </Bubble>
            {d.reply && (
              <div className="flex flex-wrap gap-1.5 text-xs">
                {d.confidence !== null && <span className="rounded-md bg-[#F1F1F5] px-2 py-0.5">Keyakinan {num2(d.confidence)}</span>}
                {d.grounded !== null && (
                  <span className={cn('rounded-md px-2 py-0.5', d.grounded ? 'bg-[#E8F6EE] text-[#15803D]' : 'bg-warn-bg text-warn-fg')}>
                    {d.grounded ? 'Berdasar knowledge' : 'Tidak berdasar knowledge'}
                  </span>
                )}
                {d.needs_human && <span className="rounded-md bg-warn-bg px-2 py-0.5 text-warn-fg">Perlu manusia</span>}
              </div>
            )}
            <Bubble who="Balasan CS" tone="human">
              {d.human_reply || <span className="text-muted-foreground">Belum dibalas.</span>}
            </Bubble>
            {d.status === 'dinilai' && d.score !== null && (
              <div className="grid grid-cols-3 gap-2 rounded-xl border p-3 text-center text-[13px]">
                <div>
                  <div className="text-xs text-muted-foreground">Isi / fakta</div>
                  <div className="text-lg font-bold">{d.score_content}/5</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Gaya</div>
                  <div className="text-lg font-bold">{d.score_style}/5</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Cosine</div>
                  <div className="text-lg font-bold">{d.score_cosine === null ? '—' : num2(d.score_cosine)}</div>
                </div>
                {d.score_notes && <p className="col-span-3 text-left text-xs text-[#3A3A47]">{d.score_notes}</p>}
              </div>
            )}
            {d.error && <p className="rounded-lg bg-[#FDECEC] px-3 py-2 text-xs text-[#B42318]">{d.error}</p>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function ModeLogCard({ data }: { data: Readiness }) {
  const t = data.thresholds
  return (
    <Card className="min-w-0 flex-[1_1_280px] gap-3.5 text-[13px]" title="Riwayat mode">
      {data.modeLog.length ? (
        <ul className="flex flex-col gap-3">
          {data.modeLog.map((l, i) => (
            <li key={l.id} className="flex gap-2.5">
              <span className={cn('mt-1 size-2.5 shrink-0 rounded-full', i === 0 ? 'bg-primary' : 'bg-[#C9C9D6]')} aria-hidden />
              <div>
                <strong>{l.from_mode ? `${MODE_LABEL[l.from_mode]} → ${MODE_LABEL[l.to_mode]}` : `Mode ${MODE_LABEL[l.to_mode]} dimulai`}</strong>
                <div className="text-muted-foreground">
                  {fmtDateTime(l.created_at)} · oleh {l.actor === 'sistem' ? 'Sistem' : 'Admin'}
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">Belum ada perubahan mode.</p>
      )}
      <div className="flex flex-col gap-2 border-t border-[#F0F0F5] pt-3.5">
        <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Ambang naik level</div>
        <div className="flex justify-between gap-2">
          <span>Belajar → Persetujuan</span>
          <span className="text-right text-[#3A3A47]">
            {t.minExamples} contoh · skor ≥ {num1(t.minShadowScore)}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span>Persetujuan → Otomatis</span>
          <span className="text-right text-[#3A3A47]">
            ≥ {t.minApprovalRate}% dari {t.approvalWindow} draf
          </span>
        </div>
      </div>
      <Button variant="outline" asChild>
        <Link to="/pengaturan#belajar">Atur mode & ambang</Link>
      </Button>
    </Card>
  )
}
