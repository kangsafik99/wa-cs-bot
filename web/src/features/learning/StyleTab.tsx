// Tab "Panduan gaya": dirangkum AI dari contoh chat, bisa diedit manual, dengan riwayat versi.
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { History, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Link } from 'react-router'
import { cn } from 'cn'
import { api, ApiError } from '@/lib/api'
import { qk, useStyle } from '@/lib/queries'
import type { StyleVersion } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Card } from '@/components/layout/Placeholder'

const SOURCE: Record<StyleVersion['source'], string> = { ai: 'Dibuat AI', manual: 'Diedit manual', restore: 'Dipulihkan' }

const fmt = (ts: number) =>
  new Date(ts * 1000).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function versionMeta(v: StyleVersion) {
  const parts = [SOURCE[v.source]]
  if (v.source === 'ai') parts.push(`dari ${v.example_count} contoh`)
  if (v.provider) parts.push(v.model ? `${v.provider} · ${v.model}` : v.provider)
  parts.push(fmt(v.created_at))
  return parts.join(' · ')
}

export function StyleTab() {
  const qc = useQueryClient()
  const { data, isLoading } = useStyle()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<'save' | 'gen' | null>(null)
  const [aiError, setAiError] = useState<string | null>(null)
  const [viewing, setViewing] = useState<StyleVersion | null>(null)

  const current = data?.current
  useEffect(() => {
    setText(current?.content ?? '')
  }, [current?.id, current?.content])
  const dirty = text.trim() !== (current?.content ?? '').trim()
  const enoughExamples = (data?.exampleCount ?? 0) >= (data?.minExamples ?? 5)

  const save = async () => {
    setBusy('save')
    try {
      await api('/learning/style', { method: 'PUT', body: { content: text } })
      await qc.invalidateQueries({ queryKey: qk.style })
      toast.success('Panduan gaya disimpan sebagai versi baru')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const generate = async () => {
    setBusy('gen')
    setAiError(null)
    try {
      await api('/learning/style/generate', { method: 'POST', body: {} })
      await qc.invalidateQueries({ queryKey: qk.style })
      toast.success('Panduan gaya diperbarui dari contoh terbaru')
    } catch (err) {
      const msg = (err as Error).message
      if (err instanceof ApiError && err.status === 502) setAiError(msg)
      else toast.error(msg)
    } finally {
      setBusy(null)
    }
  }

  const restore = async (v: StyleVersion) => {
    try {
      await api(`/learning/style/${v.id}/restore`, { method: 'POST', body: {} })
      await qc.invalidateQueries({ queryKey: qk.style })
      toast.success('Versi dipulihkan')
      setViewing(null)
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  const openVersion = async (v: StyleVersion) => {
    try {
      setViewing(await api<StyleVersion>(`/learning/style/${v.id}`))
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  return (
    <div className="flex flex-wrap items-start gap-4">
      <Card
        className="min-w-0 flex-[3_1_520px]"
        title="Panduan gaya"
        desc="Selalu disertakan di prompt agen: sapaan, panggilan ke pelanggan, panjang balasan, emoji, istilah khas, dan penutup."
        right={
          <Button variant="outline" onClick={generate} disabled={!enoughExamples || busy !== null} title={!enoughExamples ? `Butuh minimal ${data?.minExamples ?? 5} contoh chat` : undefined}>
            <RefreshCw className={cn(busy === 'gen' && 'animate-spin')} />
            {busy === 'gen' ? 'Merangkum…' : 'Perbarui dari contoh terbaru'}
          </Button>
        }
      >
        {isLoading ? (
          <Skeleton className="h-64" />
        ) : (
          <>
            {!enoughExamples && (
              <div className="rounded-lg bg-warn-bg px-3 py-2 text-xs text-warn-fg">
                Butuh minimal {data?.minExamples} contoh chat untuk merangkum gaya otomatis (sekarang {data?.exampleCount}). Kamu tetap bisa menulis panduan sendiri.
              </div>
            )}
            {aiError && (
              <div className="rounded-lg bg-[#FDECEC] px-3 py-2 text-xs text-[#B42318]">
                {aiError}{' '}
                <Link to="/pengaturan#provider-ai" className="font-semibold underline">
                  Cek Provider AI
                </Link>
              </div>
            )}
            <Textarea
              aria-label="Isi panduan gaya"
              className="min-h-72 font-mono text-[13px] leading-relaxed"
              placeholder={'## Sapaan\n- Buka dengan "Halo kak"\n\n## Penutup\n- Tutup dengan "Ditunggu ordernya ya kak"'}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-auto text-xs text-muted-foreground">
                {current ? `Versi aktif: ${versionMeta(current)}` : 'Belum ada panduan gaya. Agen memakai nada sopan dan santai.'}
              </span>
              {dirty && current && (
                <Button variant="ghost" onClick={() => setText(current.content)} disabled={busy !== null}>
                  Batalkan
                </Button>
              )}
              <Button onClick={save} disabled={!dirty || !text.trim() || busy !== null}>
                {busy === 'save' ? 'Menyimpan…' : 'Simpan versi'}
              </Button>
            </div>
          </>
        )}
      </Card>

      <Card className="min-w-0 flex-[1_1_280px]" title="Riwayat versi">
        {isLoading ? (
          <Skeleton className="h-32" />
        ) : !data?.versions.length ? (
          <p className="text-[13px] text-muted-foreground">Belum ada versi.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {data.versions.map((v, i) => (
              <li key={v.id}>
                <button
                  type="button"
                  onClick={() => openVersion(v)}
                  className="flex w-full flex-col gap-0.5 rounded-xl px-2.5 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                >
                  <span className="flex items-center gap-2 text-[13px] font-semibold">
                    <History className="size-3.5 text-muted-foreground" aria-hidden />
                    {SOURCE[v.source]}
                    {i === 0 && <span className="rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-bold text-accent-foreground">AKTIF</span>}
                  </span>
                  <span className="text-xs text-muted-foreground">{versionMeta(v).split(' · ').slice(1).join(' · ')}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-[620px]">
          <DialogHeader>
            <DialogTitle>Versi panduan gaya</DialogTitle>
            <DialogDescription>{viewing && versionMeta(viewing)}</DialogDescription>
          </DialogHeader>
          <pre className="max-h-[50svh] overflow-auto rounded-xl bg-background p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">{viewing?.content}</pre>
          <DialogFooter>
            {viewing && viewing.id !== current?.id && <Button onClick={() => restore(viewing)}>Pulihkan versi ini</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
