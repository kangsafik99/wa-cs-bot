import { Page, PhaseNotice, SkeletonCard, StatTile } from '@/components/layout/Placeholder'

export function ReadinessPage() {
  return (
    <Page>
      <PhaseNotice phase="fase 4–6">
        Statistik kesiapan agen dan saran naik level Belajar → Persetujuan → Otomatis. Admin yang memutuskan naik level.
      </PhaseNotice>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Jumlah contoh" value="—" hint="target ≥ 100" />
        <StatTile label="Rata-rata skor bayangan" value="—" hint="target ≥ 4,0 (30 draf terakhir)" />
        <StatTile label="Disetujui tanpa edit" value="—" hint="target ≥ 90% (50 draf terakhir)" />
        <StatTile label="Tingkat 👎 otomatis" value="—" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <SkeletonCard title="Tahap agen" desc="Belajar → Persetujuan → Otomatis" rows={3} />
        <SkeletonCard title="Contoh & panduan gaya" desc="Contoh unggulan, panduan gaya, dan riwayat versinya." rows={4} />
      </div>
    </Page>
  )
}
