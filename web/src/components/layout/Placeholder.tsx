// Kerangka halaman untuk fitur yang belum dibangun (ditampilkan sesuai fase).
import { Construction } from 'lucide-react'
import { cn } from 'cn'
import { Skeleton } from '@/components/ui/skeleton'

export function PhaseNotice({ phase, children }: { phase: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-dashed border-[#C9C9D6] bg-card p-4 text-sm">
      <Construction className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
      <div>
        <div className="font-semibold">Segera hadir · {phase}</div>
        <div className="mt-0.5 text-muted-foreground">{children}</div>
      </div>
    </div>
  )
}

export function Card({ title, desc, children, className, right, id }: {
  id?: string
  title?: string
  desc?: string
  children?: React.ReactNode
  className?: string
  right?: React.ReactNode
}) {
  return (
    <section id={id} className={cn('flex scroll-mt-20 flex-col gap-3.5 rounded-2xl border bg-card p-5', className)}>
      {(title || right) && (
        <div className="flex items-start gap-2">
          <div className="mr-auto">
            {title && <h2 className="text-base font-semibold">{title}</h2>}
            {desc && <p className="mt-1 text-[13px] leading-relaxed text-[#5E5E6E]">{desc}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  )
}

export function SkeletonCard({ title, desc, rows = 3 }: { title: string; desc?: string; rows?: number }) {
  return (
    <Card title={title} desc={desc}>
      <div className="flex flex-col gap-2" aria-hidden>
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-11 w-full rounded-xl" />
        ))}
      </div>
    </Card>
  )
}

export function StatTile({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  )
}

export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('flex max-w-[1240px] flex-col gap-4 px-3 pb-6 md:px-5', className)}>{children}</div>
}
