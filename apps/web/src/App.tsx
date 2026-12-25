import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ConfirmHost } from '@/components/confirm'
import { ConvertDialogHost } from '@/components/ConvertDialog'
import { CopyProjectDialogHost, RenameProjectDialogHost } from '@/components/shell/project-dialogs'
import { PublishTemplateDialogHost } from '@/components/publish-template-dialog'
import { WordExportDialogHost } from '@/components/word-export-dialog'
import { AppShell } from '@/components/shell/app-shell'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Spinner } from '@/components/ui/spinner'
import { NotificationsPage } from '@/pages/notifications'
import { ProjectsPage } from '@/pages/projects'
import { isSettingsRoute } from '@/pages/settings/nav'
import { AcceptInvitePage } from './components/auth/AcceptInvitePage.tsx'
import { AuthLoading } from './components/auth/AuthLayout.tsx'
import { LoginPage } from './components/auth/LoginPage.tsx'
import { SetupPage } from './components/auth/SetupPage.tsx'
import { UNAUTHORIZED_EVENT, api } from './lib/api.ts'
import { authClient, type SessionUser } from './lib/auth.ts'
import { useAiAvailable } from './lib/ai.ts'
import { resolveLocale, setLocale, t, useLocale } from './lib/i18n.ts'
import { useNotificationStream } from './lib/notifications.ts'
import { navigate, useHashRoute } from './lib/router.ts'
import { useAccountAppearance } from './lib/theme.ts'
import { loadAvatarHues } from './lib/avatar-colors.ts'

// Heavy parts load on demand: the editor (CodeMirror, pdf.js) and the admin pages (charts).
const EditorPage = lazy(() => import('./components/EditorPage.tsx').then(m => ({ default: m.EditorPage })))
const HelpPage = lazy(() => import('./pages/help/help-page.tsx').then(m => ({ default: m.HelpPage })))
const PdfWindowPage = lazy(() => import('./components/PdfWindowPage.tsx').then(m => ({ default: m.PdfWindowPage })))
const AdminAiPage = lazy(() => import('@/pages/admin/ai').then(m => ({ default: m.AdminAiPage })))
const AdminInvitesPage = lazy(() => import('@/pages/admin/invites').then(m => ({ default: m.AdminInvitesPage })))
const AdminOverviewPage = lazy(() => import('@/pages/admin/overview').then(m => ({ default: m.AdminOverviewPage })))
const AdminAiUsagePage = lazy(() => import('@/pages/admin/ai-usage').then(m => ({ default: m.AdminAiUsagePage })))
const AdminNetworkPage = lazy(() => import('@/pages/admin/network').then(m => ({ default: m.AdminNetworkPage })))
const AdminBackupsPage = lazy(() => import('@/pages/admin/backups').then(m => ({ default: m.AdminBackupsPage })))
const AdminSignInsPage = lazy(() => import('@/pages/admin/sign-ins').then(m => ({ default: m.AdminSignInsPage })))
const AdminUsersPage = lazy(() => import('@/pages/admin/users').then(m => ({ default: m.AdminUsersPage })))
const SyncSettingsPage = lazy(() => import('@/pages/settings/sync').then(m => ({ default: m.SyncSettingsPage })))
const AccountSettingsPage = lazy(() => import('@/pages/settings/account').then(m => ({ default: m.AccountSettingsPage })))
const AppearanceSettingsPage = lazy(() => import('@/pages/settings/appearance').then(m => ({ default: m.AppearanceSettingsPage })))
const GroupsSettingsPage = lazy(() => import('@/pages/settings/groups').then(m => ({ default: m.GroupsSettingsPage })))
const AiSettingsPage = lazy(() => import('@/pages/settings/ai').then(m => ({ default: m.AiSettingsPage })))
const SkillsSettingsPage = lazy(() => import('@/pages/settings/skills').then(m => ({ default: m.SkillsSettingsPage })))

function Loading() {
  return (
    <div data-page-loading="" className="flex h-full flex-1 items-center justify-center text-muted-foreground">
      <Spinner className="size-6" />
    </div>
  )
}

/** Pages about the AI agent: for people who have it; everyone else lands on their account. */
function AiOnly({ user, children }: { user: SessionUser; children: ReactNode }) {
  const available = useAiAvailable(user.id)
  useEffect(() => {
    if (available === false) navigate('/settings')
  }, [available])
  return available ? children : <Loading />
}

function consolePage(route: string, user: SessionUser): ReactNode {
  // Keyed by route, so search, filters and selection start fresh in each view.
  if (route === '/shared') return <ProjectsPage key={route} view={{ kind: 'shared' }} />
  if (route === '/archived') return <ProjectsPage key={route} view={{ kind: 'archived' }} />
  if (route === '/trash') return <ProjectsPage key={route} view={{ kind: 'trash' }} />
  if (route === '/notifications') return <NotificationsPage />
  const tag = route.match(/^\/tag\/([\w-]+)$/)
  if (tag) return <ProjectsPage key={route} view={{ kind: 'tag', tagId: tag[1]! }} />
  // Settings: personal pages for everyone; the administration pages live here too, for admins.
  // Their navigation replaces the sidebar's (see AppShell).
  if (isSettingsRoute(route, user)) return settingsPage(route, user)
  if (route === '/help' || route.startsWith('/help/')) return <HelpPage route={route} user={user} />
  // The dashboard: every project (`#/projects` too, for old links).
  return <ProjectsPage key="all" view={{ kind: 'all' }} />
}

