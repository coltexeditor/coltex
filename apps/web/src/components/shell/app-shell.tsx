import { forgetDrafts } from '@/lib/drafts'
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Archive,
  Bell,
  BookOpen,
  FileArchive,
  FilePlus2,
  FolderKanban,
  UsersRound,
  type LucideIcon,
  ArrowLeft,
  ChevronUp,
  LogOut,
  MoreHorizontal,
  Pencil,
  Plus,
  Settings,
  Trash2,
} from 'lucide-react'
import { Logo } from '@/components/brand'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar'
import { UserAvatar } from '@/components/user-avatar'
import { authClient, type SessionUser } from '@/lib/auth'
import { t, tk } from '@/lib/i18n'
import { useUnreadNotifications } from '@/lib/notifications'
import { navigate } from '@/lib/router'
import { settingsTabs, settingsResults, adminItems, isSettingsRoute, personalItems, settingsItemActive, settingsTitle, type SettingsItem } from '@/pages/settings/nav'
import { useAiAvailable } from '@/lib/ai'
import { helpGroups, helpSection, helpTitle, isHelpRoute } from '@/pages/help/nav'
import { useTags } from '@/lib/tags'
import { forgetTheme } from '@/lib/theme'
import { ProjectList, useProjectList, useProjects } from '@/pages/projects-data'
import { TagDialogHost, deleteTag, openTagDialog } from '@/components/tag-dialog'
import { ProjectDialogs, openImportProject, openNewProject } from './project-dialogs'
import { FilterInput } from './filter-input'
import { ROLE_NAME } from '@/lib/roles'
import { cn } from '@/lib/utils'

type NavItem = { icon: LucideIcon; title: string; href: string; match: (route: string) => boolean; unread?: boolean }

// The same navigation for everyone; settings (and administration, for admins) open from the user menu.
const WORKSPACE: NavItem[] = [
  // The workspace is the list of all projects (user's decision: one page, not two).
  { icon: FolderKanban, title: tk('Workspace'), href: '#/', match: r => r === '/' || r === '/projects' },
  { icon: Bell, title: tk('Notifications'), href: '#/notifications', match: r => r === '/notifications', unread: true },
  { icon: UsersRound, title: tk('Shared with me'), href: '#/shared', match: r => r === '/shared' },
  { icon: Archive, title: tk('Archived'), href: '#/archived', match: r => r === '/archived' },
  { icon: Trash2, title: tk('Trash'), href: '#/trash', match: r => r === '/trash' },
]

/** Breadcrumb trail for a route. */
function crumbs(route: string, user: SessionUser): { label: string; href?: string }[] {
  if (isSettingsRoute(route, user)) {
    return [{ label: t('Settings'), href: '#/settings' }, { label: settingsTitle(route) }]
  }
  if (isHelpRoute(route)) return [{ label: t('Help documentation'), href: '#/help' }, { label: helpTitle(route, user) }]
  if (route.startsWith('/tag/')) return [{ label: t('Workspace'), href: '#/' }, { label: t('Tags') }]
  const item = WORKSPACE.find(i => i.match(route))
  if (!item || item.href === '#/') return [{ label: t('Workspace') }]
  return [{ label: t('Workspace'), href: '#/' }, { label: t(item.title) }]
}

async function signOut(user: string) {
  await authClient.signOut()
  await forgetDrafts(user).catch(() => {})
  forgetTheme()
  // A full reload clears every page's state (and avoids pages refetching with a dead session).
  window.location.assign('/')
}

