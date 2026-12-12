// Dialog "Import ekspor chat": upload .txt/.zip dari WhatsApp → pilih nama pengirim pihak bisnis → simpan contoh.
import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { FileUp } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from 'cn'
import { api } from '@/lib/api'
import { useIdentity } from '@/lib/queries'
import type { ImportDryRun, ImportPreview, ImportResult } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const fmtDate = (ts: number) => new Date(ts * 1000).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').trim()

export function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient()
  const identity = useIdentity()
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [names, setNames] = useState<string[]>([])
  const [dry, setDry] = useState<ImportDryRun | null>(null)
  const [dryError, setDryError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const reset = () => {
    setFile(null)
    setPreview(null)
    setNames([])
    setDry(null)
    setDryError(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  const close = (o: boolean) => {
    if (!o) reset()
    onOpenChange(o)
  }

  const upload = async () => {
    if (!file) return
    setBusy(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const p = await api<ImportPreview>('/learning/import/preview', { body: form })
      setPreview(p)
      // Tebakan awal: peserta yang namanya sama dengan nama bisnis di Identitas bisnis.
      const biz = fold(identity.data?.name || '')
      const guess = biz ? p.participants.filter((x) => fold(x.name).includes(biz) || biz.includes(fold(x.name))).map((x) => x.name) : []
      setNames(guess.length < p.participants.length ? guess : [])
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // Hitung perkiraan pasangan setiap pilihan nama berubah.
  useEffect(() => {
    if (!preview || !names.length) {
      setDry(null)
      setDryError(null)
      return
    }
    let cancelled = false
    const t = setTimeout(async () => {
      try {
        const r = await api<ImportDryRun>('/learning/import/commit', { body: { token: preview.token, businessNames: names, dryRun: true } })
        if (!cancelled) {
          setDry(r)
          setDryError(null)
        }
      } catch (err) {
        if (!cancelled) {
          setDry(null)
          setDryError((err as Error).message)
        }
      }
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [preview, names])

  const commit = async () => {
    if (!preview) return
    setBusy(true)
    try {
      const r = await api<ImportResult>('/learning/import/commit', { body: { token: preview.token, businessNames: names } })
      toast.success(`${r.inserted} contoh ditambahkan${r.duplicates ? `, ${r.duplicates} duplikat dilewati` : ''}`)
      qc.invalidateQueries({ queryKey: ['learning'] })
      close(false)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const toggle = (n: string) => setNames((cur) => (cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n]))

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>Import ekspor chat WhatsApp</DialogTitle>
          <DialogDescription>
            {preview ? 'Pilih nama pengirim yang merupakan pihak bisnis (CS / toko). Pengirim lain dianggap pelanggan.' : 'Balasan CS di chat lama dijadikan contoh supaya agen belajar gaya membalas.'}
          </DialogDescription>
        </DialogHeader>

        {!preview ? (
          <div className="flex flex-col gap-3 text-[13px]">
            <ol className="list-decimal space-y-1 rounded-xl bg-background p-3 pl-7 text-[#3A3A47]">
              <li>Di HP, buka chat pelanggan di WhatsApp.</li>
              <li>
                Ketuk menu <strong>⋮</strong> (Android) atau nama kontak (iPhone) → <strong>Lainnya</strong> → <strong>Ekspor chat</strong>.
              </li>
              <li>
                Pilih <strong>Tanpa media</strong>, lalu simpan file .txt atau .zip-nya dan upload di sini.
              </li>
            </ol>
            <label
              className={cn(
                'flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border border-dashed p-6 text-center hover:bg-muted/60 focus-within:ring-3 focus-within:ring-ring/50',
                file && 'border-primary bg-accent/40',
              )}
            >
              <FileUp className="size-6 text-muted-foreground" aria-hidden />
              <span className="font-medium">{file ? file.name : 'Pilih file .txt atau .zip'}</span>
              <span className="text-xs text-muted-foreground">Maks 50 MB. Media di dalam zip diabaikan.</span>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.zip,text/plain,application/zip"
                className="sr-only"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>
        ) : (
          <div className="flex flex-col gap-3 text-[13px]">
            <div className="rounded-xl bg-background px-3 py-2 text-xs text-[#3A3A47]">
              <strong className="font-semibold">{preview.filename}</strong> · {preview.messages.toLocaleString('id-ID')} pesan · {fmtDate(preview.firstTs)} – {fmtDate(preview.lastTs)}
            </div>
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1 text-xs font-semibold text-muted-foreground">Pengirim pihak bisnis</legend>
              {preview.participants.map((p) => (
                <label key={p.name} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 hover:bg-muted/60 has-[:checked]:border-primary has-[:checked]:bg-accent/40">
                  <input type="checkbox" className="size-4 accent-[#5046E5]" checked={names.includes(p.name)} onChange={() => toggle(p.name)} />
                  <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{p.count.toLocaleString('id-ID')} pesan</span>
                </label>
              ))}
            </fieldset>
            {dryError && <p className="text-xs text-danger">{dryError}</p>}
            {dry && (
              <div className="flex flex-col gap-2 rounded-xl border p-3">
                <p>
                  <strong>{dry.pairs.toLocaleString('id-ID')} pasangan</strong> tanya-jawab akan dibuat.
                  {dry.skipped > 0 && (
                    <span className="text-muted-foreground"> {dry.skipped} dilewati (dibalas lebih dari {dry.maxGapHours} jam kemudian, atau tanpa teks).</span>
                  )}
                </p>
                {dry.samples.map((s, i) => (
                  <div key={i} className="flex flex-col gap-0.5 rounded-lg bg-background p-2 text-xs">
                    <span className="line-clamp-2 whitespace-pre-line text-[#3A3A47]">
                      <span className="font-semibold text-muted-foreground">Pelanggan: </span>
                      {s.question}
                    </span>
                    <span className="line-clamp-2 whitespace-pre-line">
                      <span className="font-semibold text-accent-foreground">CS: </span>
                      {s.answer}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          {preview ? (
            <>
              <Button variant="outline" onClick={reset} disabled={busy}>
                Ganti file
              </Button>
              <Button onClick={commit} disabled={busy || !dry || dry.pairs === 0}>
                {busy ? 'Menyimpan…' : `Import ${dry ? dry.pairs.toLocaleString('id-ID') : ''} contoh`}
              </Button>
            </>
          ) : (
            <Button onClick={upload} disabled={!file || busy}>
              {busy ? 'Membaca file…' : 'Lanjut'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
