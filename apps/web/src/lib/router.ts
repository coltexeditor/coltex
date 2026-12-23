import { useEffect, useState } from 'react'

// Hash navigation does not fire beforeunload. Check the active page before
// letting React unmount it, including when the browser Back button was used.
type RouteGuard = () => Promise<boolean>
let guard: RouteGuard | undefined

export function useRouteGuard(confirm: RouteGuard | undefined) {
  useEffect(() => {
    guard = confirm
    return () => { if (guard === confirm) guard = undefined }
  }, [confirm])
}

/**
 * Minimal hash router: `#/` dashboard (every project; `#/projects` too), `#/project/<id>` editor,
 * `#/admin/...` admin panel, `#/invite/<token>` redeems an invite.
 */
export function useHashRoute(): string {
  const [hash, setHash] = useState(() => window.location.hash.slice(1) || '/')
  useEffect(() => {
    const onChange = async (event: HashChangeEvent) => {
      const next = new URL(event.newURL).hash.slice(1) || '/'
      const previous = new URL(event.oldURL).hash.slice(1)
      if (guard && next.split('?')[0] !== previous.split('?')[0]) {
        history.replaceState(history.state, '', event.oldURL)
        if (!await guard()) return
        history.replaceState(history.state, '', event.newURL)
      }
      setHash(next)
    }
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return hash
}

export function navigate(path: string): void {
  window.location.hash = path.startsWith('#') ? path : `#${path}`
}
