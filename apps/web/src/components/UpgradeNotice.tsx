import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Bell, Timer } from 'lucide-react'
import { editing, maintenanceState, pendingEdits, subscribeMaintenance, watchMaintenance } from '@/lib/maintenance'
import { t, useLocale } from '@/lib/i18n'
import './UpgradeNotice.css'

function Countdown({ pauseAt }: { pauseAt: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const timer = setInterval(tick, 250)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  const seconds = Math.max(0, Math.ceil((pauseAt - now) / 1000))
  return (
    <>
      <span className="upgrade-time" role="timer" data-urgent={seconds <= 10}>00:{String(seconds).padStart(2, '0')}</span>
      <span className="upgrade-remaining" aria-hidden="true" style={{ transform: 'scaleX(' + seconds / 30 + ')' }} />
    </>
  )
}

export function UpgradeNotice() {
  const { phase, pauseAt, confirmed } = useSyncExternalStore(subscribeMaintenance, maintenanceState)
  const dialog = useRef<HTMLDialogElement>(null)
  useLocale()
  useEffect(watchMaintenance, [])
  useLayoutEffect(() => {
    if (phase !== 'maintenance') return
    const modal = dialog.current!
    modal.showModal()
    const block = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation() }
    const events = ['keydown', 'beforeinput', 'paste', 'cut', 'drop', 'submit']
    for (const type of events) window.addEventListener(type, block, true)
    return () => {
      for (const type of events) window.removeEventListener(type, block, true)
      modal.close()
    }
  }, [phase])
  if (phase === 'ready') return null
  const counting = pauseAt !== undefined
  if (phase === 'preparing') return (
    <div role="status" className="upgrade-notice" data-counting={counting}>
      <strong>{counting ? <Timer /> : <Bell />}{t('System upgrade')}</strong>
      <span className="upgrade-hint">{counting ? t('Editing pauses in') : t('Editing will pause shortly')}</span>
      {counting && <Countdown pauseAt={pauseAt} />}
    </div>
  )
  const saved = confirmed && !pendingEdits()
  return (
    <dialog ref={dialog} aria-labelledby="upgrade-title" aria-describedby="upgrade-status"
      onCancel={e => e.preventDefault()} className="upgrade-dialog">
      <svg className="upgrade-paper" viewBox="0 0 80 80" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M23 7h23l15 15v40a7 7 0 0 1-7 7H23a7 7 0 0 1-7-7V14a7 7 0 0 1 7-7Z" fill="var(--accent)" stroke="currentColor" strokeWidth="2.8" />
        <path d="M46 8v10a5 5 0 0 0 5 5h9" stroke="currentColor" strokeWidth="2.8" />
        <path d="M27 31h21M27 40h16M27 49h9" stroke="currentColor" opacity=".7" strokeWidth="3" />
        <circle cx="57" cy="57" r="17" fill="currentColor" stroke="var(--popover)" strokeWidth="3.5" />
        <path d="M57 64V50m-6 6 6-6 6 6" stroke="var(--primary-foreground)" strokeWidth="2.65" />
      </svg>
      <h2 id="upgrade-title">{t('System upgrade in progress')}</h2>
      <p id="upgrade-status" role="status">
        {saved ? editing.size ? t('Editing is paused. Your changes are saved.') : t('Editing is paused.')
          : t('Editing is paused while we check your changes.')}
        <br />
        {saved ? t('This tab will try to reconnect automatically.') : t('Please keep this tab open.')}
      </p>
      <div className="upgrade-wait" aria-hidden="true" />
    </dialog>
  )
}
