// Halaman Kontak (fase 7): daftar kontak dengan filter Leads, Dari iklan, Ditangani manusia.
import { useState } from 'react'
import { Link } from 'react-router'
import { Search } from 'lucide-react'
import { useChats, useStats } from '@/lib/queries'
import { displayName, formatListTime, formatPhone } from '@/lib/format'
import type { QueueKey } from '@/lib/types'
import { Page } from '@/components/layout/Placeholder'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ContactAvatar, Tag } from '@/features/inbox/parts'

const FILTERS: { key: QueueKey; label: string }[] = [
  { key: 'semua', label: 'Semua' },
  { key: 'hot', label: 'Leads' },
  { key: 'iklan', label: 'Dari iklan' },
  { key: 'human', label: 'Ditangani manusia' },
  { key: 'closing', label: 'Closing' },
]

export function ContactsPage() {
  const [filter, setFilter] = useState<QueueKey>('semua')
  const [search, setSearch] = useState('')
  const chats = useChats(filter, search.trim(), 'terbaru')
  const stats = useStats()
  const rows = chats.data ?? []
  return (
    <Page>
      <div className="flex flex-col gap-3 rounded-2xl border bg-card p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto">
            <h2 className="text-base font-semibold">Kontak</h2>
            <p className="mt-1 text-[13px] text-[#5E5E6E]">
              {stats.data ? `${stats.data.contacts} kontak · ${stats.data.leads} hot lead (${stats.data.leadsToday} hari ini)` : '…'}
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label="Cari kontak" placeholder="Cari nama atau nomor" className="h-9 pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        <Tabs value={filter} onValueChange={(v) => setFilter(v as QueueKey)}>
          <TabsList className="max-w-full overflow-x-auto">
            {FILTERS.map((f) => (
              <TabsTrigger key={f.key} value={f.key}>
                {f.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {chats.isLoading ? (
          <Skeleton className="h-48" />
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            {filter === 'hot' ? 'Belum ada hot lead. Kontak ditandai otomatis dari kata kunci atau skor AI.' : 'Tidak ada kontak.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kontak</TableHead>
                  <TableHead>Sumber</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Skor lead</TableHead>
                  <TableHead>{filter === 'hot' ? 'Alasan lead' : 'Pesan terakhir'}</TableHead>
                  <TableHead className="text-right">Terakhir</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <Link to={`/inbox/${c.id}`} className="flex items-center gap-2.5 hover:underline">
                        <ContactAvatar contact={c} size={30} />
                        <span className="flex flex-col">
                          <span className="font-medium">{displayName(c)}</span>
                          <span className="text-xs text-muted-foreground">{formatPhone(c.phone)}</span>
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell>{c.source === 'ad' ? <Tag tone="ad">Iklan</Tag> : <span className="text-muted-foreground">Organik</span>}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {c.status === 'human' ? <Tag tone="human">Manusia</Tag> : <Tag tone="neutral">Agen</Tag>}
                        {!!c.hot_lead && <Tag tone="hot">Hot lead</Tag>}
                        {!!c.closed_at && <Tag tone="ok">Closing</Tag>}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{c.lead_score ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="max-w-64 truncate text-muted-foreground">{filter === 'hot' ? c.lead_reason : c.last_message}</TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">{formatListTime(filter === 'hot' ? (c.hot_lead_at ?? null) : c.last_message_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </Page>
  )
}
