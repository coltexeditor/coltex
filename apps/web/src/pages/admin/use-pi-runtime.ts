import { useEffect, useRef, useState } from 'react'
import type { PiRuntimeAction, PiRuntimeStatus } from '@coltex/shared'
import { toast } from 'sonner'
import { api } from '@/lib/api'

export function usePiRuntime(onChanged: () => Promise<void>) {
  const [status, setStatus] = useState<PiRuntimeStatus>()
  const [pending, setPending] = useState<'check' | 'automatic' | 'switch'>()
  const [followUp, setFollowUp] = useState(false)
  const [error, setError] = useState('')
  const loaded = !!status
  const busy = !!status?.busy
  const current = status?.current

  const previous = useRef<string>(undefined)
  useEffect(() => {
    if (previous.current && previous.current !== current) {
      void onChanged().catch(e => toast.error((e as Error).message))
    }
    previous.current = current
  }, [current, onChanged])

  useEffect(() => {
    const switching = pending === 'switch'
    if (pending && !switching) return
    if (loaded && !switching && !busy && !followUp) return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      try {
        const next = await api.piRuntime()
        if (!live) return
        setError('')
        // The switch response owns the outcome. A slower progress read must never replace it.
        if (switching) setStatus(prev => prev && { ...prev, download: next.download })
        else {
          setStatus(next)
          setFollowUp(false)
          if (!next.busy) return
        }
      } catch (e) {
        if (!live) return
        if (!switching) {
          setFollowUp(false)
          setError((e as Error).message)
          if (!busy) return
        }
      }
      timer = setTimeout(read, 750)
    }
    // Enabling automatic updates schedules one server check after five seconds.
    if (!loaded) void read()
    else timer = setTimeout(read, followUp && !switching ? 5500 : 500)
    return () => { live = false; clearTimeout(timer) }
  }, [loaded, pending, busy, followUp])

  async function run(action: PiRuntimeAction) {
    if (busy || pending) return
    const kind = action.action === 'check' || action.action === 'automatic' ? action.action : 'switch'
    setPending(kind)
    setError('')
    try {
      const next = await api.piUpdate(action)
      setStatus(next)
      if (action.action === 'automatic') setFollowUp(next.automatic)
    } catch (e) {
      setError((e as Error).message)
      // A lost response does not cancel server work. Reconcile before allowing another switch.
      const next = await api.piRuntime().catch(() => undefined)
      if (next) setStatus(next)
    } finally {
      setPending(undefined)
    }
  }

  return { status, error: error || status?.error, pending, run }
}
