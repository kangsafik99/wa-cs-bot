// Kartu "Meta Conversions API": Dataset ID, access token (tersamar), Page ID, WABA ID, versi Graph API,
// test_event_code, toggle aktif / chat organik / LeadSubmitted otomatis, dan tombol "Kirim test event".
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangle, FlaskConical } from 'lucide-react'
import { api } from '@/lib/api'
import { qk, useCapiSettings } from '@/lib/queries'
import type { CapiEvent, CapiSettings } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { Card } from '@/components/layout/Placeholder'

type Form = Pick<CapiSettings, 'enabled' | 'datasetId' | 'pageId' | 'wabaId' | 'graphVersion' | 'testEventCode' | 'includeOrganic' | 'leadMode'>
const pick = (s: CapiSettings): Form => ({
  enabled: s.enabled,
  datasetId: s.datasetId,
  pageId: s.pageId,
  wabaId: s.wabaId,
  graphVersion: s.graphVersion,
  testEventCode: s.testEventCode,
  includeOrganic: s.includeOrganic,
  leadMode: s.leadMode,
})

function Field({ id, label, hint, children }: { id: string; label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  )
}

function SwitchRow({ id, label, desc, checked, onChange }: { id: string; label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5">
      <div>
        <Label htmlFor={id} className="text-sm">{label}</Label>
        {desc && <p className="mt-0.5 text-xs text-muted-foreground">{desc}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

export function CapiSettingsCard() {
  const qc = useQueryClient()
  const { data, isLoading } = useCapiSettings()
  const [form, setForm] = useState<Form | null>(null)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState<'' | 'save' | 'test'>('')

  useEffect(() => {
    if (data && !form) setForm(pick(data.settings))
  }, [data, form])

  if (isLoading || !data || !form) {
    return (
      <Card id="capi" title="Meta Conversions API">
        <Skeleton className="h-48" />
      </Card>
    )
  }

  const s = data.settings
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f))
  const dirty = token.trim() !== '' || JSON.stringify(form) !== JSON.stringify(pick(s))

  async function save(extra: Partial<Form> & { clearToken?: boolean } = {}) {
    setBusy('save')
    try {
      const body = { ...form, ...extra, ...(token.trim() ? { accessToken: token.trim() } : {}) }
      const r = await api<{ settings: CapiSettings }>('/capi/settings', { method: 'PUT', body })
      qc.setQueryData(qk.capiSettings, { settings: r.settings })
      setForm(pick(r.settings))
      setToken('')
      toast.success('Pengaturan Conversions API disimpan')
      return true
    } catch (err) {
      toast.error((err as Error).message)
      return false
    } finally {
      setBusy('')
    }
  }

  async function test() {
    // Simpan dulu bila ada perubahan, supaya test event memakai nilai di form.
    if (dirty && !(await save())) return
    setBusy('test')
    try {
      const { event } = await api<{ event: CapiEvent }>('/capi/test', { body: {} })
      qc.invalidateQueries({ queryKey: ['capi'] })
      if (event.status === 'sent') toast.success('Test event diterima Meta. Cek Events Manager → Test events.')
      else toast.error(`Test event gagal: ${event.error || 'tidak diketahui'}`)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  const status = s.ready
    ? s.testEventCode
      ? { text: 'Aktif · mode test', cls: 'bg-amber-50 text-amber-700', dot: 'bg-amber-500' }
      : { text: 'Aktif', cls: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' }
    : s.enabled
      ? { text: 'Belum lengkap', cls: 'bg-amber-50 text-amber-700', dot: 'bg-amber-500' }
      : { text: 'Nonaktif', cls: 'bg-muted text-muted-foreground', dot: 'bg-muted-foreground' }

  const numeric = (v: string) => v.replace(/[^\d]/g, '')

  return (
    <Card
      id="capi"
      title="Meta Conversions API"
      desc="Kirim event LeadSubmitted dan Purchase dari chat iklan Click-to-WhatsApp ke Meta, supaya iklan bisa dioptimalkan ke pembeli. Error dari Meta tidak mengganggu bot."
      right={
        <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${status.cls}`}>
          <span className={`size-1.5 rounded-full ${status.dot}`} />
          {status.text}
        </span>
      }
    >
      <SwitchRow id="capi-enabled" label="Kirim event ke Meta" checked={form.enabled} onChange={(v) => set('enabled', v)} />

      <div className="grid gap-3 md:grid-cols-2">
        <Field id="capi-dataset" label="Dataset ID" hint="Events Manager → Data sources → dataset yang terhubung ke WhatsApp.">
          <Input id="capi-dataset" className="h-10" inputMode="numeric" value={form.datasetId} placeholder="mis. 1234567890123456" onChange={(e) => set('datasetId', numeric(e.target.value))} />
        </Field>
        <Field id="capi-token" label="Access token" hint="Disimpan di database, tidak pernah ditampilkan utuh.">
          <Input
            id="capi-token"
            type="password"
            autoComplete="off"
            className="h-10"
            value={token}
            placeholder={s.hasToken ? `${s.tokenMasked} (kosongkan agar tetap)` : 'EAAB…'}
            onChange={(e) => setToken(e.target.value)}
          />
        </Field>
        <Field id="capi-waba" label="WhatsApp Business Account ID" hint="Dari WhatsApp Manager / Business Settings. Dipakai di user_data setiap event.">
          <Input id="capi-waba" className="h-10" inputMode="numeric" value={form.wabaId} placeholder="mis. 102938475610293" onChange={(e) => set('wabaId', numeric(e.target.value))} />
        </Field>
        <Field id="capi-page" label="Facebook Page ID" hint="Halaman yang menjalankan iklan Click-to-WhatsApp. Disertakan untuk chat tanpa Click ID.">
          <Input id="capi-page" className="h-10" inputMode="numeric" value={form.pageId} placeholder="mis. 109876543210987" onChange={(e) => set('pageId', numeric(e.target.value))} />
        </Field>
        <Field id="capi-version" label="Versi Graph API" hint="Default v27.0 (terbaru per Des 2026).">
          <Input id="capi-version" className="h-10" value={form.graphVersion} placeholder="v27.0" onChange={(e) => set('graphVersion', e.target.value.trim())} />
        </Field>
        <Field id="capi-test" label="test_event_code (opsional)" hint="Dari Events Manager → Test events. Kosongkan setelah selesai menguji.">
          <Input id="capi-test" className="h-10" value={form.testEventCode} placeholder="mis. TEST12345" onChange={(e) => set('testEventCode', e.target.value.trim())} />
        </Field>
      </div>

      {form.testEventCode && (
        <div className="flex items-start gap-2 rounded-xl border border-[#F3C79B] bg-[#FFFAF4] px-3.5 py-2.5 text-[13px] text-warn-fg">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>Selama test_event_code terisi, <strong>semua</strong> event (termasuk dari chat asli) dikirim sebagai test event dan tidak dihitung untuk optimasi iklan.</span>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <SwitchRow
          id="capi-organic"
          label="Kirim juga untuk chat organik"
          desc="Default: hanya chat dari iklan. Chat organik dikirim memakai nomor HP yang di-hash."
          checked={form.includeOrganic}
          onChange={(v) => set('includeOrganic', v)}
        />
        <SwitchRow
          id="capi-lead"
          label="LeadSubmitted otomatis"
          desc={form.leadMode === 'auto' ? 'Dikirim sekali saat kontak pertama kali jadi hot lead.' : 'Manual saja: kirim dari panel info kontak.'}
          checked={form.leadMode === 'auto'}
          onChange={(v) => set('leadMode', v ? 'auto' : 'manual')}
        />
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Purchase hanya dikirim saat admin mengklik <strong>Tandai closing</strong> di chat. Token butuh izin <code>whatsapp_business_management</code> dan{' '}
        <code>whatsapp_business_manage_events</code>. Riwayat pengiriman ada di <Link to="/analitik" className="text-primary underline">Analitik → Log CAPI</Link>.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => save()} disabled={!dirty || busy !== ''}>
          {busy === 'save' ? 'Menyimpan…' : 'Simpan'}
        </Button>
        <Button variant="outline" onClick={test} disabled={busy !== ''} title="Kirim LeadSubmitted percobaan memakai nomor WA bisnis ini">
          <FlaskConical /> {busy === 'test' ? 'Mengirim…' : 'Kirim test event'}
        </Button>
        {s.hasToken && (
          <Button variant="ghost" className="text-muted-foreground" disabled={busy !== ''} onClick={() => save({ clearToken: true, enabled: false })}>
            Hapus token
          </Button>
        )}
        {dirty && <span className="text-xs text-muted-foreground">Ada perubahan yang belum disimpan</span>}
      </div>
    </Card>
  )
}
