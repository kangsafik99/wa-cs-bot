// "Uji tanya": admin mengetik pertanyaan → potongan knowledge yang ditemukan + draf jawaban agen.
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { cn } from 'cn'
import { api } from '@/lib/api'
import type { TestAskResult } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card } from '@/components/layout/Placeholder'
import { SectionLabel, score } from './parts'

const SENTIMENT_LABEL = { positif: 'Sentimen positif', netral: 'Sentimen netral', negatif: 'Sentimen negatif' } as const

export function TestAskCard({ className }: { className?: string }) {
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<TestAskResult | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!q.trim()) return
    setBusy(true)
    setErr(null)
    try {
      setRes(await api<TestAskResult>('/knowledge/test', { body: { question: q } }))
    } catch (e) {
      setErr((e as Error).message)
      setRes(null)
    } finally {
      setBusy(false)
    }
  }

  const used = new Set(res?.draft?.sources ?? [])

  return (
    <Card title="Uji tanya" className={className}>
      <form onSubmit={submit} className="flex gap-2">
        <Input aria-label="Pertanyaan uji" placeholder="mis. Bisa bayar pakai cicilan?" className="h-10" value={q} onChange={(e) => setQ(e.target.value)} maxLength={2000} />
        <Button type="submit" className="h-10 bg-foreground hover:bg-foreground/90" disabled={busy || !q.trim()}>
          {busy ? 'Menguji…' : 'Uji'}
        </Button>
      </form>
      {err && <p className="text-sm text-danger">{err}</p>}
      {busy && <p className="text-sm text-muted-foreground">Mencari knowledge dan membuat draf…</p>}
      {res && !busy && (
        <>
          <div className="flex items-center gap-2">
            <SectionLabel>Potongan ditemukan</SectionLabel>
            <span className="ml-auto text-[11px] text-muted-foreground">
              {res.searchMode === 'hybrid' ? 'embedding + kata kunci' : res.searchMode === 'embedding' ? 'embedding' : 'kata kunci (FTS5)'}
            </span>
          </div>
          {res.searchWarning && <p className="text-xs text-warn-fg">{res.searchWarning}</p>}
          {res.chunks.length === 0 && <p className="text-sm text-muted-foreground">Tidak ada potongan yang cocok.</p>}
          {res.chunks.map((c) => (
            <div
              key={c.chunkId}
              className={cn('rounded-xl border bg-[#FAFAFC] px-3 py-2.5 text-[13px] leading-relaxed', used.has(String(c.chunkId)) ? 'border-primary/40' : 'border-[#F0F0F5]')}
            >
              <div className="mb-1 flex justify-between gap-2 text-xs text-muted-foreground">
                <span className="truncate">
                  {c.sourceTitle} · #{c.idx + 1}
                  {used.has(String(c.chunkId)) && ' · dipakai'}
                </span>
                <strong className="text-accent-foreground">{score(c.score)}</strong>
              </div>
              <p className="line-clamp-3 whitespace-pre-wrap">{c.text}</p>
            </div>
          ))}

          <SectionLabel>Draf jawaban agen</SectionLabel>
          {res.ok && res.draft ? (
            <>
              <div className="rounded-[14px_14px_4px_14px] bg-accent px-3.5 py-3 text-sm leading-relaxed whitespace-pre-wrap">
                {res.draft.reply || <em className="text-muted-foreground">(kosong, agen meminta manusia)</em>}
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {res.draft.grounded ? (
                  <span className="rounded-md bg-[#E8F6EE] px-2 py-0.5 font-semibold text-[#15803D]">Berdasar knowledge ✓</span>
                ) : (
                  <span className="rounded-md bg-warn-bg px-2 py-0.5 font-semibold text-warn-fg">Tidak berdasar knowledge</span>
                )}
                <span className="rounded-md bg-[#F1F1F5] px-2 py-0.5">Keyakinan {score(res.draft.confidence)}</span>
                <span className="rounded-md bg-[#F1F1F5] px-2 py-0.5">{SENTIMENT_LABEL[res.draft.sentiment]}</span>
                {res.draft.topics.map((t) => (
                  <span key={t} className="rounded-md bg-[#F1F1F5] px-2 py-0.5">
                    {t}
                  </span>
                ))}
                {res.draft.needs_human && <span className="rounded-md bg-human-bg px-2 py-0.5 font-semibold text-human-fg">Perlu manusia</span>}
              </div>
              {res.draft.reason && <p className="text-xs text-muted-foreground">Alasan: {res.draft.reason}</p>}
              <p className="text-xs text-muted-foreground">
                Dijawab oleh {res.provider?.label} · {res.model}
                {res.attempts && res.attempts.filter((a) => !a.ok).length > 0 && ` (setelah ${res.attempts.filter((a) => !a.ok).length} provider gagal/dilewati)`}
              </p>
            </>
          ) : (
            <div className="rounded-xl bg-warn-bg px-3 py-2.5 text-sm text-warn-fg">
              {res.kind === 'none_configured' ? (
                <>
                  Provider AI belum diatur. <Link to="/pengaturan#provider-ai">Atur di Pengaturan</Link> untuk melihat draf jawaban.
                </>
              ) : (
                <>
                  Draf gagal dibuat: {res.error}
                  {res.attempts && res.attempts.length > 0 && (
                    <ul className="mt-1 list-disc pl-4 text-xs">
                      {res.attempts.map((a, i) => (
                        <li key={i}>
                          {a.label}: {a.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </Card>
  )
}
