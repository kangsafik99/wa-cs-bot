// Pengaturan "Mode agen & belajar": mode global, draf bayangan, sampling, jeda pasangan, ambang naik level.
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { qk, useLearningConfig } from '@/lib/queries'
import { MODE_LABEL } from '@/lib/format'
import type { AgentMode, LearningConfig, LearningSettings, ReadinessThresholds } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Card } from '@/components/layout/Placeholder'
import { useOverview, useReadiness } from '@/lib/queries'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'

const MODE_HINT: Record<AgentMode, string> = {
  belajar: 'Mode Belajar: semua chat dijawab manusia, agen tidak mengirim apa pun ke pelanggan.',
  persetujuan: 'Mode Persetujuan: setiap draf agen menunggu Kirim, Edit, atau Tolak dari admin.',
  otomatis: 'Mode Otomatis: agen membalas sendiri. Draf yang kena aturan pengecualian masuk antrian persetujuan.',
}

function NumField({ id, label, hint, value, onChange, step = 1, min, max, suffix }: {
  id: string
  label: string
  hint?: string
  value: number
  onChange: (n: number) => void
  step?: number
  min?: number
  max?: number
  suffix?: string
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input id={id} type="number" inputMode="decimal" className="w-28" value={Number.isFinite(value) ? value : ''} step={step} min={min} max={max} onChange={(e) => onChange(Number(e.target.value))} />
        {suffix && <span className="text-[13px] text-muted-foreground">{suffix}</span>}
      </div>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  )
}

