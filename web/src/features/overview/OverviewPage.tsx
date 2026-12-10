import { Link } from 'react-router'
import { useStats, useWa } from '@/lib/queries'
import { Page, PhaseNotice, StatTile } from '@/components/layout/Placeholder'
import { Button } from '@/components/ui/button'

export function OverviewPage() {
  const stats = useStats()
  const wa = useWa()
  const s = stats.data
  const v = (n: number | undefined) => (n === undefined ? '…' : n)
  return (
    <Page>
      {wa.data && wa.data.status !== 'open' && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#F3C79B] bg-[#FFFAF4] p-4 text-sm">
          <span className="mr-auto font-medium text-warn-fg">WhatsApp belum terhubung. Scan QR atau pakai pairing code.</span>
          <Button asChild><Link to="/pengaturan">Hubungkan</Link></Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatTile label="Pesan masuk hari ini" value={v(s?.messagesToday)} />
        <StatTile label="Perlu dibalas" value={v(s?.needsReply)} />
        <StatTile label="Draf menunggu" value="—" hint="Fase 5" />
        <StatTile label="Balasan keluar hari ini" value={v(s?.outToday)} />
        <StatTile label="Chat mode manusia" value={v(s?.humanChats)} />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatTile label="Total kontak" value={v(s?.contacts)} />
        <StatTile label="Lead" value="—" hint="Fase 7" />
        <StatTile label="Balasan otomatis" value="—" hint="Fase 6" />
      </div>
      <PhaseNotice phase="fase 6–8">Grafik tren, saran naik level, dan ringkasan lead akan tampil di sini.</PhaseNotice>
    </Page>
  )
}
