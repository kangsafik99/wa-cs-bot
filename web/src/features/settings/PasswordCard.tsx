import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { qk } from '@/lib/queries'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card } from '@/components/layout/Placeholder'

export function PasswordCard() {
  const qc = useQueryClient()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (next.length < 8) return toast.error('Password baru minimal 8 karakter')
    if (next !== confirmPw) return toast.error('Konfirmasi password tidak sama')
    setBusy(true)
    try {
      await api('/auth/password', { body: { current, next } })
      toast.success('Password diganti. Silakan masuk lagi.')
      qc.clear()
      qc.setQueryData(qk.me, { authed: false })
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Password admin" desc="Mengganti password akan mengeluarkan semua sesi login.">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-3">
        {([
          ['pw-cur', 'Password sekarang', current, setCurrent, 'current-password'],
          ['pw-new', 'Password baru', next, setNext, 'new-password'],
          ['pw-cfm', 'Ulangi password baru', confirmPw, setConfirmPw, 'new-password'],
        ] as const).map(([id, label, value, set, ac]) => (
          <div key={id} className="flex flex-col gap-1.5">
            <Label htmlFor={id}>{label}</Label>
            <Input id={id} type="password" autoComplete={ac} value={value} onChange={(e) => set(e.target.value)} className="h-10" required />
          </div>
        ))}
        <Button type="submit" className="h-10 sm:col-span-3 sm:justify-self-start" disabled={busy}>
          {busy ? 'Menyimpan…' : 'Ganti password'}
        </Button>
      </form>
    </Card>
  )
}
