import { Page, PhaseNotice, SkeletonCard } from '@/components/layout/Placeholder'

export function ContactsPage() {
  return (
    <Page>
      <PhaseNotice phase="fase 7">
        Daftar kontak lengkap dengan filter sumber (iklan/organik), hot lead, blokir/whitelist, dan pengecualian bahan belajar.
        Untuk sekarang, kontak bisa dilihat dari Inbox.
      </PhaseNotice>
      <SkeletonCard title="Kontak" rows={6} />
    </Page>
  )
}
