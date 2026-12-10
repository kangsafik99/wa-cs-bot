import { Page, PhaseNotice, SkeletonCard } from '@/components/layout/Placeholder'
import { PasswordCard } from './PasswordCard'
import { WaConnection } from './WaConnection'

export function SettingsPage() {
  return (
    <Page>
      <WaConnection />
      <PasswordCard />
      <PhaseNotice phase="fase 3–8">
        Pengaturan berikut disimpan di database dan berlaku tanpa restart begitu fiturnya dibangun.
      </PhaseNotice>
      <SkeletonCard
        title="Provider AI & urutan cadangan"
        desc="Kalau provider teratas gagal, timeout, atau kena limit, agen mencoba yang berikutnya. Kalau semua gagal, chat diserahkan ke manusia."
        rows={3}
      />
      <SkeletonCard title="Aturan pengecualian" desc="Di mode Otomatis, chat yang kena aturan ini masuk antrian persetujuan." rows={2} />
      <div className="grid gap-4 lg:grid-cols-2">
        <SkeletonCard title="Notifikasi Telegram" rows={3} />
        <SkeletonCard title="Meta Conversions API" rows={3} />
      </div>
    </Page>
  )
}