export function LearningSettingsCard() {
  const qc = useQueryClient()
  const { data, isLoading } = useLearningConfig()
  const overview = useOverview()
  const mode = overview.data?.agentMode ?? 'belajar'
  const [learning, setLearning] = useState<LearningSettings | null>(null)
  const [readiness, setReadiness] = useState<ReadinessThresholds | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmAuto, setConfirmAuto] = useState(false)
  const readinessQ = useReadiness()

  useEffect(() => {
    if (data) {
      setLearning(data.learning)
      setReadiness(data.readiness)
    }
  }, [data])

  const dirty = data && learning && readiness && (JSON.stringify(learning) !== JSON.stringify(data.learning) || JSON.stringify(readiness) !== JSON.stringify(data.readiness))

  const save = async () => {
    setBusy(true)
    try {
      const res = await api<LearningConfig>('/learning/settings', { method: 'PUT', body: { learning, readiness } })
      qc.setQueryData(qk.learningConfig, res)
      qc.invalidateQueries({ queryKey: qk.readiness })
      toast.success('Pengaturan belajar disimpan')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const changeMode = async (m: string, confirmed = false) => {
    // Otomatis belum memenuhi syarat naik level: minta konfirmasi dulu (keputusan Fase 6).
    if (m === 'otomatis' && !confirmed && !readinessQ.data?.persetujuan.ready) {
      setConfirmAuto(true)
      return
    }
    try {
      await api('/learning/mode', { method: 'PUT', body: { mode: m } })
      qc.invalidateQueries({ queryKey: qk.overview })
      qc.invalidateQueries({ queryKey: ['learning'] })
      toast.success(`Mode agen: ${MODE_LABEL[m as AgentMode]}`)
      setConfirmAuto(false)
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  const setL = (k: keyof LearningSettings, v: LearningSettings[keyof LearningSettings]) => setLearning((s) => (s ? { ...s, [k]: v } : s))
  const setR = (k: keyof ReadinessThresholds) => (v: number) => setReadiness((s) => (s ? { ...s, [k]: v } : s))

  return (
    <Card id="belajar" title="Mode agen & belajar" desc="Berlaku langsung tanpa restart. Naik level selalu diputuskan admin, tidak pernah otomatis.">
      {isLoading || !learning || !readiness || !data ? (
        <Skeleton className="h-48" />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="agent-mode">Mode agen</Label>
            <Select value={mode} onValueChange={(v) => changeMode(v)}>
              <SelectTrigger id="agent-mode" className="w-full sm:w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {data.modes.map((m) => (
                  <SelectItem key={m} value={m} disabled={!data.availableModes.includes(m)}>
                    {MODE_LABEL[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground">{MODE_HINT[mode]}</span>
            <AlertDialog open={confirmAuto} onOpenChange={setConfirmAuto}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Aktifkan mode Otomatis sekarang?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Syarat naik level belum tercapai
                    {readinessQ.data
                      ? ` (${readinessQ.data.approval.rate === null ? 'belum ada draf yang diputuskan' : `${String(readinessQ.data.approval.rate).replace('.', ',')}% disetujui tanpa edit dari ${readinessQ.data.approval.count} draf`}; target ${readinessQ.data.thresholds.minApprovalRate}% pada ${readinessQ.data.thresholds.approvalWindow} draf)`
                      : ''}
                    . Agen akan membalas pelanggan sendiri. Draf yang kena aturan pengecualian tetap masuk antrian persetujuan, dan kamu bisa turun level kapan saja.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Batal</AlertDialogCancel>
                  <AlertDialogAction onClick={(e) => { e.preventDefault(); changeMode('otomatis', true) }}>Tetap aktifkan</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>

          <div className="flex flex-col gap-4 border-t border-[#F0F0F5] pt-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <Label htmlFor="shadow-enabled">Draf bayangan</Label>
                <p className="mt-1 text-xs text-muted-foreground">Agen diam-diam membuat draf untuk pesan pelanggan, lalu dinilai saat CS membalas. Memakai kuota API.</p>
              </div>
              <Switch id="shadow-enabled" checked={learning.shadowEnabled} onCheckedChange={(v) => setL('shadowEnabled', v)} />
            </div>
            <div className="flex flex-wrap gap-5">
              <NumField
                id="sample-rate"
                label="Sampling pesan"
                suffix="%"
                min={1}
                max={100}
                value={Math.round(learning.sampleRate * 100)}
                onChange={(n) => setL('sampleRate', Math.min(1, Math.max(0, n / 100)))}
                hint="100% = semua pesan dibuatkan draf bayangan"
              />
              <NumField
                id="max-gap"
                label="Jeda balasan maksimal"
                suffix="jam"
                min={1}
                max={168}
                value={learning.maxGapHours}
                onChange={(n) => setL('maxGapHours', n)}
                hint="Pasangan tanya-jawab dengan jeda lebih lama diabaikan"
              />
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-[#F0F0F5] pt-4">
            <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Ambang naik level</div>
            <div className="flex flex-wrap gap-5">
              <NumField id="min-examples" label="Belajar → Persetujuan: contoh" suffix="contoh" min={1} value={readiness.minExamples} onChange={setR('minExamples')} />
              <NumField id="min-score" label="Skor bayangan minimal" step={0.1} min={1} max={5} suffix="/ 5" value={readiness.minShadowScore} onChange={setR('minShadowScore')} />
              <NumField id="shadow-window" label="Dari draf terakhir" suffix="draf" min={5} value={readiness.shadowWindow} onChange={setR('shadowWindow')} />
            </div>
            <div className="flex flex-wrap gap-5">
              <NumField id="approval-rate" label="Persetujuan → Otomatis: tanpa edit" suffix="%" min={1} max={100} value={readiness.minApprovalRate} onChange={setR('minApprovalRate')} />
              <NumField id="approval-window" label="Dari draf terakhir" suffix="draf" min={5} value={readiness.approvalWindow} onChange={setR('approvalWindow')} />
            </div>
            <div className="flex flex-wrap gap-5">
              <NumField id="max-down" label="Otomatis: batas balasan dinilai buruk" suffix="%" min={1} max={100} value={readiness.maxDownRate} onChange={setR('maxDownRate')} hint="Di atas ini, halaman Agen menyarankan turun ke Persetujuan" />
              <NumField id="thumbs-window" label="Dari balasan dinilai terakhir" suffix="balasan" min={5} value={readiness.thumbsWindow} onChange={setR('thumbsWindow')} />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            {dirty && (
              <Button variant="ghost" onClick={() => (setLearning(data.learning), setReadiness(data.readiness))} disabled={busy}>
                Batalkan
              </Button>
            )}
            <Button onClick={save} disabled={!dirty || busy}>
              {busy ? 'Menyimpan…' : 'Simpan'}
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}
