import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { Page, PhaseNotice, SkeletonCard } from '@/components/layout/Placeholder'
import { PasswordCard } from './PasswordCard'
import { WaConnection } from './WaConnection'
import { AiProvidersCard } from './AiProviders'
import { LearningSettingsCard } from './LearningSettings'
import { TelegramSettingsCard } from './TelegramSettings'
import { GuardrailsCard, HandoverCard, MenuCard } from './AgentRules'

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
      <GuardrailsCard />
      <HandoverCard />
      <MenuCard />
      <TelegramSettingsCard />
      <PasswordCard />
      <PhaseNotice phase="fase 7–8">
        Pengaturan berikut disimpan di database dan berlaku tanpa restart begitu fiturnya dibangun.
      </PhaseNotice>
      <div className="grid gap-4 lg:grid-cols-2">
        <SkeletonCard title="Limit, hot lead & jam operasional" rows={3} />
        <SkeletonCard title="Meta Conversions API" rows={3} />
      </div>
    </Page>
  )
}
