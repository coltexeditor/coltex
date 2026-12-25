import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import type { ThemeChoice } from '@coltex/shared'
import { api } from './api.ts'
import { browserLocale, setLocale, type Locale } from './i18n.ts'

export type { ThemeChoice }

/**
 * Theme: three colours, each light and dark (user's decision 2026-10-23;
 * light blue by default). The `dark` class on <html> switches every token in
 * index.css to its dark value, and `data-theme` (all but light and dark)
 * gives the green and violet themes their own colours on top.
 *
 * The theme is the account's (user's decision 2026-10-24), kept on the server
 * (`/api/me/preferences`); pages nobody is signed in to (sign-in, setup,
 * invitations) follow the browser's light/dark preference. This browser remembers the signed-in
 * person's theme so `public/theme.js` can apply it before the first paint (keep
 * its storage key and lists in sync with this file); signing out forgets it.
 */

/** Each theme: whether it is a dark one. */
export const THEME_IS_DARK: Record<ThemeChoice, boolean> = {
  light: false,
  dark: true,
  forest: false,
  moss: true,
  lavender: false,
  plum: true,
}

const DEFAULT_THEME: ThemeChoice = 'light'
const prefersDark = window.matchMedia('(prefers-color-scheme: dark)')
const publicTheme = (): ThemeChoice => prefersDark.matches ? 'dark' : 'light'
/** `<user id>:<theme>`; a bare theme is what this browser chose before themes followed accounts. */
const STORAGE_KEY = 'coltex:theme'
const listeners = new Set<() => void>()

const isTheme = (v: string | undefined): v is ThemeChoice => !!v && Object.hasOwn(THEME_IS_DARK, v)

function cached(): { user: string | null; theme: ThemeChoice } | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (!saved) return null
    const at = saved.lastIndexOf(':')
    const theme = saved.slice(at + 1)
    return isTheme(theme) ? { user: at < 0 ? null : saved.slice(0, at), theme } : null
  } catch {
    // Storage can be blocked.
    return null
  }
}

function remember(user: string | null, theme: ThemeChoice | null) {
  try {
    if (user && theme) localStorage.setItem(STORAGE_KEY, `${user}:${theme}`)
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // The next load uses the browser preference until the account is known.
  }
}

/** The signed-in person, whose account setTheme saves to. */
let owner: string | null = null
let choice: ThemeChoice = cached()?.theme ?? publicTheme()
let state = snapshot()

function snapshot() {
  return { theme: choice, resolvedTheme: THEME_IS_DARK[choice] ? ('dark' as const) : ('light' as const) }
}

function show(next: ThemeChoice) {
  choice = next
  state = snapshot()
  const root = document.documentElement
  // No transitions while every colour flips at once.
  root.classList.add('coltex-theme-switching')
  root.classList.toggle('dark', state.resolvedTheme === 'dark')
  if (choice === 'light' || choice === 'dark') delete root.dataset.theme
  else root.dataset.theme = choice
  root.style.colorScheme = state.resolvedTheme
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('coltex-theme-switching')))
  for (const l of listeners) l()
}
show(choice)

/** Switch the signed-in person's theme, and keep it with their account. */
export function setTheme(next: ThemeChoice): void {
  show(next)
  if (!owner) return
  remember(owner, next)
  api.setPreferences({ theme: next }).catch((err: unknown) => toast.error(err instanceof Error ? err.message : String(err)))
}

/** Let the next public page use the browser preference after sign-out. */
export function forgetTheme(): void {
  owner = null
  remember(null, null)
}

// Save even if this is already the browser's language. Another device may use a different one.
export async function setAccountLocale(locale: Locale) {
  const user = owner
  if (!user) return
  await api.setPreferences({ locale })
  if (owner === user) await setLocale(locale)
}

/** Resolve both preferences together before mounting a signed-in page.
 * A late language change would otherwise remount an already active editor. */
export function useAccountAppearance(userId: string | null | undefined): boolean {
  const [readyFor, setReadyFor] = useState<string | null>(null)
  // Resolve a stale first-paint hint before a signed-out form becomes visible.
  // Browser changes must never write to account preferences or reset a form.
  useLayoutEffect(() => {
    if (userId !== null) return
    const sync = () => show(publicTheme())
    sync()
    prefersDark.addEventListener('change', sync)
    return () => prefersDark.removeEventListener('change', sync)
  }, [userId])
  useEffect(() => {
    if (userId === undefined) return
    const controller = new AbortController()
    const { signal } = controller
    const finish = async (locale: Locale) => {
      try {
        await setLocale(locale, signal)
      } catch {
        if (!signal.aborted) await setLocale(browserLocale, signal).catch(() => {})
      }
      if (!signal.aborted) setReadyFor(userId)
    }
    const previous = owner
    owner = userId
    if (userId === null) {
      if (previous) void finish(browserLocale)
      return () => controller.abort()
    }

    const local = cached()
    // Keep the public loading surface steady until the account theme is known.
    const accountHint = local?.user === userId ? local.theme : null
    if (accountHint) show(accountHint)
    const sync = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || event.storageArea !== localStorage) return
      const latest = cached()
      if (latest?.user === userId && latest.theme !== choice) show(latest.theme)
    }
    window.addEventListener('storage', sync)
    const initial = state
    // A stalled preferences request must not prevent access to the workspace.
    const request = new AbortController()
    const timeout = window.setTimeout(() => request.abort(), 10_000)
    void api.preferences(request.signal).catch(() => null).then(prefs => {
      clearTimeout(timeout)
      if (signal.aborted) return
      if (initial === state) {
        if (!prefs) {
          show(accountHint ?? DEFAULT_THEME)
        } else if (prefs.theme) {
          remember(userId, prefs.theme)
          show(prefs.theme)
        } else if (local && local.user === null) {
          // Never chosen with the account: keep what this browser had chosen before.
          setTheme(local.theme)
        } else {
          remember(userId, null)
          show(DEFAULT_THEME)
        }
      }
      return finish(prefs?.locale ?? browserLocale)
    })
    return () => {
      request.abort()
      controller.abort()
      clearTimeout(timeout)
      window.removeEventListener('storage', sync)
    }
  }, [userId])
  return userId === readyFor
}

export function useTheme() {
  const s = useSyncExternalStore(
    cb => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state,
  )
  return { ...s, setTheme }
}