/** The user's tags, as filters of the project list (only they see them). */
function TagsGroup({ route }: { route: string }) {
  const tags = useTags()
  const { projects } = useProjects()
  // The same count as the tag's page shows (archived and trashed projects aren't in it).
  const counts = useMemo(() => {
    const totals = new Map<string, number>()
    for (const project of projects ?? []) {
      if (project.archived || project.trashed) continue
      for (const id of project.tagIds) totals.set(id, (totals.get(id) ?? 0) + 1)
    }
    return totals
  }, [projects])
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{t('Tags')}</SidebarGroupLabel>
      <SidebarGroupAction title={t('New tag')} onClick={() => openTagDialog()}>
        <Plus /> <span className="sr-only">{t('New tag')}</span>
      </SidebarGroupAction>
      <SidebarMenu>
        {tags?.map(tag => (
          <SidebarMenuItem key={tag.id}>
            <SidebarMenuButton asChild isActive={route === `/tag/${tag.id}`}>
              <a href={`#/tag/${tag.id}`}>
                <span className="flex size-4 shrink-0 items-center justify-center">
                  <span className="size-2.5 rounded-full" style={{ background: tag.color }} />
                </span>
                <span>{tag.name}</span>
              </a>
            </SidebarMenuButton>
            {/* The actions button takes the count's place whenever it shows (hover,
                focus, its menu open, and always on narrow screens). */}
            <SidebarMenuBadge className="group-focus-within/menu-item:opacity-0 group-hover/menu-item:opacity-0 group-has-[[aria-expanded=true]]/menu-item:opacity-0 max-md:hidden">{counts.get(tag.id) || ''}</SidebarMenuBadge>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuAction showOnHover aria-label={t('Tag actions')}>
                  <MoreHorizontal />
                </SidebarMenuAction>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="right" align="start">
                <DropdownMenuItem onSelect={() => openTagDialog({ tag })}>
                  <Pencil /> {t('Edit tag')}
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => void deleteTag(tag)}>
                  <Trash2 /> {t('Delete tag')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  )
}

function SettingsGroup({ label, items, route }: { label: string; items: SettingsItem[]; route: string }) {
  if (!items.length) return null
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarMenu>
        {items.map(item => (
          <SidebarMenuItem key={item.href}>
            <SidebarMenuButton asChild className={item.category ? 'h-auto py-2' : 'h-10 text-sm'} isActive={!item.category && settingsItemActive(item, route)}>
              <a href={item.href} aria-current={!item.category && settingsItemActive(item, route) ? 'page' : undefined} title={t(item.title)}>
                {item.category ? <span className="grid min-w-0 gap-0.5 whitespace-normal">
                  <span className="text-xs text-muted-foreground">{t(item.category)} ›</span>
                  <span className="font-medium">{t(item.title)}</span>
                </span> : <span>{t(item.title)}</span>}
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  )
}

/** The sidebar while settings are open: a way back, the personal pages, and (for admins) administration. */
function SettingsNav({ user, route }: { user: SessionUser; route: string }) {
  const aiAvailable = useAiAvailable(user.id, route)
  const [query, setQuery] = useState('')
  const matches = useRef<HTMLDivElement>(null)
  const { openMobile, isMobile, open } = useSidebar()
  useEffect(() => setQuery(''), [route])
  const personal = settingsResults(personalItems(aiAvailable), query)
  const admin = settingsResults(adminItems(user), query)
  return (
    <>
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild className="text-muted-foreground">
              <a href="#/">
                <ArrowLeft />
                <span>{t('Back to workspace')}</span>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
      {(isMobile ? openMobile : open) && (
        <div className="px-3">
          <FilterInput label={t('Search settings')} value={query} onChange={setQuery} onFirst={() => matches.current?.querySelector('a')?.focus()} />
        </div>
      )}
      <div ref={matches} className="mt-2" onClick={e => {
        if (e.target instanceof Element && e.target.closest('a[href]')) setQuery('')
      }}>
        <SettingsGroup label={t('Personal')} items={personal} route={route} />
        <SettingsGroup label={t('Administration')} items={admin} route={route} />
        {!personal.length && !admin.length && <p role="status" className="px-4 py-2 text-sm text-muted-foreground">{t('No results')}</p>}
      </div>
    </>
  )
}

const HelpSearch = lazy(() => import('@/pages/help/help-search'))

/** The sidebar while the help is open: a way back and the sections. */
function HelpNav({ user, route }: { user: SessionUser; route: string }) {
  const current = helpSection(route, user)
  return (
    <>
      <SidebarGroup className="mb-3 border-b px-3 pb-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild className="text-muted-foreground">
              <a href="#/">
                <ArrowLeft />
                <span>{t('Back to workspace')}</span>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
      {helpGroups(user).map(group => (
        <SidebarGroup key={group.label} className="px-3 pt-0 pb-4">
          <SidebarGroupLabel className="mb-1 h-7 text-[13px] font-semibold text-sidebar-foreground">{t(group.label)}</SidebarGroupLabel>
          <SidebarMenu>
            {group.sections.map(section => (
              <SidebarMenuItem key={section.id}>
                <SidebarMenuButton asChild isActive={section.id === current.id} className="h-auto min-h-8 py-1.5 pl-4 text-[14px] leading-5 text-muted-foreground data-active:font-semibold">
                  <a href={`#/help/${section.id}`} aria-current={section.id === current.id ? 'page' : undefined}>
                    {t(section.title)}
                  </a>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      ))}
    </>
  )
}

function AppSidebar({ user, route }: { user: SessionUser; route: string }) {
  const inSettings = isSettingsRoute(route, user)
  const inHelp = isHelpRoute(route)
  const unread = useUnreadNotifications()
  const { setOpenMobile } = useSidebar()
  // A mobile sheet covers the destination. Close it on navigation, including browser Back.
  useEffect(() => setOpenMobile(false), [route, setOpenMobile])
  return (
    <Sidebar collapsible="offcanvas">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild className="[&_svg]:size-[60%]">
              <a href="#/">
                <Logo />
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent className="overflow-x-hidden" onClick={e => {
        if (e.target instanceof Element && e.target.closest('a[href]') && !e.metaKey && !e.ctrlKey) setOpenMobile(false)
      }}>
        {/* Settings take over the sidebar instead of opening a second column of navigation. */}
        <AnimatePresence mode="popLayout" initial={false}>
          {inSettings || inHelp ? (
            <motion.div
              key={inHelp ? 'help' : 'settings'}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
            >
              {inHelp ? <HelpNav user={user} route={route} /> : <SettingsNav user={user} route={route} />}
            </motion.div>
          ) : (
            <motion.div
              key="workspace"
              initial={{ opacity: 0, x: -24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
            >
              <SidebarGroup>
                <SidebarMenu>
                  {WORKSPACE.map(item => (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton asChild isActive={item.match(route)} className="h-10 gap-3 px-3">
                        <a href={item.href}>
                          <item.icon className="size-4" />
                          <span>{t(item.title)}</span>
                        </a>
                      </SidebarMenuButton>
                      {item.unread && unread > 0 && (
                        <SidebarMenuBadge className="rounded-full bg-primary px-1.5 text-primary-foreground peer-hover/menu-button:text-primary-foreground peer-data-active/menu-button:text-primary-foreground">
                          {unread > 99 ? '99+' : unread}
                        </SidebarMenuBadge>
                      )}
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroup>
              <TagsGroup route={route} />
            </motion.div>
          )}
        </AnimatePresence>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
                  <UserAvatar id={user.id} name={user.name} className="rounded-lg" />
                  <span className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">{user.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{user.email}</span>
                  </span>
                  <ChevronUp className="ml-auto size-4" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex items-center gap-2">
                    <UserAvatar id={user.id} name={user.name} className="rounded-lg" />
                    <div className="grid text-sm leading-tight">
                      <span className="font-medium">{user.name}</span>
                      <span className="text-xs text-muted-foreground">{t(ROLE_NAME[user.role ?? 'user'] ?? 'Member')}</span>
                    </div>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => navigate('/settings')}>
                  <Settings /> {t('Settings')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => navigate('/help')}>
                  <BookOpen /> {t('Help documentation')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void signOut(user.id)}>
                  <LogOut /> {t('Sign out')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

/** The console layout: sidebar, top bar, and the animated page area. */
export function AppShell({ user, route, children }: { user: SessionUser; route: string; children: ReactNode }) {
  const trail = crumbs(route, user)
  const tabs = settingsTabs(route, user)
  const content = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!isSettingsRoute(route, user)) return
    const container = content.current!
    let timer: number | undefined
    let highlighted: HTMLElement | undefined
    let observer: MutationObserver | undefined
    const clear = () => {
      window.clearTimeout(timer)
      observer?.disconnect()
      highlighted?.removeAttribute('data-located')
    }
    const locate = () => {
      clear()
      const [page, query] = window.location.hash.slice(1).split('?')
      const legacyActivity = page === '/settings/activity' && route === '/settings'
      if (page !== route && !legacyActivity) return
      const anchor = legacyActivity ? 'activity' : new URLSearchParams(query).get('setting') ?? ''
      if (!anchor || !/^[a-z0-9-]+$/.test(anchor)) return
      const reveal = () => {
        const element = container.querySelector<HTMLElement>('[data-setting="' + anchor + '"]')
        if (!element) return
        observer?.disconnect()
        highlighted = element
        element.tabIndex = -1
        element.focus({ preventScroll: true })
        element.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
        element.dataset.located = 'true'
        timer = window.setTimeout(clear, 2300)
      }
      observer = new MutationObserver(reveal)
      observer.observe(container, { childList: true, subtree: true })
      timer = window.setTimeout(clear, 8000)
      reveal()
    }
    // A second click on the same result does not fire hashchange.
    const repeat = (event: MouseEvent) => {
      const link = event.target instanceof Element && event.target.closest('a')
      if (link && link.hash === location.hash && link.hash.includes('?setting=')) locate()
    }
    locate()
    window.addEventListener('hashchange', locate)
    document.addEventListener('click', repeat)
    return () => {
      clear()
      window.removeEventListener('hashchange', locate)
      document.removeEventListener('click', repeat)
    }
  }, [route, user])
  const inHelp = isHelpRoute(route)
  // Both /help and its first chapter share one scroll container.
  const pageKey = inHelp ? '/help/' + helpSection(route, user).id : route
  const inWorkspace = !isSettingsRoute(route, user) && !inHelp
  const list = useProjectList(inWorkspace ? route : null)
  const projectHeading = inWorkspace && route !== '/notifications' && !route.startsWith('/tag/')
  const canCreate = projectHeading && trail.length === 1

  return (
    <ProjectList value={list}>
      <SidebarProvider className="h-full min-h-0">
        <AppSidebar user={user} route={route} />
        <SidebarInset className="min-h-0 min-w-0 overflow-hidden">
          <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b bg-card px-3 py-2 sm:min-h-16 sm:px-6">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mr-1 data-vertical:self-center data-[orientation=vertical]:h-4" />
            {projectHeading ? (
              <h1 className="truncate text-lg font-semibold tracking-tight sm:text-xl">{trail.at(-1)?.label}</h1>
            ) : (
              <Breadcrumb className={inHelp ? 'min-w-0 flex-1' : undefined}>
                <BreadcrumbList className={inHelp ? 'flex-nowrap' : undefined}>
                  {trail.map((c, i) => (
                    <Fragment key={c.label}>
                      {i > 0 && <BreadcrumbSeparator className={inHelp ? 'max-md:hidden' : undefined} />}
                      <BreadcrumbItem className={inHelp ? (i === 0 ? 'min-w-0' : 'min-w-0 max-md:hidden') : undefined}>
                        {c.href && i < trail.length - 1 ? <BreadcrumbLink className={inHelp ? 'truncate max-md:font-medium max-md:text-foreground' : undefined} href={c.href}>{c.label}</BreadcrumbLink> : <BreadcrumbPage className={cn('text-base font-semibold tracking-tight', inHelp && 'truncate')}>{c.label}</BreadcrumbPage>}
                      </BreadcrumbItem>
                    </Fragment>
                  ))}
                </BreadcrumbList>
              </Breadcrumb>
            )}
            {inHelp && <Suspense fallback={null}><HelpSearch user={user} /></Suspense>}
            {canCreate && (
              <div className="ml-auto flex items-center gap-2">
                <Button variant="outline" onClick={openImportProject} aria-label={t('Import')} title={t('Import')}>
                  <FileArchive /> <span className="max-sm:hidden">{t('Import')}</span>
                </Button>
                <Button onClick={openNewProject}><FilePlus2 /> {t('New project')}</Button>
              </div>
            )}
          </header>
          <div ref={content} key={pageKey} className={cn('min-h-0 flex-1 overflow-y-auto', inHelp && 'bg-card')}>
            {/* Keep lazy routes visible even if the enter animation is interrupted. */}
            <div className="mx-auto min-h-full w-full max-w-[108rem] flex-col px-4 py-6 has-[>[data-page-loading]]:flex motion-safe:animate-in motion-safe:duration-150 motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 md:px-6">
              {tabs.length > 0 && <nav aria-label={settingsTitle(route)} className="sticky -top-6 z-10 -mx-1 mb-5 flex flex-wrap gap-1 border-b bg-background px-1 pt-6 -mt-6">
                {tabs.map(item => <a key={item.href} href={item.href} aria-current={item.route === route ? 'page' : undefined}
                  className="border-b-2 border-transparent px-2 sm:px-4 py-2.5 text-sm font-medium text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-primary">{t(item.title)}</a>)}
              </nav>}
              {children}
            </div>
          </div>
        </SidebarInset>
        <ProjectDialogs />
        <TagDialogHost />
      </SidebarProvider>
    </ProjectList>
  )
}

/** Title row at the top of a console page. */
/**
 * A page's title and its actions. Settings and administration pages pass
 * no title (the sidebar and the breadcrumb already name them; user's
 * decision 2026-10-23), only their actions, which then sit on the right.
 */
export function PageHeader({ title, description, actions }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  if (!title && !actions) return null
  return (
    <div className={cn('mb-6 flex flex-wrap items-end gap-4', title ? 'justify-between' : 'justify-end')}>
      {title && (
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
      )}
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
