import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Bell, Clock, FileText, LogOut, MessageCircle, Monitor, Moon, Settings, Sun, TrendingUp, Wifi } from 'lucide-react'
import { cn } from 'cn'
import { api } from '@/lib/api'
import { qk, useNotifications, useOverview, useQueues, useWa } from '@/lib/queries'
import { useRealtime } from '@/lib/realtime'
import { MODE_LABEL, formatListTime } from '@/lib/format'
import type { AppNotification, WaStatus } from '@/lib/types'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { NAV, titleFor } from './nav'
import { ErrorBoundary } from './ErrorBoundary'
import { useTheme, type ThemePref } from '@/lib/theme'

const WA_PILL: Record<WaStatus, { label: string; short: string; dot: string }> = {
  open: { label: 'WhatsApp terhubung', short: 'WA', dot: 'bg-ok' },
  qr: { label: 'WhatsApp menunggu scan QR', short: 'Scan QR', dot: 'bg-late' },
  connecting: { label: 'WhatsApp menyambung…', short: 'Menyambung', dot: 'bg-late animate-pulse' },
  closed: { label: 'WhatsApp terputus', short: 'Terputus', dot: 'bg-danger' },
}

export function Pill({ children, className, ...rest }: React.ComponentProps<'span'>) {
  return (
    <span
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-full border bg-card px-3 text-xs font-medium text-ink-2 whitespace-nowrap',
        className,
      )}
      {...rest}
    >
      {children}
    </span>
  )
}

export const Dot = ({ className }: { className?: string }) => (
  <span aria-hidden className={cn('inline-block size-2 shrink-0 rounded-full', className)} />
)

function StatusPills({ socketOk }: { socketOk: boolean }) {
  const wa = useWa()
  const overview = useOverview()
  const status: WaStatus = wa.data?.status ?? overview.data?.wa ?? 'connecting'
  const p = WA_PILL[status]
  const mode = overview.data?.agentMode ?? 'belajar'
  const ai = overview.data?.ai
  const aiDot = !ai?.configured
    ? 'bg-faint'
    : ai.healthy === true
      ? 'bg-ok'
      : ai.healthy === 'degraded'
        ? 'bg-late'
        : 'bg-danger'
  const aiTip = !ai?.configured
    ? 'Provider AI belum diatur. Klik untuk mengatur.'
    : ai.healthy === true
      ? 'Provider utama normal'
      : ai.healthy === 'degraded'
        ? 'Provider utama diistirahatkan, memakai cadangan'
        : 'Semua provider AI bermasalah'
  return (
    <div className="flex flex-wrap items-center gap-2">
      <NavLink to="/pengaturan" aria-label={p.label}>
        <Pill className="hover:bg-muted">
          <Dot className={p.dot} />
          <span className="hidden sm:inline">{p.label}</span>
          <span className="sm:hidden">{p.short}</span>
        </Pill>
      </NavLink>
      <Pill>
        <span className="hidden sm:inline">Mode agen:</span>
        <strong className="text-accent-foreground">{MODE_LABEL[mode]}</strong>
      </Pill>
      <Tooltip>
        <TooltipTrigger asChild>
          <NavLink to="/pengaturan#provider-ai" aria-label={aiTip}>
            <Pill className="hover:bg-muted">
              AI: {ai?.configured ? ai.provider : 'belum diatur'}
              <Dot className={aiDot} />
            </Pill>
          </NavLink>
        </TooltipTrigger>
        <TooltipContent>{aiTip}</TooltipContent>
      </Tooltip>
      {!socketOk && (
        <Pill className="border-warn-border bg-warn-bg text-warn-fg">
          <Dot className="bg-late animate-pulse" />
          Realtime terputus
        </Pill>
      )}
    </div>
  )
}

