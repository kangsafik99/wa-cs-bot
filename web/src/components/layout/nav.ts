import { BarChart3, Bot, BookOpen, Inbox, LayoutGrid, Settings, Users, type LucideIcon } from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  title: string
  icon: LucideIcon
  bottom?: boolean
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Ringkasan', title: 'Ringkasan', icon: LayoutGrid },
  { to: '/inbox', label: 'Inbox', title: 'Inbox', icon: Inbox },
  { to: '/kontak', label: 'Kontak', title: 'Kontak', icon: Users },
  { to: '/agen', label: 'Agen', title: 'Kesiapan Agen', icon: Bot },
  { to: '/knowledge', label: 'Knowledge', title: 'Knowledge', icon: BookOpen },
  { to: '/analitik', label: 'Analitik', title: 'Analitik', icon: BarChart3 },
  { to: '/pengaturan', label: 'Pengaturan', title: 'Pengaturan', icon: Settings, bottom: true },
]

export function titleFor(pathname: string) {
  const item = [...NAV].sort((a, b) => b.to.length - a.to.length).find((n) =>
    n.to === '/' ? pathname === '/' : pathname === n.to || pathname.startsWith(n.to + '/'),
  )
  return item?.title ?? ''
}
