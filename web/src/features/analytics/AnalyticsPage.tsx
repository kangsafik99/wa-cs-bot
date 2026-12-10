import { Page, PhaseNotice, SkeletonCard } from '@/components/layout/Placeholder'

export function AnalyticsPage() {
  return (
    <Page>
      <PhaseNotice phase="fase 7–8">Analitik pesan, waktu respons, lead, sumber iklan, dan log Conversions API.</PhaseNotice>
      <div className="grid gap-4 lg:grid-cols-2">
        <SkeletonCard title="Volume pesan" rows={4} />
        <SkeletonCard title="Log CAPI" rows={4} />
      </div>
    </Page>
  )
}
