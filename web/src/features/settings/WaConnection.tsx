import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { qk, useWa } from '@/lib/queries'
import { formatPhone } from '@/lib/format'
import type { WaStatus } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card } from '@/components/layout/Placeholder'
import { Dot } from '@/components/layout/AppShell'

const BADGE: Record<WaStatus, { label: string; cls: string; dot: string }> = {
  open: { label: 'Terhubung', cls: 'bg-[#E8F6EE] text-[#15803D]', dot: 'bg-ok' },
  qr: { label: 'Menunggu scan', cls: 'bg-warn-bg text-warn-fg', dot: 'bg-late' },
  connecting: { label: 'Menyambung…', cls: 'bg-warn-bg text-warn-fg', dot: 'bg-late animate-pulse' },
  closed: { label: 'Terputus', cls: 'bg-[#FDECEC] text-destructive', dot: 'bg-danger' },
}

export function WaConnection() {
  const qc = useQueryClient()
  const wa = useWa()
  const [phone, setPhone] = useState('')
  const s = wa.data
  const status: WaStatus = s?.status ?? 'connecting'
  const b = BADGE[status]

  const pairing = useMutation({
    mutationFn: (p: string) => api<{ code: string }>('/wa/pairing', { body: { phone: p } }),
    onSuccess: ({ code }) => {
      qc.setQueryData(qk.wa, (old: object | undefined) => (old ? { ...old, pairingCode: code } : old))
      toast.success('Pairing code dibuat')
    },
    onError: (err) => toast.error((err as Error).message),
  })
  const action = useMutation({
    mutationFn: (kind: 'restart' | 'logout') => api(`/wa/${kind}`, { body: {} }),
    onSuccess: (_d, kind) => toast.success(kind === 'logout' ? 'Sesi WhatsApp dikeluarkan' : 'Sesi dimulai ulang'),
    onError: (err) => toast.error((err as Error).message),
  })

  function submitPairing(e: FormEvent) {
    e.preventDefault()
    const digits = phone.replace(/\D/g, '')
    if (digits.length < 8) return toast.error('Masukkan nomor lengkap dengan kode negara, mis. 6281234567890')
    pairing.mutate(digits)
  }

  return (
    <Card
      title="Koneksi WhatsApp"
      desc="Satu nomor (single session). Scan QR dari WhatsApp → Perangkat tertaut, atau pakai pairing code."
      right={
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${b.cls}`}>
          <Dot className={b.dot} /> {b.label}
        </span>
      }
    >
      {status === 'open' ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-background p-4 text-sm">
          <div className="mr-auto">
            <div className="font-semibold">{s?.me?.name || 'Akun WhatsApp'}</div>
            <div className="text-muted-foreground">{formatPhone(s?.me?.id?.split(':')[0]?.split('@')[0])}</div>
          </div>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          <div className="flex flex-col items-center gap-2 rounded-xl bg-background p-4">
            {s?.qrImage ? (
              <img src={s.qrImage} alt="QR untuk login WhatsApp" className="size-[240px] rounded-lg bg-white p-1" />
            ) : (
              <div className="grid size-[240px] place-items-center rounded-lg border border-dashed text-center text-sm text-muted-foreground">
                {status === 'connecting' ? 'Menyiapkan QR…' : 'QR belum tersedia. Coba mulai ulang sesi.'}
              </div>
            )}
            <p className="text-center text-xs text-muted-foreground">QR diperbarui otomatis oleh WhatsApp.</p>
          </div>
          <form onSubmit={submitPairing} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pair-phone">Login dengan pairing code</Label>
              <Input
                id="pair-phone"
                inputMode="tel"
                placeholder="6281234567890"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="h-10"
              />
              <p className="text-xs text-muted-foreground">Nomor WhatsApp yang akan ditautkan, dengan kode negara tanpa +.</p>
            </div>
            <Button type="submit" className="h-10 self-start" disabled={pairing.isPending || status === 'closed'}>
              {pairing.isPending ? 'Meminta kode…' : 'Minta pairing code'}
            </Button>
            {s?.pairingCode && (
              <div className="rounded-xl border bg-card p-3">
                <div className="text-xs text-muted-foreground">Masukkan kode ini di WhatsApp → Perangkat tertaut → Tautkan dengan nomor telepon</div>
                <div className="mt-1 font-mono text-2xl font-bold tracking-[.2em]" aria-live="polite">
                  {s.pairingCode.length === 8 ? `${s.pairingCode.slice(0, 4)}-${s.pairingCode.slice(4)}` : s.pairingCode}
                </div>
              </div>
            )}
          </form>
        </div>
      )}
      {s?.lastError && status !== 'open' && (
        <p className="text-xs text-destructive">
          Terputus terakhir: {s.lastError.message || 'tanpa keterangan'}
          {s.lastError.statusCode ? ` (kode ${s.lastError.statusCode})` : ''}
          {s.lastError.at ? ` · ${new Date(s.lastError.at).toLocaleString('id-ID')}` : ''}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" className="h-10" disabled={action.isPending} onClick={() => action.mutate('restart')}>
          Mulai ulang sesi
        </Button>
        <Button
          variant="outline"
          className="h-10 text-destructive"
          disabled={action.isPending || status !== 'open'}
          onClick={() => {
            if (confirm('Keluarkan nomor ini dari aplikasi? Anda perlu scan QR lagi untuk menghubungkan.')) action.mutate('logout')
          }}
        >
          Logout WhatsApp
        </Button>
      </div>
    </Card>
  )
}
