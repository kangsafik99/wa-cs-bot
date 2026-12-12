// Kartu "Notifikasi Telegram": token (tersamar), chat ID, jenis notifikasi, pengingat draf,
// tombol "Deteksi chat ID" dan "Kirim tes".
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Plus, Radar, Send, X } from 'lucide-react'
import { api } from '@/lib/api'
import { qk, useTelegram } from '@/lib/queries'
import type { TelegramSettings, TelegramType } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { Card } from '@/components/layout/Placeholder'

interface DetectedChat { id: string; name: string; type: string; username: string | null }

export function TelegramSettingsCard() {
  const qc = useQueryClient()
  const { data, isLoading } = useTelegram()
  const [form, setForm] = useState<TelegramSettings | null>(null)
  const [token, setToken] = useState('')
  const [newId, setNewId] = useState('')
  const [busy, setBusy] = useState<'' | 'save' | 'test' | 'detect'>('')
  const [detected, setDetected] = useState<{ bot: string | null; chats: DetectedChat[] } | null>(null)

  useEffect(() => {
    if (data && !form) setForm(data.settings)
  }, [data, form])

  if (isLoading || !data || !form) {
    return (
      <Card id="telegram" title="Notifikasi Telegram">
        <Skeleton className="h-40" />
      </Card>
    )
  }

  const s = data.settings
  const set = <K extends keyof TelegramSettings>(k: K, v: TelegramSettings[K]) => setForm((f) => (f ? { ...f, [k]: v } : f))
  const dirty =
    token.trim() !== '' ||
    JSON.stringify({ e: form.enabled, c: form.chatIds, t: form.types, r: form.reminder }) !==
      JSON.stringify({ e: s.enabled, c: s.chatIds, t: s.types, r: s.reminder })

  const addId = (id: string) => {
    const v = id.trim()
    if (!v) return
    if (!/^(-?\d+|@[A-Za-z0-9_]{4,})$/.test(v)) return toast.error('Chat ID berupa angka (mis. 123456789 atau -100…) atau @username kanal')
    if (!form.chatIds.includes(v)) set('chatIds', [...form.chatIds, v])
    setNewId('')
  }

  async function save() {
    setBusy('save')
    try {
      const r = await api<{ settings: TelegramSettings }>('/telegram/settings', {
        method: 'PUT',
        body: { enabled: form!.enabled, chatIds: form!.chatIds, types: form!.types, reminder: form!.reminder, ...(token.trim() ? { token: token.trim() } : {}) },
      })
      qc.setQueryData(qk.telegram, { ...data!, settings: r.settings })
      setForm(r.settings)
      setToken('')
      toast.success('Pengaturan Telegram disimpan')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  async function test() {
    setBusy('test')
    try {
      const r = await api<{ ok: boolean; sent: number; total: number; results: { chatId: string; ok: boolean; error?: string }[] }>('/telegram/test', {
        body: { ...(token.trim() ? { token: token.trim() } : {}), chatIds: form!.chatIds },
      })
      if (r.total === 0) toast.error('Isi bot token dan minimal satu chat ID dulu')
      else if (r.ok) toast.success(`Pesan tes terkirim ke ${r.sent} dari ${r.total} chat`)
      else toast.error(`Gagal kirim: ${r.results.find((x) => x.error)?.error || 'tidak diketahui'}`)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  async function detect() {
    setBusy('detect')
    try {
      const r = await api<{ bot: { username: string | null }; chats: DetectedChat[] }>('/telegram/detect', {
        body: token.trim() ? { token: token.trim() } : {},
      })
      setDetected({ bot: r.bot.username, chats: r.chats })
      if (!r.chats.length) toast.message('Belum ada chat. Kirim /start ke bot, lalu klik Deteksi lagi.')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy('')
    }
  }

  const status = s.configured
    ? s.enabled
      ? { text: 'Terhubung', cls: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' }
      : { text: 'Nonaktif', cls: 'bg-muted text-muted-foreground', dot: 'bg-muted-foreground' }
    : { text: 'Belum diatur', cls: 'bg-amber-50 text-amber-700', dot: 'bg-amber-500' }

  return (
    <Card
      id="telegram"
      title="Notifikasi Telegram"
      desc="Draf baru, pengingat, handover, AI gagal, dan koneksi WA dikirim ke chat Telegram ini. Gagal kirim tidak mengganggu bot."
      right={
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${status.cls}`}>
          <span className={`size-1.5 rounded-full ${status.dot}`} />
          {status.text}
        </span>
      }
    >
      <div className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5">
        <Label htmlFor="tg-enabled" className="text-sm">Kirim notifikasi ke Telegram</Label>
        <Switch id="tg-enabled" checked={form.enabled} onCheckedChange={(v) => set('enabled', v)} />
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tg-token">Bot token</Label>
          <Input
            id="tg-token"
            type="password"
            autoComplete="off"
            className="h-10"
            value={token}
            placeholder={s.hasToken ? `${s.tokenMasked} (kosongkan agar tetap)` : '123456:ABC-…'}
            onChange={(e) => setToken(e.target.value)}
          />
          <span className="text-xs text-muted-foreground">Dari @BotFather. Disimpan di database, tampil tersamar.</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tg-chat">Chat ID</Label>
          <div className="flex gap-2">
            <Input
              id="tg-chat"
              className="h-10"
              value={newId}
              placeholder="mis. 123456789"
              onChange={(e) => setNewId(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addId(newId))}
            />
            <Button type="button" variant="outline" className="h-10" onClick={() => addId(newId)} aria-label="Tambah chat ID">
              <Plus className="size-4" />
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {form.chatIds.length === 0 && <span className="text-xs text-muted-foreground">Belum ada chat ID. Pakai "Deteksi chat ID".</span>}
            {form.chatIds.map((id) => (
              <span key={id} className="inline-flex items-center gap-1 rounded-full border bg-muted/40 py-0.5 pl-2.5 pr-1 text-xs">
                {id}
                <button type="button" className="rounded-full p-0.5 hover:bg-muted" aria-label={`Hapus ${id}`} onClick={() => set('chatIds', form.chatIds.filter((x) => x !== id))}>
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={detect} disabled={!!busy || (!s.hasToken && !token.trim())}>
          <Radar className="size-4" /> {busy === 'detect' ? 'Mendeteksi…' : 'Deteksi chat ID'}
        </Button>
        <Button type="button" variant="outline" onClick={test} disabled={!!busy || (!s.hasToken && !token.trim()) || form.chatIds.length === 0}>
          <Send className="size-4" /> {busy === 'test' ? 'Mengirim…' : 'Kirim tes'}
        </Button>
      </div>

      {detected && (
        <div className="rounded-xl border bg-muted/30 p-3 text-[13px]">
          <p className="mb-2 text-muted-foreground">
            Kirim <b>/start</b> ke {detected.bot ? <b>@{detected.bot}</b> : 'bot'} dari akun atau grup tujuan, lalu klik Deteksi lagi. Klik chat untuk menambahkan.
          </p>
          {detected.chats.length === 0 ? (
            <p className="text-muted-foreground">Belum ada chat ditemukan.</p>
          ) : (
            <div className="flex flex-col gap-1">
              {detected.chats.map((c) => {
                const added = form.chatIds.includes(c.id)
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={added}
                    onClick={() => addId(c.id)}
                    className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-left hover:border-primary/40 disabled:opacity-60"
                  >
                    <span className="font-medium">{c.name}</span>
                    <span className="text-xs text-muted-foreground">{c.type} · {c.id}</span>
                    <span className="ml-auto text-xs text-primary">{added ? 'Sudah ditambah' : 'Tambah'}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Jenis notifikasi</span>
        <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
          {(Object.entries(data.types) as [TelegramType, string][]).map(([k, label]) => (
            <label key={k} className="flex items-center gap-2.5 text-[13px]">
              <input
                type="checkbox"
                className="size-4 accent-[#5046E5]"
                checked={form.types[k] !== false}
                onChange={(e) => set('types', { ...form.types, [k]: e.target.checked })}
              />
              {label}
            </label>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Pengingat draf menunggu</span>
        <div className="flex flex-wrap items-end gap-3">
          {([
            ['tg-after', 'Pertama setelah', 'afterMin', 'menit'],
            ['tg-every', 'Ulangi tiap', 'everyMin', 'menit'],
            ['tg-max', 'Maksimal', 'max', 'kali'],
          ] as const).map(([id, label, key, suffix]) => (
            <div key={id} className="flex flex-col gap-1.5">
              <Label htmlFor={id} className="text-xs">{label}</Label>
              <div className="flex items-center gap-2">
                <Input
                  id={id}
                  type="number"
                  min={key === 'max' ? 0 : 1}
                  className="h-9 w-20"
                  value={form.reminder[key]}
                  onChange={(e) => set('reminder', { ...form.reminder, [key]: Number(e.target.value) })}
                />
                <span className="text-[13px] text-muted-foreground">{suffix}</span>
              </div>
            </div>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">Draf tetap menunggu tanpa batas waktu. Pengingat hanya dikirim ke Telegram. Isi 0 di "Maksimal" untuk mematikan pengingat.</span>
      </div>

      <div className="flex gap-2">
        {dirty && (
          <Button variant="ghost" onClick={() => (setForm(s), setToken(''))} disabled={!!busy}>Batal</Button>
        )}
        <Button onClick={save} disabled={!dirty || !!busy}>{busy === 'save' ? 'Menyimpan…' : 'Simpan'}</Button>
      </div>
    </Card>
  )
}
