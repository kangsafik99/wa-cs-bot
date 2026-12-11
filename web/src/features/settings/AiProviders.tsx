// Pengaturan "Provider AI & urutan cadangan" + embedding (sesuai kanvas Pengaturan).
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from 'cn'
import { api } from '@/lib/api'
import { qk, useAiSettings, useKnowledge } from '@/lib/queries'
import type { AiProvider, AiSettings, EmbeddingSettings, ProviderType } from '@/lib/types'
import { useNow } from '@/lib/realtime'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Card } from '@/components/layout/Placeholder'

const TYPE_LABEL: Record<ProviderType, string> = { claude: 'Claude (Anthropic)', openai: 'OpenAI', custom: 'Custom (kompatibel OpenAI)' }

const CUSTOM_PRESETS = [
  ['OpenRouter', 'https://openrouter.ai/api/v1'],
  ['Groq', 'https://api.groq.com/openai/v1'],
  ['Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai/'],
  ['DeepSeek', 'https://api.deepseek.com/v1'],
  ['Ollama', 'http://localhost:11434/v1'],
] as const

/** Bentuk yang dikirim ke PUT /ai/providers (apiKey hanya jika diganti). */
const toPayload = (p: AiProvider, apiKey?: string) => ({
  id: p.id,
  type: p.type,
  label: p.label,
  model: p.model,
  baseUrl: p.baseUrl,
  timeoutSec: p.timeoutSec,
  enabled: p.enabled,
  ...(apiKey !== undefined ? { apiKey } : {}),
})

