import { Link } from 'react-router'
import { useAttributionStats, useStats, useWa } from '@/lib/queries'
import { formatRupiah } from '@/lib/format'
import { Page, StatTile } from '@/components/layout/Placeholder'
import { Button } from '@/components/ui/button'

export function OverviewPage() {
  const stats = useStats()
  const wa = useWa()
  const s = stats.data
  const attr = useAttributionStats().data
  const v = (n: number | undefined) => (n === undefined ? '…' : n)
  return (
    <Page>
      {wa.data && wa.data.status !== 'open' && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-warn-border bg-warn-surface p-4 text-sm">
          <span className="mr-auto font-medium text-warn-fg">WhatsApp belum terhubung. Scan QR atau pakai pairing code.</span>
          <Button asChild><Link to="/pengaturan">Hubungkan</Link></Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatTile label="Pesan masuk hari ini" value={v(s?.messagesToday)} />
        <StatTile label="Perlu dibalas" value={v(s?.needsReply)} />
        <StatTile label="Draf menunggu" value={v(s?.pendingDrafts)} />
        <StatTile label="Balasan keluar hari ini" value={v(s?.outToday)} />
        <StatTile label="Chat mode manusia" value={v(s?.humanChats)} />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatTile label="Total kontak" value={v(s?.contacts)} />
        <Link to="/kontak" className="rounded-2xl focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none">
          <StatTile label="Hot lead" value={v(s?.leads)} hint={s ? `${s.leadsToday} baru hari ini` : undefined} />
        </Link>
        <StatTile label="Balasan otomatis hari ini" value={v(s?.autoToday)} />
      </div>
      <Link to="/analitik" className="grid grid-cols-2 gap-3 rounded-2xl focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none md:grid-cols-3">
        <StatTile label="Kontak dari iklan" value={attr ? attr.ad.contacts : '…'} hint={attr ? `${attr.ad.leads} hot lead` : undefined} />
        <StatTile label="Closing" value={attr ? attr.ad.closings + attr.organic.closings : '…'} hint={attr ? `${attr.ad.closings} dari iklan` : undefined} />
        <StatTile
          label="Omzet tercatat"
          value={attr ? <span className="text-xl">{formatRupiah(attr.ad.revenue + attr.organic.revenue)}</span> : '…'}
          hint={attr ? `Iklan ${formatRupiah(attr.ad.revenue)}` : undefined}
        />
      </Link>
    </Page>
  )
}