function UserMenu() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { pref, setPref } = useTheme()
  async function logout() {
    try {
      await api('/auth/logout', { body: {} })
    } finally {
      qc.clear()
      qc.setQueryData(qk.me, { authed: false })
      navigate('/login', { replace: true })
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label="Menu admin"
          className="grid size-9 place-items-center rounded-full bg-foreground text-xs font-semibold text-background outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          AD
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel>Admin</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/pengaturan')}>
          <Settings /> Pengaturan
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Tema</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={pref} onValueChange={(v) => setPref(v as ThemePref)}>
          <DropdownMenuRadioItem value="light" onSelect={(e) => e.preventDefault()}>
            <Sun /> Terang
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark" onSelect={(e) => e.preventDefault()}>
            <Moon /> Gelap
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system" onSelect={(e) => e.preventDefault()}>
            <Monitor /> Ikuti sistem
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={logout}>
          <LogOut /> Keluar
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function RailLink({ item, badge }: { item: (typeof NAV)[number]; badge?: number }) {
  const Icon = item.icon
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      className={({ isActive }) =>
        cn(
          'relative flex min-h-11 flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium text-sidebar-foreground transition-colors hover:bg-soft hover:text-foreground',
          isActive && 'bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
          item.bottom && 'mt-auto',
        )
      }
    >
      <Icon className="size-5" strokeWidth={1.8} aria-hidden />
      {item.label}
      {!!badge && (
        <span className="absolute top-1 right-2.5 rounded-lg bg-danger px-1.5 text-[10px] leading-4 font-bold text-white">
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </NavLink>
  )
}

const NOTIF_ICON: Record<string, typeof Bell> = {
  draft_pending: FileText,
  draft_reminder: Clock,
  ai_all_failed: AlertTriangle,
  handover: AlertTriangle,
  ai_primary_down: AlertTriangle,
  ai_primary_up: TrendingUp,
  wa_down: Wifi,
  wa_up: Wifi,
  level_suggestion: TrendingUp,
}
const NOTIF_WARN = new Set(['ai_all_failed', 'handover', 'ai_primary_down', 'wa_down'])

function notifTarget(n: AppNotification) {
  if (n.contact_id) return `/inbox/${n.contact_id}`
  if (n.type === 'level_suggestion') return '/agen'
  if (n.type.startsWith('wa_') || n.type.startsWith('ai_primary')) return '/pengaturan'
  return null
}

/** Lonceng notifikasi: draf baru, handover, AI gagal, WA terputus, saran naik level. */
function NotificationBell() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { data } = useNotifications()
  const unread = data?.unread ?? 0
  const markRead = () => {
    if (!unread) return
    api('/notifications/read', { body: {} })
      .then(() => qc.setQueryData(qk.notifications, (old: { items: AppNotification[]; unread: number } | undefined) =>
        old ? { items: old.items.map((n) => ({ ...n, read: 1 })), unread: 0 } : old))
      .catch(() => {})
  }
  return (
    <DropdownMenu onOpenChange={(o) => !o && markRead()}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon-lg" className="relative rounded-full bg-card" aria-label={unread ? `Notifikasi, ${unread} belum dibaca` : 'Notifikasi'}>
          <Bell />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-danger px-1 text-[10px] leading-4 font-bold text-white">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[340px] max-w-[calc(100vw-24px)] p-1">
        <DropdownMenuLabel className="flex items-center">
          Notifikasi
          {unread > 0 && <span className="ml-auto text-xs font-normal text-muted-foreground">{unread} baru</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <div className="max-h-[60svh] overflow-y-auto">
          {!data?.items.length ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">Belum ada notifikasi.</p>
          ) : (
            data.items.map((n) => {
              const Icon = NOTIF_ICON[n.type] ?? Bell
              const to = notifTarget(n)
              return (
                <DropdownMenuItem
                  key={n.id}
                  className={cn('items-start gap-2.5 py-2', !n.read && 'bg-accent/50')}
                  onSelect={() => to && navigate(to)}
                >
                  <Icon className={cn('mt-0.5 size-4 shrink-0', NOTIF_WARN.has(n.type) ? 'text-warn-fg' : 'text-muted-foreground')} aria-hidden />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-[13px] leading-snug font-medium">{n.title}</span>
                    {n.body && <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">{formatListTime(n.created_at)}</span>
                </DropdownMenuItem>
              )
            })
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function AppShell() {
  const socketOk = useRealtime()
  const queues = useQueues()
  const location = useLocation()
  const inboxBadge = queues.data?.perlu_dibalas ?? 0
  const title = titleFor(location.pathname)
  // Di HP, percakapan yang terbuka memakai layar penuh (tanpa header & nav bawah).
  const inChat = /^\/inbox\/\d+/.test(location.pathname)

  return (
    <div className="flex h-svh overflow-hidden bg-background">
      {/* Rail ikon (tablet & desktop) */}
      <nav
        aria-label="Menu utama"
        className="hidden w-[76px] shrink-0 flex-col gap-1 border-r bg-sidebar px-2 py-3.5 md:flex"
      >
        <div className="mx-auto mb-3.5 grid size-9 place-items-center rounded-[11px] bg-primary text-primary-foreground">
          <MessageCircle className="size-[18px]" strokeWidth={2.2} aria-hidden />
        </div>
        {NAV.map((item) => (
          <RailLink key={item.to} item={item} badge={item.to === '/inbox' ? inboxBadge : undefined} />
        ))}
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className={cn('flex flex-wrap items-center gap-2.5 px-4 pt-3 pb-3 md:px-5 md:pt-4', inChat && 'max-md:hidden')}
        >
          <h1 className="mr-auto text-xl font-bold md:text-[22px]">{title}</h1>
          <StatusPills socketOk={socketOk} />
          <NotificationBell />
          <UserMenu />
        </header>

        <main className={cn('min-h-0 flex-1 overflow-auto pb-16 md:pb-0', inChat && 'max-md:pb-0')}>
          <ErrorBoundary resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>

      {/* Navigasi bawah (HP) */}
      <nav
        aria-label="Menu utama"
        className={cn(
          'fixed inset-x-0 bottom-0 z-40 grid grid-cols-7 border-t bg-sidebar px-1 pb-[env(safe-area-inset-bottom)] md:hidden',
          inChat && 'hidden',
        )}
      >
        {NAV.map((item) => {
          const Icon = item.icon
          const badge = item.to === '/inbox' ? inboxBadge : 0
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              aria-label={item.label}
              className={({ isActive }) =>
                cn(
                  'relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-sidebar-foreground',
                  isActive && 'text-sidebar-accent-foreground',
                )
              }
            >
              <Icon className="size-5" strokeWidth={1.8} aria-hidden />
              <span className="max-w-full truncate px-0.5">{item.label}</span>
              {!!badge && (
                <span className="absolute top-1.5 right-[calc(50%-18px)] rounded-lg bg-danger px-1 text-[9px] leading-4 font-bold text-white">
                  {badge > 99 ? '99+' : badge}
                </span>
              )}
            </NavLink>
          )
        })}
      </nav>
    </div>
  )
}
