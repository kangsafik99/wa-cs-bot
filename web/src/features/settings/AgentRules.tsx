// Pengaturan fase 6: aturan pengecualian (mode Otomatis), handover ke CS, menu CS angka.
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react'
import { api } from '@/lib/api'
import { qk, useGuardrails, useHandoverSettings, useMenuSettings } from '@/lib/queries'
import type { Guardrails, HandoverSettings, MenuItem, MenuSettings } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Card } from '@/components/layout/Placeholder'

/** Daftar kata kunci sebagai chip. Enter atau koma menambah. */
export function KeywordInput({ id, label, hint, value, onChange, placeholder }: {
  id: string
  label: string
  hint?: string
  value: string[]
  onChange: (v: string[]) => void
  placeholder?: string
}) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const parts = draft.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)
    if (parts.length) onChange([...value, ...parts.filter((p) => !value.includes(p))])
    setDraft('')
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-card p-1.5 focus-within:ring-2 focus-within:ring-ring/40">
        {value.map((k) => (
          <span key={k} className="inline-flex items-center gap-1 rounded-full bg-muted py-0.5 pr-1 pl-2.5 text-xs">
            {k}
            <button type="button" className="rounded-full p-0.5 hover:bg-card" aria-label={`Hapus ${k}`} onClick={() => onChange(value.filter((x) => x !== k))}>
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          placeholder={value.length ? 'tambah…' : placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              add()
            } else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1))
          }}
          onBlur={add}
          className="h-7 min-w-28 flex-1 bg-transparent px-1.5 text-sm outline-none"
        />
      </div>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  )
}

export function SaveRow({ dirty, busy, onReset, onSave }: { dirty: boolean; busy: boolean; onReset: () => void; onSave: () => void }) {
  return (
    <div className="flex justify-end gap-2">
      {dirty && (
        <Button variant="ghost" onClick={onReset} disabled={busy}>
          Batalkan
        </Button>
      )}
      <Button onClick={onSave} disabled={!dirty || busy}>
        {busy ? 'Menyimpan…' : 'Simpan'}
      </Button>
    </div>
  )
}

