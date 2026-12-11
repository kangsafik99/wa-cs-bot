// "Identitas bisnis": selalu disertakan di prompt agen.
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { qk, useIdentity } from '@/lib/queries'
import type { BusinessIdentity } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Card } from '@/components/layout/Placeholder'

const EMPTY: BusinessIdentity = { name: '', hours: '', address: '', tone: '', extra: '' }

export function IdentityCard() {
  const qc = useQueryClient()
  const { data, isLoading } = useIdentity()
  const [form, setForm] = useState<BusinessIdentity>(EMPTY)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (data) setForm(data)
  }, [data])
  const dirty = data && JSON.stringify(form) !== JSON.stringify(data)
  const set = (k: keyof BusinessIdentity) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const save = async () => {
    setBusy(true)
    try {
      qc.setQueryData(qk.identity, await api<BusinessIdentity>('/knowledge/identity', { method: 'PUT', body: form }))
      toast.success('Identitas bisnis disimpan')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Identitas bisnis" desc="Selalu disertakan di setiap prompt agen, jadi isi yang singkat dan pasti benar.">
      {isLoading ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="id-name">Nama bisnis</Label>
            <Input id="id-name" className="h-10" value={form.name} onChange={set('name')} maxLength={200} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="id-hours">Jam buka</Label>
            <Input id="id-hours" className="h-10" value={form.hours} placeholder="mis. Senin–Sabtu 08.00–17.00 WIB" onChange={set('hours')} maxLength={500} />
          </div>
          <div className="grid gap-1.5 md:col-span-2">
            <Label htmlFor="id-addr">Alamat</Label>
            <Input id="id-addr" className="h-10" value={form.address} onChange={set('address')} maxLength={500} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="id-tone">Nada bicara umum</Label>
            <Textarea id="id-tone" rows={3} value={form.tone} placeholder='mis. Ramah, santai, panggil pelanggan "kak"' onChange={set('tone')} maxLength={1000} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="id-extra">Info penting lain</Label>
            <Textarea id="id-extra" rows={3} value={form.extra} placeholder="mis. Hanya melayani pengiriman Jabodetabek" onChange={set('extra')} maxLength={4000} />
          </div>
          {dirty && (
            <Button className="justify-self-start md:col-span-2" onClick={save} disabled={busy}>
              {busy ? 'Menyimpan…' : 'Simpan'}
            </Button>
          )}
        </div>
      )}
    </Card>
  )
}
