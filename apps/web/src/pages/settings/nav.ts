import { t, tk } from '@/lib/i18n'

export type SettingsItem = { title: string; href: string; route: string; category?: string; setting?: string }

export const PERSONAL: SettingsItem[] = [
  { title: tk('Account'), href: '#/settings', route: '/settings' },
  { title: tk('Appearance'), href: '#/settings/appearance', route: '/settings/appearance' },
  { title: tk('Sync services'), href: '#/settings/sync', route: '/settings/sync' },
  { title: tk('Groups'), href: '#/settings/groups', route: '/settings/groups' },
  { title: tk('Agent'), href: '#/settings/ai', route: '/settings/ai' },
  { title: tk('AI skills'), href: '#/settings/skills', route: '/settings/skills' },
]

/** Only people who have the AI agent see its skills page (Settings → AI is for everyone: MCP agents bring their own model). */
export const AI_ROUTES = new Set(['/settings/skills'])

/** The personal pages someone sees (the AI ones only with AI access). */
export function personalItems(aiAvailable: boolean | undefined): SettingsItem[] {
  return aiAvailable ? PERSONAL : PERSONAL.filter(i => !AI_ROUTES.has(i.route))
}

/** Instance administration; only the system administrator sees (and can open) all of these. */
export const ADMIN: SettingsItem[] = [
  { title: tk('Overview'), href: '#/admin', route: '/admin' },
  { title: tk('Manage users'), href: '#/admin/users', route: '/admin/users' },
  { title: tk('Sign-ins'), href: '#/admin/sign-ins', route: '/admin/sign-ins' },
  { title: tk('Invitations'), href: '#/admin/invites', route: '/admin/invites' },
  { title: tk('AI services'), href: '#/admin/ai', route: '/admin/ai' },
  { title: tk('AI usage & access'), href: '#/admin/ai/usage', route: '/admin/ai/usage' },
  { title: tk('Storage & backups'), href: '#/admin/backups', route: '/admin/backups' },
  { title: tk('Network'), href: '#/admin/network', route: '/admin/network' },
]

/** The pages admins (team leaders) share with the system administrator: their team and their invitations. */
const TEAM_ROUTES = new Set(['/admin/users', '/admin/invites'])

/** The administration pages someone can open: all for the system administrator, the team's for admins. */
export function adminItems(user: { role?: string | null }): SettingsItem[] {
  if (user.role === 'admin') return ADMIN
  if (user.role === 'manager') return ADMIN.filter(i => TEAM_ROUTES.has(i.route))
  return []
}

/** Administration routes count only for those who may open them; everyone else gets the dashboard there. */
export function isSettingsRoute(route: string, user: { role?: string | null }): boolean {
  return route.startsWith('/settings') || adminItems(user).some(i => i.route === route)
}

/** Unknown settings routes show the account page, so its item is the active one then. */
export function settingsItemActive(item: SettingsItem, route: string): boolean {
  const known = [...PERSONAL, ...ADMIN].some(i => i.route === route)
  return known ? item.route === (item.setting ? route : groupRoute(route)) : item.route === '/settings'
}

/** The page's title, for the breadcrumb. */
export function settingsTitle(route: string): string {
  return t(groupTitle(route) ?? [...PERSONAL, ...ADMIN].find(i => i.route === route)?.title ?? 'Account')
}

const groups = [
  { title: tk('Manage users'), routes: ['/admin/users', '/admin/invites'] },
  { title: tk('AI management'), routes: ['/admin/ai', '/admin/ai/usage'] },
]

function group(route: string) {
  return groups.find(g => g.routes.includes(route))
}

const groupRoute = (route: string) => group(route)?.routes[0] ?? route
const groupTitle = (route: string) => group(route)?.title

export function settingsTabs(route: string, user: { role?: string | null }) {
  const routes = group(route)?.routes
  const items = route.startsWith('/admin') ? adminItems(user) : PERSONAL
  return items.filter(item => routes?.includes(item.route))
}

// Search only pages the signed-in person may open. Keys also match English queries.
const fields: Record<string, [string, string, ...string[]][]> = {
  '/settings': [
    ['profile', tk('Profile')], ['name', tk('Name')], ['email', tk('Email')],
    ['photo', tk('Profile photo'), 'avatar'], ['colour', tk('Avatar colour'), 'avatar color'],
    ['activity', tk('Sign-in activity'), 'login', 'history'],
    ['password', tk('Password')], ['2fa', tk('Two-step verification'), '2fa', 'totp'],
  ],
  '/settings/appearance': [['theme', tk('Theme')], ['language', tk('Language')]],
  '/settings/sync': [['git', tk('Git'), 'token'], ['zotero', tk('Zotero')]],
  '/settings/ai': [['mcp', tk('Your AI tools (MCP)')], ['permissions', tk('Permissions')]],
  '/admin/ai': [['providers', tk('Providers'), 'OpenAI', 'Anthropic'], ['endpoints', tk('Self-hosted endpoints')], ['pi-runtime', tk('Pi runtime'), 'Pi']],
  '/admin/backups': [['webdav', tk('WebDAV backup')], ['storage', tk('Project files'), 'S3', 'storage'], ['backups', tk('Recent backups')]],
  '/admin/network': [['tailscale', 'Tailscale'], ['cloudflare', 'Cloudflare'], ['addresses', tk('Addresses')]],
}

export function settingsResults(items: SettingsItem[], query: string): SettingsItem[] {
  const terms = query.trim().toLowerCase().split(/\s+/)
  if (!terms[0]) {
    return items.filter(item => groupRoute(item.route) === item.route)
      .map(item => ({ ...item, title: groupTitle(item.route) ?? item.title }))
  }
  const matches = (...words: string[]) => {
    const text = words.join(' ').toLowerCase()
    return terms.every(term => text.includes(term))
  }
  return items.flatMap(item => {
    const category = item.title
    const details = (fields[item.route] ?? []).filter(([, label, ...aliases]) =>
      matches(category, t(category), label, t(label), ...aliases))
    if (details.length) return details.map(([setting, title]) => ({
      ...item, title, category, setting, href: item.href + '?setting=' + setting,
    }))
    const heading = groupTitle(item.route) ?? category
    return matches(category, t(category), heading, t(heading)) ? [item] : []
  })
}
