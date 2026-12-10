import { Page, PhaseNotice, SkeletonCard } from '@/components/layout/Placeholder'

export function KnowledgePage() {
  return (
    <Page>
      <PhaseNotice phase="fase 3">Sumber knowledge (teks, FAQ, PDF, DOCX, URL), status index, identitas bisnis, dan "Uji tanya".</PhaseNotice>
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <SkeletonCard title="Sumber knowledge" rows={5} />
        <div className="flex flex-col gap-4">
          <SkeletonCard title="Identitas bisnis" rows={2} />
          <SkeletonCard title="Uji tanya" rows={2} />
        </div>
      </div>
    </Page>
  )
}
