// Pengaturan fase 7: limit & anti-spam (blokir/whitelist), hot lead, jam operasional.
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Card } from '@/components/layout/Placeholder'
import { qk, useHoursSettings, useLeadSettings, useLimitSettings } from '@/lib/queries'
import type { HoursSettings, LeadSettings, LimitSettings } from '@/lib/types'
import { KeywordInput, RuleSwitch, SaveRow, useForm } from './AgentRules'

function NumberField({ id, label, hint, value, min, max, onChange, suffix }: {
  id: string
  label: string
  hint?: string
  value: number
  min: number
  max: number
  onChange: (v: number) => void
  suffix?: string
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input id={id} type="number" min={min} max={max} className="h-9 w-24" value={value} onChange={(e) => onChange(Number(e.target.value))} />
        {suffix && <span className="text-sm text-muted-foreground">{suffix}</span>}
      </div>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  )
}

/** Daftar nomor, satu per baris. Server menormalkan (08xx → 628xx) saat disimpan. */
function PhoneList({ id, label, hint, value, onChange }: { id: string; label: string; hint: string; value: string[]; onChange: (v: string[]) => void }) {
  const count = value.filter((v) => v.trim()).length
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <Label htmlFor={id}>{label}</Label>
        <span className="text-xs text-muted-foreground">{count} nomor</span>
      </div>
      <Textarea
        id={id}
        rows={4}
        className="font-mono text-[13px]"
        placeholder={'0812xxxxxxx\n62813xxxxxxx'}
        value={value.join('\n')}
        onChange={(e) => onChange(e.target.value.split('\n'))}
      />
      <span className="text-xs text-muted-foreground">{hint}</span>
    </div>
  )
}

export function LimitsCard() {
  const { data } = useLimitSettings()
  const f = useForm<LimitSettings>(data?.settings, '/agent/limits', qk.limits, 'Limit & anti-spam disimpan')
  const l = f.form
  const set = <K extends keyof LimitSettings>(k: K, v: LimitSettings[K]) => f.setForm((s) => (s ? { ...s, [k]: v } : s))
  return (
    <Card
      id="limit"
      title="Limit & anti-spam"
      desc="Grup, status/broadcast, dan newsletter selalu diabaikan. Pesan yang melebihi limit per menit tetap tersimpan dan tampil di inbox, tetapi agen tidak memprosesnya."
    >
      {!l ? (
        <Skeleton className="h-48" />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-2">
            <NumberField id="l-min" label="Maks pesan per menit per nomor" value={l.perMinute} min={1} max={600} suffix="pesan" onChange={(v) => set('perMinute', v)} />
            <NumberField
              id="l-day"
              label="Maks balasan otomatis per nomor per hari"
              hint="Setelah lewat, draf masuk antrian persetujuan. 0 = tanpa balasan otomatis."
              value={l.autoPerDay}
              min={0}
              max={10000}
              suffix="balasan"
              onChange={(v) => set('autoPerDay', v)}
            />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <PhoneList id="l-block" label="Daftar blokir" hint="Pesan dari nomor ini dibuang dan tidak disimpan." value={l.blocklist} onChange={(v) => set('blocklist', v)} />
            <PhoneList id="l-white" label="Whitelist" hint="Nomor ini bebas dari kedua limit di atas. Nomor lain tetap dilayani." value={l.whitelist} onChange={(v) => set('whitelist', v)} />
          </div>
          <SaveRow dirty={f.dirty} busy={f.busy} onReset={f.reset} onSave={f.save} />
        </div>
      )}
    </Card>
  )
}