/** State form yang disalin dari data server + simpan via PUT. */
export function useForm<T>(data: T | undefined, path: string, key: readonly unknown[], okMsg: string) {
  const qc = useQueryClient()
  const [form, setForm] = useState<T | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (data) setForm(data)
  }, [data])
  const dirty = !!form && !!data && JSON.stringify(form) !== JSON.stringify(data)
  const save = async () => {
    setBusy(true)
    try {
      const r = await api<{ settings: T }>(path, { method: 'PUT', body: form })
      setForm(r.settings)
      await qc.invalidateQueries({ queryKey: key })
      toast.success(okMsg)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { form, setForm, dirty, busy, save, reset: () => data && setForm(data) }
}

export function RuleSwitch({ id, label, hint, checked, onChange }: { id: string; label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <Label htmlFor={id}>{label}</Label>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

// ---------- aturan pengecualian ----------
export function GuardrailsCard() {
  const { data } = useGuardrails()
  const f = useForm<Guardrails>(data?.settings, '/agent/guardrails', qk.guardrails, 'Aturan pengecualian disimpan')
  const g = f.form
  const set = <K extends keyof Guardrails>(k: K, v: Guardrails[K]) => f.setForm((s) => (s ? { ...s, [k]: v } : s))
  return (
    <Card
      id="pengecualian"
      title="Aturan pengecualian"
      desc="Di mode Otomatis, draf yang kena salah satu aturan ini tidak dikirim, tetapi masuk antrian persetujuan disertai alasannya."
    >
      {!g ? (
        <Skeleton className="h-48" />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-2">
            <RuleSwitch id="g-grounded" label="Tidak berdasar knowledge" hint="Draf berisi fakta yang tidak ada di knowledge" checked={g.requireGrounded} onChange={(v) => set('requireGrounded', v)} />
            <RuleSwitch id="g-human" label="Agen minta manusia" hint="Agen sendiri menandai perlu ditangani CS" checked={g.needsHuman} onChange={(v) => set('needsHuman', v)} />
            <RuleSwitch id="g-negative" label="Sentimen pelanggan negatif" checked={g.negativeSentiment} onChange={(v) => set('negativeSentiment', v)} />
            <RuleSwitch id="g-hot" label="Hot lead selalu butuh persetujuan" hint="Draf untuk kontak hot lead tidak dikirim otomatis" checked={g.hotLeadApproval} onChange={(v) => set('hotLeadApproval', v)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="g-conf">Ambang keyakinan minimal</Label>
            <div className="flex items-center gap-2">
              <Input
                id="g-conf"
                type="number"
                step={0.05}
                min={0}
                max={1}
                className="h-9 w-24"
                value={g.minConfidence}
                onChange={(e) => set('minConfidence', Number(e.target.value))}
              />
              <span className="text-[13px] text-muted-foreground">0–1. Draf dengan keyakinan di bawah ini masuk antrian.</span>
            </div>
          </div>
          <KeywordInput id="g-keywords" label="Kata kunci terlarang di pesan pelanggan" value={g.keywords} onChange={(v) => set('keywords', v)} hint="Dicocokkan per kata utuh, tanpa beda huruf besar/kecil." placeholder="refund" />
          <KeywordInput id="g-topics" label="Tema sensitif" value={g.topics} onChange={(v) => set('topics', v)} hint="Dicocokkan dengan topik yang dikenali agen di draf." placeholder="komplain" />
          <SaveRow dirty={f.dirty} busy={f.busy} onReset={f.reset} onSave={f.save} />
        </div>
      )}
    </Card>
  )
}

// ---------- handover ----------
export function HandoverCard() {
  const { data } = useHandoverSettings()
  const f = useForm<HandoverSettings>(data?.settings, '/agent/handover', qk.handover, 'Pengaturan handover disimpan')
  const h = f.form
  return (
    <Card
      id="handover"
      title="Handover ke CS manusia"
      desc="Saat pelanggan mengetik salah satu kata kunci ini, chat dialihkan ke manusia: agen berhenti membalas, lalu dashboard dan Telegram diberi tahu. Bot tidak mengirim pesan apa pun ke pelanggan."
    >
      {!h ? (
        <Skeleton className="h-32" />
      ) : (
        <div className="flex flex-col gap-4">
          <KeywordInput id="h-keywords" label="Kata kunci handover" value={h.keywords} onChange={(v) => f.setForm({ ...h, keywords: v })} hint="Per kata utuh: “admin” tidak cocok dengan “administrasi”." placeholder="admin" />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="h-return">Kembali ke agen jika CS tidak aktif selama</Label>
            <div className="flex items-center gap-2">
              <Input id="h-return" type="number" min={0} className="h-9 w-24" value={h.autoReturnMin} onChange={(e) => f.setForm({ ...h, autoReturnMin: Number(e.target.value) })} />
              <span className="text-[13px] text-muted-foreground">menit. Isi 0 agar hanya kembali lewat tombol “Kembalikan ke agen”.</span>
            </div>
          </div>
          <SaveRow dirty={f.dirty} busy={f.busy} onReset={f.reset} onSave={f.save} />
        </div>
      )}
    </Card>
  )
}

// ---------- menu CS angka ----------
export function MenuCard() {
  const { data } = useMenuSettings()
  const f = useForm<MenuSettings>(data?.settings, '/agent/menu', qk.menu, 'Menu disimpan')
  const m = f.form
  const set = <K extends keyof MenuSettings>(k: K, v: MenuSettings[K]) => f.setForm((s) => (s ? { ...s, [k]: v } : s))
  const setItem = (i: number, patch: Partial<MenuItem>) => m && set('items', m.items.map((it, n) => (n === i ? { ...it, ...patch } : it)))
  const move = (i: number, d: -1 | 1) => {
    if (!m) return
    const items = [...m.items]
    ;[items[i], items[i + d]] = [items[i + d], items[i]]
    set('items', items)
  }
  const preview = m
    ? [m.header, m.header ? '' : null, ...m.items.map((it, n) => `${n + 1}. ${it.label || '…'}`), m.footer ? '' : null, m.footer || null].filter((l) => l !== null).join('\n')
    : ''

  return (
    <Card
      id="menu"
      title="Menu CS angka"
      desc="Opsional. Pelanggan mengetik kata kunci untuk melihat daftar bernomor, lalu membalas angka. Bukan AI, jadi berjalan di semua mode dan diproses sebelum agen."
      right={m && <Switch aria-label="Aktifkan menu" checked={m.enabled} onCheckedChange={(v) => set('enabled', v)} />}
    >
      {!m ? (
        <Skeleton className="h-48" />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="m-keyword">Kata kunci</Label>
                  <Input id="m-keyword" className="h-9 w-36" value={m.keyword} onChange={(e) => set('keyword', e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="m-window">Angka berlaku selama</Label>
                  <div className="flex items-center gap-2">
                    <Input id="m-window" type="number" min={1} className="h-9 w-20" value={m.windowMin} onChange={(e) => set('windowMin', Number(e.target.value))} />
                    <span className="text-[13px] text-muted-foreground">menit</span>
                  </div>
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="m-header">Pembuka</Label>
                <Textarea id="m-header" rows={2} value={m.header} onChange={(e) => set('header', e.target.value)} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="m-footer">Penutup (opsional)</Label>
                <Input id="m-footer" className="h-9" value={m.footer} onChange={(e) => set('footer', e.target.value)} />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Pratinjau di WhatsApp</span>
              <div className="flex-1 rounded-xl bg-[#FAFAFC] p-3">
                <div className="max-w-[90%] rounded-[16px_16px_4px_16px] bg-accent px-3.5 py-2.5 text-sm whitespace-pre-wrap" data-testid="menu-preview">
                  {preview}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Pilihan</span>
            {m.items.map((it, i) => (
              <div key={i} className="flex flex-col gap-2 rounded-xl border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-6 text-sm font-semibold tabular-nums">{i + 1}.</span>
                  <Input aria-label={`Label pilihan ${i + 1}`} className="h-9 min-w-40 flex-1" value={it.label} placeholder="mis. Jam buka" onChange={(e) => setItem(i, { label: e.target.value })} />
                  <Select value={it.action} onValueChange={(v) => setItem(i, { action: v as MenuItem['action'] })}>
                    <SelectTrigger aria-label={`Aksi pilihan ${i + 1}`} className="h-9 w-44">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="reply">Kirim jawaban tetap</SelectItem>
                      <SelectItem value="handover">Hubungkan ke CS</SelectItem>
                    </SelectContent>
                  </Select>
                  <div className="flex">
                    <Button variant="ghost" size="icon" aria-label="Naikkan" disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp />
                    </Button>
                    <Button variant="ghost" size="icon" aria-label="Turunkan" disabled={i === m.items.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown />
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={`Hapus pilihan ${i + 1}`} onClick={() => set('items', m.items.filter((_, n) => n !== i))}>
                      <Trash2 />
                    </Button>
                  </div>
                </div>
                {it.action === 'reply' ? (
                  <Textarea aria-label={`Jawaban pilihan ${i + 1}`} rows={2} value={it.reply} placeholder="Jawaban yang dikirim ke pelanggan" onChange={(e) => setItem(i, { reply: e.target.value })} />
                ) : (
                  <p className="pl-8 text-xs text-muted-foreground">Chat dialihkan ke CS manusia tanpa balasan dari bot.</p>
                )}
              </div>
            ))}
            <Button variant="outline" className="self-start" onClick={() => set('items', [...m.items, { label: '', action: 'reply', reply: '' }])} disabled={m.items.length >= 20}>
              <Plus /> Tambah pilihan
            </Button>
          </div>
          <SaveRow dirty={f.dirty} busy={f.busy} onReset={f.reset} onSave={f.save} />
        </div>
      )}
    </Card>
  )
}
