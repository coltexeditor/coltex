type Phase = 'ready' | 'preparing' | 'maintenance'
type State = { phase: Phase; pauseAt?: number; confirmed?: boolean }
let state: State = { phase: 'ready' }
let serial = 0
let pauseTimer: ReturnType<typeof setTimeout> | undefined
export const editing = new Set<() => boolean>()
export const pendingEdits = () => [...editing].some(dirty => dirty())
const listeners = new Set<() => void>()
export const maintenanceState = () => state
export const subscribeMaintenance = (fn: () => void) => {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

function update(next: State) {
  serial++
  const paused = state.phase === 'maintenance'
  // The replacement server may still be guarded and have no receipt of its own.
  if (paused && next.phase === 'maintenance' && state.confirmed) return
  if (state.phase === next.phase && state.pauseAt === next.pauseAt && state.confirmed === next.confirmed) return
  clearTimeout(pauseTimer)
  state = next
  if (next.pauseAt !== undefined) {
    pauseTimer = setTimeout(() => update({ phase: 'maintenance' }), Math.max(0, next.pauseAt - Date.now()))
  }
  if (!paused && next.phase === 'maintenance' && document.activeElement instanceof HTMLElement) document.activeElement.blur()
  for (const fn of listeners) fn()
  if (paused && next.phase === 'ready' && !pendingEdits()) window.location.reload()
}

function prepare(remainingMs?: number) {
  if (state.phase === 'maintenance') return
  if (remainingMs === undefined) {
    if (state.pauseAt === undefined) update({ phase: 'preparing' })
    return
  }
  if (!Number.isFinite(remainingMs) || remainingMs < 0) return
  // Multiple providers and HTTP polls report the same deadline. Never restart the timer.
  const pauseAt = Math.min(state.pauseAt ?? Infinity, Date.now() + remainingMs)
  update({ phase: 'preparing', pauseAt })
}

export function maintenanceMessage(payload: string) {
  if (payload === 'coltex/preparing') prepare()
  if (payload.startsWith('coltex/countdown:')) prepare(Number(payload.slice('coltex/countdown:'.length)))
  if (payload.startsWith('coltex/pause:')) update({ phase: 'maintenance' })
  if (payload === 'coltex/confirmed') update({ phase: 'maintenance', confirmed: true })
  if (payload === 'coltex/resume') update({ phase: 'ready' })
}

export function watchMaintenance() {
  let closed = false
  let timer: ReturnType<typeof setTimeout>
  const poll = async () => {
    clearTimeout(timer)
    const request = ++serial
    try {
      const res = await fetch('/api/maintenance', { cache: 'no-store', signal: AbortSignal.timeout(5000) })
      if (!res.ok) return
      const status = await res.json()
      if (closed || request !== serial) return
      if (status.phase === 'preparing') prepare(status.remainingMs)
      if (status.phase === 'maintenance') update({ phase: 'maintenance', confirmed: status.confirmed === true })
      if (status.phase === 'ready') update({ phase: 'ready' })
    } catch { /* Keep the modal throughout a restart or a proxy outage. */ }
    finally {
      if (!closed) {
        clearTimeout(timer)
        timer = setTimeout(poll, state.phase === 'ready' ? 10000 : 1500)
      }
    }
  }
  const onVisible = () => {
    if (document.hidden) return
    if (state.pauseAt !== undefined && state.pauseAt <= Date.now()) update({ phase: 'maintenance' })
    void poll()
  }
  document.addEventListener('visibilitychange', onVisible)
  void poll()
  return () => {
    closed = true
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisible)
  }
}
