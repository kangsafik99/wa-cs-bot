// Dialog "+ Tambah sumber": teks bebas, FAQ, file (PDF/DOCX), atau URL.
import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { FileUp, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { qk } from '@/lib/queries'
import type { KnowledgeSource } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

type Kind = 'text' | 'faq' | 'file' | 'url'

export function FaqEditor({ pairs, onChange }: { pairs: { q: string; a: string }[]; onChange: (p: { q: string; a: string }[]) => void }) {
  const set = (i: number, k: 'q' | 'a', v: string) => onChange(pairs.map((p, j) => (j === i ? { ...p, [k]: v } : p)))
  return (
    <div className="flex flex-col gap-3">
      {pairs.map((p, i) => (
        <div key={i} className="flex flex-col gap-1.5 rounded-xl border p-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-muted-foreground">#{i + 1}</span>
            {pairs.length > 1 && (
              <Button variant="ghost" size="icon" className="ml-auto size-7" aria-label={`Hapus pasangan ${i + 1}`} onClick={() => onChange(pairs.filter((_, j) => j !== i))}>
                <Trash2 />
              </Button>
            )}
          </div>
          <Input aria-label={`Pertanyaan ${i + 1}`} placeholder="Pertanyaan, mis. Berapa lama pengiriman?" value={p.q} onChange={(e) => set(i, 'q', e.target.value)} />
          <Textarea aria-label={`Jawaban ${i + 1}`} placeholder="Jawaban" rows={2} value={p.a} onChange={(e) => set(i, 'a', e.target.value)} />
        </div>
      ))}
      <Button variant="outline" size="sm" className="self-start" onClick={() => onChange([...pairs, { q: '', a: '' }])}>
        <Plus /> Tambah pasangan
      </Button>
    </div>
  )
}

export function AddSourceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient()
  const [kind, setKind] = useState<Kind>('text')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [faq, setFaq] = useState([{ q: '', a: '' }])
  const [url, setUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const reset = () => {
    setTitle('')
    setText('')
    setFaq([{ q: '', a: '' }])
    setUrl('')
    setFile(null)
  }

  const submit = async () => {
    setBusy(true)
    try {
      let src: KnowledgeSource
      if (kind === 'file') {
        if (!file) throw new Error('Pilih file PDF atau .docx')
        const fd = new FormData()
        fd.append('file', file)
        if (title.trim()) fd.append('title', title.trim())
        src = await api<KnowledgeSource>('/knowledge/upload', { body: fd })
      } else if (kind === 'text') {
        src = await api<KnowledgeSource>('/knowledge', { body: { type: 'text', title, content: text } })
      } else if (kind === 'faq') {
        src = await api<KnowledgeSource>('/knowledge', { body: { type: 'faq', title, faq } })
      } else {
        src = await api<KnowledgeSource>('/knowledge', { body: { type: 'url', title, url } })
      }
      toast.success(`"${src.title}" ditambahkan, sedang di-index`)
      qc.invalidateQueries({ queryKey: qk.knowledge })
      reset()
      onOpenChange(false)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Tambah sumber knowledge</DialogTitle>
          <DialogDescription>Isi dipecah menjadi potongan lalu di-index. Agen hanya boleh memakai fakta dari sumber yang aktif.</DialogDescription>
        </DialogHeader>
        <Tabs value={kind} onValueChange={(v) => setKind(v as Kind)}>
          <TabsList className="w-full">
            <TabsTrigger value="text">Teks</TabsTrigger>
            <TabsTrigger value="faq">FAQ</TabsTrigger>
            <TabsTrigger value="file">PDF / Word</TabsTrigger>
            <TabsTrigger value="url">URL</TabsTrigger>
          </TabsList>
          <div className="mt-3 grid gap-1.5">
            <Label htmlFor="src-title">Judul {kind !== 'text' && <span className="font-normal text-muted-foreground">(opsional)</span>}</Label>
            <Input
              id="src-title"
              className="h-10"
              value={title}
              placeholder={kind === 'faq' ? 'mis. FAQ pengiriman' : kind === 'url' ? 'otomatis dari judul halaman' : kind === 'file' ? 'otomatis dari nama file' : 'mis. Kebijakan retur'}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <TabsContent value="text" className="mt-3 grid gap-1.5">
            <Label htmlFor="src-text">Isi</Label>
            <Textarea id="src-text" rows={9} value={text} placeholder="Tempel teks: daftar harga, kebijakan, info produk, dll." onChange={(e) => setText(e.target.value)} />
          </TabsContent>
          <TabsContent value="faq" className="mt-3">
            <FaqEditor pairs={faq} onChange={setFaq} />
          </TabsContent>
          <TabsContent value="file" className="mt-3">
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="sr-only"
              aria-label="Pilih file"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed p-6 text-sm hover:bg-muted"
            >
              <FileUp className="size-6 text-muted-foreground" aria-hidden />
              {file ? <strong className="break-all">{file.name}</strong> : <span>Pilih file PDF atau Word (.docx), maks 20 MB</span>}
              <span className="text-xs text-muted-foreground">PDF hasil scan (gambar) tidak bisa dibaca.</span>
            </button>
          </TabsContent>
          <TabsContent value="url" className="mt-3 grid gap-1.5">
            <Label htmlFor="src-url">Alamat halaman</Label>
            <Input id="src-url" className="h-10" type="url" value={url} placeholder="https://tokoanda.com/syarat-ketentuan" onChange={(e) => setUrl(e.target.value)} />
            <p className="text-xs text-muted-foreground">Isi utama halaman diambil otomatis. Pakai "Ambil ulang" jika halaman berubah.</p>
          </TabsContent>
        </Tabs>
        <DialogFooter>
          <Button onClick={submit} disabled={busy}>
            {busy ? 'Memproses…' : 'Tambah'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
