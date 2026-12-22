import { useEffect, useState } from 'react'
import type { PiRuntimeAction, PiRuntimeStatus } from '@coltex/shared'
import { toast } from 'sonner'
import { confirmDialog } from '@/components/confirm'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/api'
import { intlLocale, t } from '@/lib/i18n'

export function PiRuntimeCard({ onChanged }: { onChanged: () => Promise<void> }) {
  const [status, setStatus] = useState<PiRuntimeStatus>()
  const [pending, setPending] = useState(false)
  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const next = await api.piRuntime()
        if (live) {
          setStatus(next)
          timer = setTimeout(refresh, next.busy ? 1500 : 60_000)
        }
      } catch (e) {
        if (live) toast.error((e as Error).message)
      }
    }
    if (!pending) void refresh()
    return () => { live = false; clearTimeout(timer) }
  }, [pending])

  if (!status) return null
  const { current, compatible, previous, bundled, upstream, automatic, enabled, checkedAt } = status
  const busy = pending || status.busy
  const update = compatible && compatible.localeCompare(current, 'en', { numeric: true }) > 0
  async function run(action: PiRuntimeAction, title?: string) {
    if (title && !await confirmDialog({ title })) return
    setPending(true)
    try {
      const result = await api.piUpdate(action)
      setStatus(result)
      if (result.current !== current) await onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setPending(false)
    }
  }
  return (
    <Card className="lg:col-span-3">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {t('Pi runtime')} <span className="font-mono text-sm font-normal">{current}</span>
          {busy && <Spinner />}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {!enabled ? <span className="text-muted-foreground">{t('Bundled version only')}</span> : (
          <>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <span>{t('Bundled version')} · {bundled}</span>
              <span>{t('Latest compatible version')} · {compatible ?? '—'}</span>
              <span>{t('Latest upstream version')} · {upstream ?? '—'}</span>
              {compatible && <a className="text-primary hover:underline" target="_blank" rel="noreferrer"
                href={`https://github.com/earendil-works/pi/blob/v${compatible}/packages/agent/CHANGELOG.md`}>{t('Pi changelog')}</a>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" disabled={busy} onClick={() => run({ action: 'check' })}>{t('Check for updates')}</Button>
              {update && compatible && <Button disabled={busy} onClick={() => run({ action: 'install', version: compatible }, t('Switch to Pi {version}?', { version: compatible }))}>
                {t('Install {version}', { version: compatible })}
              </Button>}
              {previous && previous !== current && <Button variant="outline" disabled={busy} onClick={() => run({ action: 'rollback' }, t('Switch to Pi {version}?', { version: previous }))}>
                {t('Restore {version}', { version: previous })}
              </Button>}
              {current !== bundled && previous !== bundled && <Button variant="outline" disabled={busy} onClick={() => run({ action: 'bundled' }, t('Switch to Pi {version}?', { version: bundled }))}>
                {t('Restore {version}', { version: bundled })}
              </Button>}
              <label className="flex items-center gap-2 sm:ml-auto">
                <Switch checked={automatic} disabled={busy} onCheckedChange={value => run({ action: 'automatic', enabled: value })} />
                {t('Automatic Pi updates')}
              </label>
            </div>
            {checkedAt && <span className="text-muted-foreground">{t('Last checked: {time}', { time: new Date(checkedAt).toLocaleString(intlLocale()) })}</span>}
          </>
        )}
        {status.error && <p role="alert" className="break-words text-destructive">{status.error}</p>}
      </CardContent>
    </Card>
  )
}
