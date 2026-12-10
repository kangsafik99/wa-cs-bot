import { useEffect } from 'react'
import { Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { setUnauthorizedHandler } from '@/lib/api'
import { qk, useMe } from '@/lib/queries'
import { AppShell } from '@/components/layout/AppShell'
import { LoginPage } from '@/features/auth/LoginPage'
import { InboxPage } from '@/features/inbox/InboxPage'
import { OverviewPage } from '@/features/overview/OverviewPage'
import { ContactsPage } from '@/features/contacts/ContactsPage'
import { ReadinessPage } from '@/features/readiness/ReadinessPage'
import { KnowledgePage } from '@/features/knowledge/KnowledgePage'
import { AnalyticsPage } from '@/features/analytics/AnalyticsPage'
import { SettingsPage } from '@/features/settings/SettingsPage'

/** Setelah login, /login dialihkan ke ?next (hanya path internal) atau ke Inbox. */
function AfterLogin() {
  const [params] = useSearchParams()
  const next = params.get('next')
  const safe = next && next.startsWith('/') && !next.startsWith('//') ? next : '/inbox'
  return <Navigate to={safe} replace />
}

export default function App() {
  const qc = useQueryClient()
  const me = useMe()
  const location = useLocation()

  useEffect(() => {
    // Sesi habis di tengah jalan → kembali ke login.
    setUnauthorizedHandler(() => {
      qc.setQueryData(qk.me, { authed: false })
    })
  }, [qc])

  if (me.isPending) {
    return <div className="grid min-h-svh place-items-center text-sm text-muted-foreground">Memuat…</div>
  }

  const authed = me.data?.authed === true
  if (!authed) {
    if (location.pathname !== '/login') {
      const next = location.pathname + location.search
      return <Navigate to={`/login${next && next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`} replace />
    }
    return <LoginPage />
  }

  return (
    <Routes>
      <Route path="/login" element={<AfterLogin />} />
      <Route element={<AppShell />}>
        <Route index element={<OverviewPage />} />
        <Route path="inbox" element={<InboxPage />} />
        <Route path="inbox/:chatId" element={<InboxPage />} />
        <Route path="kontak" element={<ContactsPage />} />
        <Route path="agen" element={<ReadinessPage />} />
        <Route path="knowledge" element={<KnowledgePage />} />
        <Route path="analitik" element={<AnalyticsPage />} />
        <Route path="pengaturan" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
