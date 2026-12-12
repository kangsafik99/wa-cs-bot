import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { Page } from '@/components/layout/Placeholder'
import { PasswordCard } from './PasswordCard'
import { WaConnection } from './WaConnection'
import { AiProvidersCard } from './AiProviders'
import { LearningSettingsCard } from './LearningSettings'
import { TelegramSettingsCard } from './TelegramSettings'
import { GuardrailsCard, HandoverCard, MenuCard } from './AgentRules'
import { HoursCard, LeadsCard, LimitsCard } from './LimitsSettings'
import { CapiSettingsCard } from './CapiSettings'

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
      <LeadsCard />
      <HoursCard />
      <LimitsCard />
      <TelegramSettingsCard />
      <CapiSettingsCard />
      <PasswordCard />
    </Page>
  )
}