export function LeadsCard() {
  const { data } = useLeadSettings()
  const f = useForm<LeadSettings>(data?.settings, '/agent/leads', qk.leads, 'Pengaturan hot lead disimpan')
  const l = f.form
  const set = <K extends keyof LeadSettings>(k: K, v: LeadSettings[K]) => f.setForm((s) => (s ? { ...s, [k]: v } : s))
  return (
    <Card
      id="hot-lead"
      title="Deteksi hot lead"
      desc="Kontak ditandai hot lead jika pesannya mengandung kata kunci, atau skor minat beli dari AI mencapai ambang. Saat pertama ditandai, dashboard dan Telegram memberi tahu."
    >
      {!l ? (
        <Skeleton className="h-36" />
      ) : (
        <div className="flex flex-col gap-4">
          <RuleSwitch id="lead-on" label="Aktifkan deteksi hot lead" checked={l.enabled} onChange={(v) => set('enabled', v)} />
          <KeywordInput id="lead-kw" label="Kata kunci" hint="Dicocokkan sebagai kata utuh, tanpa beda huruf besar/kecil." value={l.keywords} onChange={(v) => set('keywords', v)} />
          <NumberField
            id="lead-score"
            label="Skor AI minimal"
            hint="Skor 0–100 dihitung saat agen membuat draf (semua mode, termasuk draf bayangan)."
            value={l.minScore}
            min={1}
            max={100}
            onChange={(v) => set('minScore', v)}
          />
          <SaveRow dirty={f.dirty} busy={f.busy} onReset={f.reset} onSave={f.save} />
        </div>
      )}
    </Card>
  )
}

const DAYS: [string, string][] = [
  ['1', 'Senin'],
  ['2', 'Selasa'],
  ['3', 'Rabu'],
  ['4', 'Kamis'],
  ['5', 'Jumat'],
  ['6', 'Sabtu'],
  ['0', 'Minggu'],
]

export function HoursCard() {
  const { data } = useHoursSettings()
  const f = useForm<HoursSettings>(data?.settings, '/agent/hours', qk.hours, 'Jam operasional disimpan')
  const h = f.form
  const set = <K extends keyof HoursSettings>(k: K, v: HoursSettings[K]) => f.setForm((s) => (s ? { ...s, [k]: v } : s))
  const setDay = (d: string, v: HoursSettings['days'][string]) => f.setForm((s) => (s ? { ...s, days: { ...s.days, [d]: v } } : s))
  return (
    <Card
      id="jam-operasional"
      title="Jam operasional"
      desc="Di luar jam kerja, pelanggan menerima pesan di bawah sekali per periode tutup. Agen tidak membuat draf atau membalas sampai jam buka, dan chat tetap di antrian Perlu dibalas."
      right={
        data?.settings.enabled ? (
          <Badge variant="outline" className={data.openNow ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}>
            {data.openNow ? 'Sedang buka' : 'Sedang tutup'}
          </Badge>
        ) : null
      }
    >
      {!h ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="flex flex-col gap-4">
          <RuleSwitch id="h-on" label="Aktifkan jam operasional" hint={`Zona waktu: ${h.timezone}`} checked={h.enabled} onChange={(v) => set('enabled', v)} />
          <div className="flex flex-col divide-y rounded-xl border">
            {DAYS.map(([d, name]) => {
              const v = h.days[d]
              return (
                <div key={d} className="flex flex-wrap items-center gap-3 px-3 py-2">
                  <Switch id={`h-day-${d}`} aria-label={`Buka hari ${name}`} checked={!!v} onCheckedChange={(on) => setDay(d, on ? { open: '08:00', close: '17:00' } : null)} />
                  <Label htmlFor={`h-day-${d}`} className="w-16">
                    {name}
                  </Label>
                  {v ? (
                    <div className="flex items-center gap-2">
                      <Input type="time" aria-label={`Jam buka ${name}`} className="h-8 w-32" value={v.open} onChange={(e) => setDay(d, { ...v, open: e.target.value })} />
                      <span className="text-sm text-muted-foreground">–</span>
                      <Input type="time" aria-label={`Jam tutup ${name}`} className="h-8 w-32" value={v.close} onChange={(e) => setDay(d, { ...v, close: e.target.value })} />
                      {v.close < v.open && <span className="text-xs text-muted-foreground">sampai hari berikutnya</span>}
                    </div>
                  ) : (
                    <span className="text-sm text-muted-foreground">Tutup</span>
                  )}
                </div>
              )
            })}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="h-msg">Pesan di luar jam kerja</Label>
            <Textarea id="h-msg" rows={3} value={h.message} onChange={(e) => set('message', e.target.value)} />
          </div>
          <SaveRow dirty={f.dirty} busy={f.busy} onReset={f.reset} onSave={f.save} />
        </div>
      )}
    </Card>
  )
}
