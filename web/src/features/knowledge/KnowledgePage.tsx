// Halaman Knowledge (sesuai kanvas): sumber + status index, Uji tanya, identitas bisnis,
// contoh chat (bahan belajar) dan panduan gaya.
import { useState } from 'react'
import { Plus, Upload } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { useKnowledge } from '@/lib/queries'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Card, Page } from '@/components/layout/Placeholder'
import { ExamplesTab } from '@/features/learning/ExamplesTab'
import { StyleTab } from '@/features/learning/StyleTab'
import { ImportDialog } from '@/features/learning/ImportDialog'
import { AddSourceDialog } from './AddSourceDialog'
import { SourceSheet } from './SourceSheet'
import { TestAskCard } from './TestAsk'
import { IdentityCard } from './IdentityCard'
import { StatusLabel, TypeBadge, formatUpdated } from './parts'

export function KnowledgePage() {
  const [adding, setAdding] = useState(false)
  const [openId, setOpenId] = useState<number | null>(null)
  const [importing, setImporting] = useState(false)
  // Tab tersimpan di URL (?tab=contoh) supaya bisa ditautkan dari halaman lain.
  const [params, setParams] = useSearchParams()
  const tab = ['sumber', 'contoh', 'gaya'].includes(params.get('tab') || '') ? params.get('tab')! : 'sumber'

  return (
    <Page>
      <Tabs value={tab} onValueChange={(v) => setParams(v === 'sumber' ? {} : { tab: v }, { replace: true })} className="gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <TabsList className="mr-auto">
            <TabsTrigger value="sumber">Sumber</TabsTrigger>
            <TabsTrigger value="contoh">Contoh chat</TabsTrigger>
            <TabsTrigger value="gaya">Panduan gaya</TabsTrigger>
          </TabsList>
          <Button variant="outline" onClick={() => setImporting(true)}>
            <Upload /> Import ekspor chat
          </Button>
          <Button onClick={() => setAdding(true)}>
            <Plus /> Tambah sumber
          </Button>
        </div>

        <TabsContent value="sumber" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-start gap-4">
            <SourcesCard onOpen={setOpenId} onAdd={() => setAdding(true)} />
            <TestAskCard className="min-w-0 flex-[2_1_360px]" />
          </div>
          <IdentityCard />
        </TabsContent>
        <TabsContent value="contoh" className="flex flex-col gap-4">
          <ExamplesTab onImport={() => setImporting(true)} />
        </TabsContent>
        <TabsContent value="gaya" className="flex flex-col gap-4">
          <StyleTab />
        </TabsContent>
      </Tabs>

      <AddSourceDialog open={adding} onOpenChange={setAdding} />
      <SourceSheet id={openId} onClose={() => setOpenId(null)} />
      <ImportDialog open={importing} onOpenChange={setImporting} />
    </Page>
  )
}

function SourcesCard({ onOpen, onAdd }: { onOpen: (id: number) => void; onAdd: () => void }) {
  const { data, isLoading } = useKnowledge()
  const stats = data?.stats

  return (
    <Card className="min-w-0 flex-[3_1_540px] gap-0 overflow-hidden p-0">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-4 pb-2">
        <h2 className="text-[15px] font-semibold">Sumber knowledge</h2>
        {stats && (
          <span className="text-xs text-muted-foreground">
            {stats.sources} sumber · {stats.chunks} potongan
          </span>
        )}
        {stats && (
          <span className="ml-auto rounded-full border px-2.5 py-1 text-xs font-medium text-[#3A3A47]">
            Pencarian: {stats.searchMode === 'hybrid' ? 'embedding + kata kunci' : 'kata kunci (FTS5)'}
          </span>
        )}
      </div>
      {stats?.needsReindex && !stats.reindex.running && (
        <div className="mx-4 mb-2 rounded-lg bg-warn-bg px-3 py-2 text-xs text-warn-fg">
          Sebagian potongan belum punya embedding untuk model saat ini. Buka Pengaturan → Embedding → Bangun ulang index.
        </div>
      )}
      {stats?.reindex.running && (
        <div className="mx-4 mb-2 rounded-lg bg-accent px-3 py-2 text-xs text-accent-foreground">
          Membangun ulang index… {stats.reindex.done}/{stats.reindex.total}
        </div>
      )}
      {isLoading ? (
        <div className="flex flex-col gap-2 p-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-10" />
          ))}
        </div>
      ) : !data?.sources.length ? (
        <div className="m-4 flex flex-col items-start gap-2 rounded-xl border border-dashed p-5 text-sm">
          <strong>Belum ada sumber knowledge.</strong>
          <span className="text-muted-foreground">Tambahkan daftar harga, FAQ, kebijakan, atau halaman website. Agen hanya boleh menjawab fakta dari sini.</span>
          <Button size="sm" onClick={onAdd}>
            <Plus /> Tambah sumber
          </Button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] sm:min-w-[520px]">
            <thead>
              <tr className="border-b border-[#F0F0F5] text-left text-xs text-muted-foreground">
                <th scope="col" className="px-4 py-2.5 font-semibold sm:w-[42%]">Sumber</th>
                <th scope="col" className="px-4 py-2.5 font-semibold">Jenis</th>
                <th scope="col" className="hidden px-4 py-2.5 font-semibold sm:table-cell">Potongan</th>
                <th scope="col" className="px-4 py-2.5 font-semibold">Status</th>
                <th scope="col" className="hidden px-4 py-2.5 font-semibold sm:table-cell">Diperbarui</th>
              </tr>
            </thead>
            <tbody>
              {data.sources.map((s) => (
                <tr
                  key={s.id}
                  className="cursor-pointer border-b border-[#F0F0F5] last:border-0 hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
                  tabIndex={0}
                  onClick={() => onOpen(s.id)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen(s.id))}
                  aria-label={`Buka ${s.title}`}
                >
                  <th scope="row" className="px-4 py-2.5 text-left font-semibold break-words sm:max-w-0">
                    <span className="line-clamp-2 sm:block sm:truncate" title={s.title}>
                      {s.title}
                    </span>
                    {s.status === 'error' && s.error && <span className="block truncate text-xs font-normal text-danger">{s.error}</span>}
                  </th>
                  <td className="px-4 py-2.5">
                    <TypeBadge type={s.type} />
                  </td>
                  <td className="hidden px-4 py-2.5 tabular-nums sm:table-cell">{s.chunk_count}</td>
                  <td className="px-4 py-2.5">
                    <StatusLabel status={s.status} type={s.type} enabled={!!s.enabled} />
                  </td>
                  <td className="hidden px-4 py-2.5 text-muted-foreground sm:table-cell">{formatUpdated(s.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