function settingsPage(route: string, user: SessionUser): ReactNode {
  if (route === '/settings/appearance') return <AppearanceSettingsPage />
  if (route === '/settings/sync') return <SyncSettingsPage />
  if (route === '/settings/groups') return <GroupsSettingsPage user={user} />
  if (route === '/settings/ai') return <AiSettingsPage />
  if (route === '/settings/skills') return <AiOnly user={user}><SkillsSettingsPage /></AiOnly>
  if (user.role === 'admin' || user.role === 'manager') {
    if (route === '/admin/invites') return <AdminInvitesPage user={user} />
    if (route === '/admin/users') return <AdminUsersPage user={user} />
  }
  if (user.role === 'admin') {
    if (route === '/admin') return <AdminOverviewPage />
    if (route === '/admin/ai') return <AdminAiPage />
    if (route === '/admin/ai/usage') return <AdminAiUsagePage />
    if (route === '/admin/backups') return <AdminBackupsPage />
    if (route === '/admin/network') return <AdminNetworkPage />
    if (route === '/admin/sign-ins') return <AdminSignInsPage />
  }
  return <AccountSettingsPage user={user} />
}

export function App() {
  const locale = useLocale()
  const route = useHashRoute()
  const session = authClient.useSession()
  const [needsSetup, setNeedsSetup] = useState<boolean | 'failed'>()
  const sessionLoaded = useRef(false)
  useNotificationStream(session.data?.user.id)
  const userId = session.data?.user.id
  const appearanceReady = useAccountAppearance(session.isPending && !sessionLoaded.current ? undefined : (userId ?? null))
  useEffect(() => {
    if (!userId) return
    void loadAvatarHues()
    let loaded = Date.now()
    const refresh = () => {
      if (document.visibilityState === 'visible' && Date.now() - loaded > 60_000) {
        loaded = Date.now()
        void loadAvatarHues()
      }
    }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [userId])

  useEffect(() => {
    let cancelled = false
    api.setupStatus().then(
      s => {
        if (cancelled) return
        if (typeof s?.needsSetup !== 'boolean') return setNeedsSetup('failed')
        // Only the first administrator's setup wizard has an installer language.
        if (s.needsSetup && s.language) void setLocale(resolveLocale(s.language)).catch(() => {})
        setNeedsSetup(s.needsSetup)
      },
      () => { if (!cancelled) setNeedsSetup('failed') },
    )
    return () => { cancelled = true }
  }, [])

  // An API call came back 401 (expired or revoked session): re-check the session.
  useEffect(() => {
    const onUnauthorized = () => void session.refetch()
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
  }, [session])

  const signedIn = () => {
    navigate('/')
    void session.refetch()
  }

  // Only the first load waits: a refetch while signed out (each sign-in attempt makes one) must
  // not unmount the sign-in form, which would lose its second step.
  const sessionFailed = !sessionLoaded.current && !session.isPending && !!session.error && session.error.status !== 401
  const failed = needsSetup === 'failed' || sessionFailed
  if (!session.isPending && !failed) sessionLoaded.current = true
  const connecting = needsSetup === undefined || !sessionLoaded.current || !appearanceReady
  useLayoutEffect(() => {
    const startup = document.getElementById('startup')
    if (!startup) return
    if (!failed && !connecting) return startup.remove()
    startup.toggleAttribute('data-failed', failed)
    document.getElementById('startup-status')!.textContent = failed ? t('Connection failed') : t('Connecting…')
    const retry = document.getElementById('startup-retry') as HTMLButtonElement
    retry.hidden = !failed
    retry.querySelector('span')!.textContent = t('Try again')
    retry.onclick = () => window.location.reload()
  }, [connecting, failed])
  if (failed) return null
  if (connecting) return document.getElementById('startup') ? null : <AuthLoading />

  // Only the translated UI remounts. Session, setup and preferences stay loaded.
  return (
    <TooltipProvider delayDuration={300} key={locale}>
      {needsSetup === true ? (
        <SetupPage onDone={() => {
          setNeedsSetup(false)
          signedIn()
        }} />
      ) : (
        <Routes route={route} user={session.data?.user} signedIn={signedIn} />
      )}
      <Toaster position="bottom-right" richColors closeButton />
      <ConfirmHost />
      <ConvertDialogHost />
      <CopyProjectDialogHost />
      <RenameProjectDialogHost />
      <PublishTemplateDialogHost />
      <WordExportDialogHost />
    </TooltipProvider>
  )
}

function Routes({ route, user, signedIn }: { route: string; user?: SessionUser; signedIn: () => void }) {
  const invite = route.match(/^\/invite\/([\w-]+)/)
  if (invite && !user) return <AcceptInvitePage key={invite[1]} token={invite[1]!} onDone={signedIn} />
  if (!user) return <LoginPage onSignedIn={signedIn} />

  const pdfWindow = route.match(/^\/project\/([\w-]+)\/pdf$/)
  if (pdfWindow) {
    return (
      <Suspense fallback={<Loading />}>
        <PdfWindowPage key={pdfWindow[1]} projectId={pdfWindow[1]!} />
      </Suspense>
    )
  }
  const project = route.match(/^\/project\/([\w-]+)/)
  if (project) {
    return (
      <Suspense fallback={<Loading />}>
        <EditorPage key={project[1]} projectId={project[1]!} user={user} />
      </Suspense>
    )
  }
  // Console pages are matched without their query (`#/admin/sign-ins?user=…`); a page that takes one reads it itself.
  const [pathname, query] = route.split('?')
  // Older bookmarks use a separate activity page or a connections section.
  const legacy = pathname === '/settings' && new URLSearchParams(query).get('setting')
  const page = pathname === '/settings/activity' ? '/settings' : legacy === 'connections' ? '/settings/sync' : pathname!
  return (
    <AppShell key={user.id} user={user} route={page}>
      <Suspense fallback={<Loading />}>{consolePage(page, user)}</Suspense>
    </AppShell>
  )
}
