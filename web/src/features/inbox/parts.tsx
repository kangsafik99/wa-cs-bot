// Komponen kecil yang dipakai bersama di inbox.
import { cn } from 'cn'
import { avatarColor, displayName, initials } from '@/lib/format'
import type { Contact } from '@/lib/types'

export function ContactAvatar({ contact, size = 36, className }: { contact: Contact; size?: number; className?: string }) {
  const name = displayName(contact)
  return (
    <div
      aria-hidden
      className={cn('grid shrink-0 place-items-center rounded-full font-semibold', className)}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36), ...avatarColor(contact.id) }}
    >
      {initials(name)}
    </div>
  )
}

type Tone = 'human' | 'ad' | 'warn' | 'neutral' | 'ok' | 'hot'
const TONE: Record<Tone, string> = {
  human: 'bg-human-bg text-human-fg',
  ad: 'bg-ad-bg text-ad-fg',
  warn: 'bg-warn-bg text-warn-fg',
  neutral: 'bg-muted text-[#3A3A47]',
  ok: 'bg-[#E8F6EE] text-[#15803D]',
  hot: 'bg-[#FDECEC] text-[#B42318]',
}

export function Tag({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] leading-4 font-semibold', TONE[tone], className)}>
      {children}
    </span>
  )
}

export function SectionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('text-[11px] font-semibold tracking-[.04em] text-muted-foreground uppercase', className)}>{children}</div>
}
