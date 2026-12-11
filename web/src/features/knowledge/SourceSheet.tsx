// Panel detail sumber: status, aktif/nonaktif, edit, ambil ulang, hapus, preview potongan.
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ExternalLink, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { qk, useSource } from '@/lib/queries'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { FaqEditor } from './AddSourceDialog'
import { SectionLabel, StatusLabel, TypeBadge, formatUpdated } from './parts'

export function SourceSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const qc = useQueryClient()
  const { data, isLoading } = useSource(id)
  const src = data?.source
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [faq, setFaq] = useState<{ q: string; a: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)

  useEffect(() => {
    setEditing(false)
  }, [id])

  const startEdit = () => {
    if (!src) return
    setTitle(src.title)
    setContent(src.content || '')
    setFaq(src.faq?.length ? src.faq : [{ q: '', a: '' }])
    setEditing(true)
  }

  const refresh = () => {
    qc.invalidateQueries({ queryKey: qk.knowledge })
    if (id) qc.invalidateQueries({ queryKey: qk.source(id) })
  }

  const patch = async (body: object, msg: string) => {
    if (!id) return
    setBusy(true)
    try {
      await api(`/knowledge/${id}`, { method: 'PATCH', body })
      toast.success(msg)
      refresh()
      return true
    } catch (err) {
      toast.error((err as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (!src) return
    const body: Record<string, unknown> = { title }
    if (src.type === 'faq') body.faq = faq
    else body.content = content
    if (await patch(body, 'Disimpan')) setEditing(false)
  }

  const refetch = async () => {
    if (!id) return
    try {
      await api(`/knowledge/${id}/refetch`, { body: {} })
      toast.success('Mengambil ulang halaman…')
      refresh()
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  const remove = async () => {
    if (!id) return
    try {
      await api(`/knowledge/${id}`, { method: 'DELETE' })
      toast.success('Sumber dihapus')
      qc.invalidateQueries({ queryKey: qk.knowledge })
      onClose()
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  return (
    <Sheet open={id !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        <SheetHeader className="border-b">
          <SheetTitle className="pr-8 break-words">{src?.title ?? 'Sumber'}</SheetTitle>
          <SheetDescription asChild>
            <div className="flex flex-wrap items-center gap-2">
              {src && <TypeBadge type={src.type} />}
              {src && <StatusLabel status={src.status} type={src.type} enabled={!!src.enabled} />}
              {src && <span className="text-xs">{src.chunk_count} potongan · diperbarui {formatUpdated(src.updated_at).toLowerCase()}</span>}
            </div>
          </SheetDescription>
        </SheetHeader>

        {isLoading || !src ? (
          <div className="flex flex-col gap-2 p-4">
            <Skeleton className="h-10" />
            <Skeleton className="h-40" />
          </div>
        ) : (
          <div className="flex flex-col gap-4 p-4">
            {src.error && (
              <div className={src.status === 'error' ? 'rounded-lg bg-[#FDECEC] px-3 py-2 text-sm text-[#B42318]' : 'rounded-lg bg-warn-bg px-3 py-2 text-sm text-warn-fg'} role="alert">
                {src.error}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <label className="mr-auto flex items-center gap-2 text-sm">
                <Switch checked={!!src.enabled} disabled={busy} onCheckedChange={(v) => patch({ enabled: v }, v ? 'Sumber diaktifkan' : 'Sumber dinonaktifkan')} />
                Aktif (dipakai agen)
              </label>
              {src.type === 'url' && (
                <Button variant="outline" size="sm" onClick={refetch} disabled={src.status === 'indexing'}>
                  <RefreshCw /> Ambil ulang
                </Button>
              )}
              {!editing && (
                <Button variant="outline" size="sm" onClick={startEdit}>
                  Edit
                </Button>
              )}
              <Button variant="ghost" size="sm" className="text-danger" onClick={() => setConfirmDel(true)}>
                <Trash2 /> Hapus
              </Button>
            </div>
            {src.url && (
              <a href={src.url} target="_blank" rel="noreferrer noopener" className="flex items-center gap-1 text-sm break-all">
                {src.url} <ExternalLink className="size-3.5 shrink-0" aria-hidden />
              </a>
            )}
            {src.filename && <div className="text-sm text-muted-foreground">File: {src.filename}</div>}

            {editing ? (
              <div className="flex flex-col gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="ed-title">Judul</Label>
                  <Input id="ed-title" value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                {src.type === 'faq' ? (
                  <FaqEditor pairs={faq} onChange={setFaq} />
                ) : (
                  <div className="grid gap-1.5">
                    <Label htmlFor="ed-content">Isi {src.type !== 'text' && <span className="font-normal text-muted-foreground">(teks hasil ekstraksi)</span>}</Label>
                    <Textarea id="ed-content" rows={14} value={content} onChange={(e) => setContent(e.target.value)} />
                    {src.type === 'url' && <p className="text-xs text-muted-foreground">Perubahan manual akan tertimpa saat "Ambil ulang".</p>}
                  </div>
                )}
                <div className="flex gap-2">
                  <Button onClick={save} disabled={busy}>
                    {busy ? 'Menyimpan…' : 'Simpan & index ulang'}
                  </Button>
                  <Button variant="ghost" onClick={() => setEditing(false)}>
                    Batal
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <SectionLabel>Preview potongan ({data.chunks.length})</SectionLabel>
                {data.chunks.length === 0 && <p className="text-sm text-muted-foreground">Belum ada potongan.</p>}
                {data.chunks.map((c) => (
                  <div key={c.id} className="rounded-xl border border-[#F0F0F5] bg-[#FAFAFC] px-3 py-2.5 text-[13px] leading-relaxed">
                    <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                      <span>#{c.idx + 1}</span>
                      <span>
                        ±{c.tokens} token{c.embedded ? ' · ber-embedding' : ''}
                      </span>
                    </div>
                    <p className="line-clamp-6 whitespace-pre-wrap">{c.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <AlertDialog open={confirmDel} onOpenChange={setConfirmDel}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Hapus sumber ini?</AlertDialogTitle>
              <AlertDialogDescription>"{src?.title}" beserta semua potongannya akan dihapus dan tidak dipakai agen lagi.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Batal</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={remove}>
                Hapus
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  )
}