export function AiProvidersCard() {
  const qc = useQueryClient()
  const { data, isLoading } = useAiSettings()
  const now = useNow(15_000)
  const [editing, setEditing] = useState<AiProvider | 'new' | null>(null)
  const [embedOpen, setEmbedOpen] = useState(false)

  const saveChain = async (list: ReturnType<typeof toPayload>[], msg?: string) => {
    const res = await api<AiSettings>('/ai/providers', { method: 'PUT', body: { providers: list } })
    qc.setQueryData(qk.aiSettings, res)
    qc.invalidateQueries({ queryKey: qk.overview })
    if (msg) toast.success(msg)
  }

  const move = async (i: number, dir: -1 | 1) => {
    if (!data) return
    const list = data.providers.map((p) => toPayload(p))
    const j = i + dir
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    try {
      await saveChain(list, 'Urutan disimpan')
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  if (isLoading || !data) {
    return (
      <Card title="Provider AI & urutan cadangan">
        <Skeleton className="h-24 w-full rounded-xl" />
      </Card>
    )
  }

  const firstEnabled = data.providers.find((p) => p.enabled)?.id
  const health = new Map(data.health.providers.map((h) => [h.id, h]))

  return (
    <Card
      title="Provider AI & urutan cadangan"
      desc="Kalau provider teratas gagal, timeout, atau kena limit, agen mencoba yang berikutnya. Kalau semua gagal, chat diserahkan ke manusia."
      className="scroll-mt-20"
    >
      <div id="provider-ai" className="flex flex-col gap-2">
        {data.providers.length === 0 && (
          <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
            Belum ada provider. Tambahkan minimal satu (misalnya Claude atau OpenAI) agar agen bisa membuat draf dan fitur "Uji tanya" berjalan.
          </div>
        )}
        {data.providers.map((p, i) => {
          const h = health.get(p.id)
          const restMin = h?.restUntil ? Math.max(1, Math.ceil((h.restUntil - now) / 60_000)) : 0
          return (
            <div key={p.id} className={cn('flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2.5', !p.enabled && 'opacity-60')}>
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  {p.label}
                  {p.id === firstEnabled && <span className="rounded-md bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-accent-foreground">Utama</span>}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {TYPE_LABEL[p.type]} · {p.model} · timeout {p.timeoutSec} dtk{!p.hasKey && p.type !== 'custom' ? ' · API key belum diisi' : ''}
                </div>
                {h?.lastError && h.status !== 'ok' && <div className="mt-0.5 truncate text-xs text-danger" title={h.lastError.message}>{h.lastError.message}</div>}
              </div>
              <span
                className={cn(
                  'text-xs font-semibold',
                  !p.enabled ? 'text-muted-foreground' : h?.status === 'resting' ? 'text-warn-fg' : h?.status === 'failing' ? 'text-danger' : 'text-[#15803D]',
                )}
              >
                {!p.enabled ? 'Nonaktif' : h?.status === 'resting' ? `● Diistirahatkan ${restMin} mnt` : h?.status === 'failing' ? '● Gagal' : '● Normal'}
              </span>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Naikkan ${p.label}`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp />
                </Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Turunkan ${p.label}`} disabled={i === data.providers.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown />
                </Button>
                <Button variant="outline" size="sm" onClick={() => setEditing(p)}>
                  Atur
                </Button>
              </div>
            </div>
          )
        })}
        <Button variant="outline" className="self-start" onClick={() => setEditing('new')} disabled={data.providers.length >= 10}>
          <Plus /> Tambah provider
        </Button>
      </div>

      <OptionsRow settings={data} />

      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/60 px-3 py-2.5 text-sm">
        <span className="font-semibold">Embedding:</span>
        <span className="text-[#3A3A47]">
          {data.embedding.active
            ? `${data.embedding.type === 'openai' ? 'OpenAI' : 'Custom'} · ${data.embedding.model} (pencarian hybrid)`
            : 'Tidak aktif, pencarian knowledge memakai kata kunci (FTS5)'}
        </span>
        <Button variant="outline" size="sm" className="ml-auto" onClick={() => setEmbedOpen(true)}>
          Atur
        </Button>
      </div>

      {editing && (
        <ProviderDialog
          provider={editing === 'new' ? null : editing}
          settings={data}
          onClose={() => setEditing(null)}
          onSave={async (list, msg) => {
            await saveChain(list, msg)
            setEditing(null)
          }}
        />
      )}
      {embedOpen && <EmbeddingDialog embedding={data.embedding} onClose={() => setEmbedOpen(false)} />}
    </Card>
  )
}

function OptionsRow({ settings }: { settings: AiSettings }) {
  const qc = useQueryClient()
  const [temp, setTemp] = useState(String(settings.options.temperature))
  const [brk, setBrk] = useState(String(settings.options.breakerMinutes))
  useEffect(() => {
    setTemp(String(settings.options.temperature))
    setBrk(String(settings.options.breakerMinutes))
  }, [settings.options.temperature, settings.options.breakerMinutes])
  const dirty = temp !== String(settings.options.temperature) || brk !== String(settings.options.breakerMinutes)

  const save = async () => {
    try {
      const res = await api<AiSettings>('/ai/options', { method: 'PUT', body: { temperature: Number(temp), breakerMinutes: Number(brk) } })
      qc.setQueryData(qk.aiSettings, res)
      toast.success('Disimpan')
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ai-temp">Temperature</Label>
        <Input id="ai-temp" type="number" step="0.1" min="0" max="2" className="h-9 w-28" value={temp} onChange={(e) => setTemp(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ai-brk">Istirahatkan provider gagal (menit)</Label>
        <Input id="ai-brk" type="number" min="1" max="120" className="h-9 w-28" value={brk} onChange={(e) => setBrk(e.target.value)} />
      </div>
      {dirty && (
        <Button size="sm" className="h-9" onClick={save}>
          Simpan
        </Button>
      )}
      <p className="basis-full text-xs text-muted-foreground">Temperature dipakai OpenAI/custom. Model Claude terbaru tidak menerima temperature, jadi diabaikan untuk Claude.</p>
    </div>
  )
}

function ProviderDialog({ provider, settings, onClose, onSave }: {
  provider: AiProvider | null
  settings: AiSettings
  onClose: () => void
  onSave: (list: ReturnType<typeof toPayload>[], msg: string) => Promise<void>
}) {
  const [type, setType] = useState<ProviderType>(provider?.type ?? 'claude')
  const [label, setLabel] = useState(provider?.label ?? '')
  const [model, setModel] = useState(provider?.model ?? settings.defaultModels.claude)
  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? '')
  const [timeoutSec, setTimeoutSec] = useState(String(provider?.timeoutSec ?? 30))
  const [enabled, setEnabled] = useState(provider?.enabled ?? true)
  const [busy, setBusy] = useState(false)
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null)

  const changeType = (t: ProviderType) => {
    setType(t)
    if (!provider || provider.type !== t) setModel(settings.defaultModels[t] || '')
    setTest(null)
  }

  const draft = (): AiProvider => ({
    id: provider?.id ?? '',
    type,
    label: label.trim() || (type === 'claude' ? 'Claude' : type === 'openai' ? 'OpenAI' : 'Custom'),
    model: model.trim(),
    baseUrl: baseUrl.trim(),
    timeoutSec: Number(timeoutSec) || 30,
    enabled,
    hasKey: provider?.hasKey ?? false,
    apiKeyMasked: '',
  })

  const runTest = async () => {
    setTest(null)
    setBusy(true)
    try {
      const d = draft()
      const r = await api<{ ok: boolean; ms: number; model?: string; reply?: string; error?: string }>('/ai/providers/test', {
        body: { ...toPayload(d), id: provider?.id, apiKey: apiKey || undefined },
      })
      setTest(r.ok ? { ok: true, text: `Berhasil dalam ${(r.ms / 1000).toFixed(1)} dtk · model ${r.model}` } : { ok: false, text: r.error || 'Gagal' })
    } catch (err) {
      setTest({ ok: false, text: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const submit = async () => {
    const d = draft()
    if (!d.model) return toast.error('Nama model wajib diisi')
    if (type === 'custom' && !/^https?:\/\//.test(d.baseUrl)) return toast.error('Base URL wajib diisi untuk provider custom')
    if (!provider && type !== 'custom' && !apiKey) return toast.error('API key wajib diisi')
    const others = settings.providers.map((p) => toPayload(p))
    const mine = toPayload(d, apiKey ? apiKey : undefined)
    const list = provider ? others.map((p) => (p.id === provider.id ? mine : p)) : [...others, { ...mine, id: undefined as unknown as string }]
    setBusy(true)
    try {
      await onSave(list, provider ? 'Provider disimpan' : 'Provider ditambahkan')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!provider || !confirm(`Hapus provider ${provider.label}?`)) return
    setBusy(true)
    try {
      await onSave(settings.providers.filter((p) => p.id !== provider.id).map((p) => toPayload(p)), 'Provider dihapus')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{provider ? `Atur ${provider.label}` : 'Tambah provider AI'}</DialogTitle>
          <DialogDescription>API key disimpan di database dan hanya ditampilkan tersamar.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Jenis</Label>
            <Select value={type} onValueChange={(v) => changeType(v as ProviderType)}>
              <SelectTrigger className="h-10 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {settings.types.map((t) => (
                  <SelectItem key={t} value={t}>
                    {TYPE_LABEL[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="pv-label">Nama tampilan</Label>
              <Input id="pv-label" className="h-10" value={label} placeholder={type === 'custom' ? 'mis. Groq' : TYPE_LABEL[type]} onChange={(e) => setLabel(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pv-model">Model</Label>
              <Input id="pv-model" className="h-10" value={model} placeholder={settings.defaultModels[type] || 'nama model'} onChange={(e) => setModel(e.target.value)} />
            </div>
          </div>
          {type !== 'claude' && (
            <div className="grid gap-1.5">
              <Label htmlFor="pv-url">Base URL {type === 'openai' && <span className="font-normal text-muted-foreground">(opsional)</span>}</Label>
              <Input id="pv-url" className="h-10" value={baseUrl} placeholder={type === 'openai' ? 'kosongkan untuk api.openai.com' : 'https://…/v1'} onChange={(e) => setBaseUrl(e.target.value)} />
              {type === 'custom' && (
                <div className="flex flex-wrap gap-1.5">
                  {CUSTOM_PRESETS.map(([name, url]) => (
                    <button
                      key={name}
                      type="button"
                      className="rounded-md border px-2 py-0.5 text-xs hover:bg-muted"
                      onClick={() => {
                        setBaseUrl(url)
                        if (!label) setLabel(name)
                      }}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="pv-key">API key {type === 'custom' && <span className="font-normal text-muted-foreground">(opsional untuk Ollama)</span>}</Label>
            <Input
              id="pv-key"
              type="password"
              autoComplete="off"
              className="h-10"
              value={apiKey}
              placeholder={provider?.hasKey ? `Tersimpan: ${provider.apiKeyMasked} (kosongkan untuk tetap)` : 'Tempel API key'}
              onChange={(e) => setApiKey(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="pv-timeout">Timeout (detik)</Label>
              <Input id="pv-timeout" type="number" min="5" max="300" className="h-10 w-28" value={timeoutSec} onChange={(e) => setTimeoutSec(e.target.value)} />
            </div>
            <label className="flex h-10 items-center gap-2 text-sm">
              <Switch checked={enabled} onCheckedChange={setEnabled} />
              Aktif
            </label>
          </div>
          {test && (
            <div className={cn('rounded-lg px-3 py-2 text-sm', test.ok ? 'bg-[#E8F6EE] text-[#15803D]' : 'bg-[#FDECEC] text-[#B42318]')} role="status">
              {test.text}
            </div>
          )}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <div className="flex gap-2">
            {provider && (
              <Button variant="ghost" className="text-danger" onClick={remove} disabled={busy}>
                Hapus
              </Button>
            )}
            <Button variant="outline" onClick={runTest} disabled={busy}>
              Tes koneksi
            </Button>
          </div>
          <Button onClick={submit} disabled={busy}>
            {busy ? 'Menyimpan…' : 'Simpan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function EmbeddingDialog({ embedding, onClose }: { embedding: EmbeddingSettings; onClose: () => void }) {
  const qc = useQueryClient()
  const knowledge = useKnowledge()
  const [type, setType] = useState(embedding.type)
  const [model, setModel] = useState(embedding.model || 'text-embedding-3-small')
  const [baseUrl, setBaseUrl] = useState(embedding.baseUrl)
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null)
  const reindex = knowledge.data?.stats.reindex

  const body = () => ({ type, model, baseUrl, ...(apiKey ? { apiKey } : {}) })

  const runTest = async () => {
    setBusy(true)
    setTest(null)
    try {
      const r = await api<{ ok: boolean; ms: number; dimensions?: number; error?: string }>('/ai/embedding/test', { body: body() })
      setTest(r.ok ? { ok: true, text: `Berhasil · ${r.dimensions} dimensi · ${(r.ms / 1000).toFixed(1)} dtk` } : { ok: false, text: r.error || 'Gagal' })
    } catch (err) {
      setTest({ ok: false, text: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    setBusy(true)
    try {
      const r = await api<AiSettings & { modelChanged: boolean }>('/ai/embedding', { method: 'PUT', body: body() })
      qc.setQueryData(qk.aiSettings, r)
      qc.invalidateQueries({ queryKey: qk.knowledge })
      toast.success(r.modelChanged && type !== 'none' ? 'Disimpan. Klik "Bangun ulang index" agar knowledge memakai model baru.' : 'Disimpan')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const rebuild = async () => {
    try {
      await api('/knowledge/reindex', { body: {} })
      qc.invalidateQueries({ queryKey: qk.knowledge })
      toast.success('Index sedang dibangun ulang')
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Embedding knowledge</DialogTitle>
          <DialogDescription>
            Opsional. Tanpa embedding, pencarian memakai kata kunci (SQLite FTS5). Dengan embedding, pencarian menjadi hybrid (makna + kata kunci).
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Provider embedding</Label>
            <Select value={type} onValueChange={(v) => setType(v as EmbeddingSettings['type'])}>
              <SelectTrigger className="h-10 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Tidak aktif (FTS5 saja)</SelectItem>
                <SelectItem value="openai">OpenAI</SelectItem>
                <SelectItem value="custom">Custom (/embeddings kompatibel OpenAI)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {type !== 'none' && (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="em-model">Model</Label>
                <Input id="em-model" className="h-10" value={model} onChange={(e) => setModel(e.target.value)} />
              </div>
              {type === 'custom' && (
                <div className="grid gap-1.5">
                  <Label htmlFor="em-url">Base URL</Label>
                  <Input id="em-url" className="h-10" value={baseUrl} placeholder="https://…/v1" onChange={(e) => setBaseUrl(e.target.value)} />
                </div>
              )}
              <div className="grid gap-1.5">
                <Label htmlFor="em-key">API key</Label>
                <Input
                  id="em-key"
                  type="password"
                  autoComplete="off"
                  className="h-10"
                  value={apiKey}
                  placeholder={embedding.hasKey ? `Tersimpan: ${embedding.apiKeyMasked} (kosongkan untuk tetap)` : 'Tempel API key'}
                  onChange={(e) => setApiKey(e.target.value)}
                />
              </div>
            </>
          )}
          {test && (
            <div className={cn('rounded-lg px-3 py-2 text-sm', test.ok ? 'bg-[#E8F6EE] text-[#15803D]' : 'bg-[#FDECEC] text-[#B42318]')} role="status">
              {test.text}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm">
            <div className="mr-auto">
              <div className="font-semibold">Bangun ulang index</div>
              <div className="text-xs text-muted-foreground">
                {reindex?.running
                  ? `Sedang berjalan… ${reindex.done}/${reindex.total} potongan`
                  : knowledge.data?.stats.needsReindex
                    ? 'Sebagian potongan belum punya vektor untuk model saat ini.'
                    : 'Pakai setelah mengganti model embedding.'}
                {reindex?.error && <span className="block text-danger">{reindex.error}</span>}
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={rebuild} disabled={reindex?.running}>
              <RefreshCw className={cn(reindex?.running && 'animate-spin')} /> Bangun ulang
            </Button>
          </div>
        </div>
        <DialogFooter className="gap-2">
          {type !== 'none' && (
            <Button variant="outline" onClick={runTest} disabled={busy}>
              Tes koneksi
            </Button>
          )}
          <Button onClick={save} disabled={busy}>
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
