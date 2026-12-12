import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { Page, PhaseNotice, SkeletonCard } from '@/components/layout/Placeholder'
import { PasswordCard } from './PasswordCard'
import { WaConnection } from './WaConnection'
import { AiProvidersCard } from './AiProviders'
import { LearningSettingsCard } from './LearningSettings'

export function SettingsPage() {
  const { hash } = useLocation()
  // Tautan dari header (mis. /pengaturan#provider-ai) langsung menggulir ke bagiannya.
  useEffect(() => {
    if (!hash) return
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300)
    return () => clearTimeout(t)
  }, [hash])

  return (
    <Page>
      <WaConnection />
      <AiProvidersCard />
      <LearningSettingsCard />
      <PasswordCard />
      <PhaseNotice phase="fase 5–8">
        Pengaturan berikut disimpan di database dan berlaku tanpa restart begitu fiturnya dibangun.
      </PhaseNotice>
      <SkeletonCard title="Aturan pengecualian" desc="Di mode Otomatis, chat yang kena aturan ini masuk antrian persetujuan." rows={2} />
      <div className="grid gap-4 lg:grid-cols-2">
        <SkeletonCard title="Notifikasi Telegram" rows={3} />
        <SkeletonCard title="Meta Conversions API" rows={3} />
      </div>
    </Page>
  )
}
