import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { toast } from 'sonner'
import type { ZoteroStatus } from '@coltex/shared'
import { confirmDialog } from '@/components/confirm'
import { Button } from '@/components/ui/button'
import { ZoteroLogo } from '@/components/service-icons'
import { Card, CardContent, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Spinner } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { t, tr } from '@/lib/i18n'
import { ServiceHeader } from './service-header'

const NEW_KEY_URL = 'https://www.zotero.org/settings/keys/new'

/** The person's Zotero connection, used to import their libraries into projects as .bib files (Settings → Sync services). */
export function ZoteroCard() {
  const [status, setStatus] = useState<ZoteroStatus>()
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)

  const [expanded, setExpanded] = useState(false)
  const [failed, setFailed] = useState(false)
  const load = () => {
    setFailed(false)
    api.zoteroStatus().then(setStatus, e => {
      setFailed(true)
      toast.error((e as Error).message)
    })
  }
  useEffect(load, [])

  const connect = async () => {
    setBusy(true)
    try {
      setStatus(await api.connectZotero(apiKey.trim()))
      setApiKey('')
      setExpanded(false)
      toast.success(t('Zotero connected'))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const disconnect = async () => {
    const ok = await confirmDialog({
      title: t('Disconnect Zotero?'),
      description: t('Files you linked from Zotero stay in their projects, but nobody can refresh them until you connect again.'),
      confirmLabel: t('Disconnect'),
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.disconnectZotero()
      setStatus({ connected: false })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card data-setting="zotero" className={expanded ? 'pb-0' : undefined}>
      <ServiceHeader icon={<ZoteroLogo />} name={t('Zotero')} description={t('Import libraries as .bib files and refresh them in your projects.')}
        status={status && (!status.connected ? t('Not connected') : status.username ? t('Connected as {name}.', { name: status.username }) : t('Connected'))}
        active={!!status?.connected} retry={failed ? load : undefined}>
        {status?.connected ? (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void disconnect()}>
            {t('Disconnect')}
          </Button>
        ) : (
          <Button variant={expanded ? 'ghost' : 'outline'} size="sm" disabled={!status || busy} aria-expanded={expanded}
            aria-controls={expanded ? 'zotero-connect' : undefined} onClick={() => { setExpanded(!expanded); setApiKey('') }}>
            {expanded ? <>{t('Collapse')} <ChevronUp /></> : <>{t('Connect')} <ChevronDown /></>}
          </Button>
        )}
      </ServiceHeader>
      {expanded && status && !status.connected && (
        <CardContent id="zotero-connect" className="grid gap-3 border-t bg-muted/35 py-4">
          <h3 className="font-medium">{t('Connect Zotero')}</h3>
          <CardDescription className="text-sm leading-relaxed" id="zotero-help">
            {tr('Create a key at {link} with read access to your library (and to groups, if you use them), then paste it here.', {
              link: (
                <a href={NEW_KEY_URL} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-4 hover:underline">
                  zotero.org/settings/keys
                </a>
              ),
            })}
          </CardDescription>
          <form className="grid gap-4" onSubmit={e => {
            e.preventDefault()
            void connect()
          }}>
            <div className="grid min-w-0 gap-2">
              <Label htmlFor="zotero-key">{t('API key')}</Label>
              <Input id="zotero-key" type="password" value={apiKey} onChange={e => setApiKey(e.target.value)}
                aria-describedby="zotero-help" autoComplete="off" spellCheck={false} className="h-9 rounded-md bg-background font-mono" autoFocus />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={() => { setExpanded(false); setApiKey('') }}>
                {t('Cancel')}
              </Button>
              <Button type="submit" disabled={busy || apiKey.trim().length < 10}>
                {busy && <Spinner />} {t('Connect')}
              </Button>
            </div>
          </form>
        </CardContent>
      )}
    </Card>
  )
}
