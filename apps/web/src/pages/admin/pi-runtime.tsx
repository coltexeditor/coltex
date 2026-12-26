import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PiComparison, PiRuntimeStatus } from '@coltex/shared'
import { ArrowRight, ArrowUpRight, Check, ChevronDown, ChevronRight, CircleAlert, CircleCheck, RefreshCw, Search, X } from 'lucide-react'
import { ProviderIcon, ToolIcon } from '@/components/provider-icon'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/api'
import { timeAgo } from '@/lib/format'
import { t } from '@/lib/i18n'
import { usePiRuntime } from './use-pi-runtime'

function order(a: string, b: string) {
  return b.localeCompare(a, 'en', { numeric: true })
}

function VersionList({ status, disabled, choose, query, setQuery }: {
  status: PiRuntimeStatus
  disabled: boolean
  query: string
  setQuery: (value: string) => void
  choose: (version: string) => void
}) {
  const { current, bundled, compatible } = status
  const input = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const search = query.trim().toLowerCase().replace(/^(?:pi\s*)?v?/, '')
  const versions = new Set([...status.versions, current, bundled])
  // A legacy channel may advertise an upgrade without a model catalog.
  if (compatible && order(compatible, current) < 0) versions.add(compatible)
  const long = versions.size > 6
  const pinned = new Set([compatible, current, bundled].filter((v): v is string => !!v && versions.has(v)))
  const sorted = [...versions].sort(order)
  const grouped = long && !search
  const visible = grouped ? [...new Set([...pinned, ...sorted])] : sorted.filter(v => v.startsWith(search))
  const choices = visible.filter(v => v !== current)
  useLayoutEffect(() => { results.current?.scrollTo(0, 0) }, [query, compatible])
  function focusRow(index: number) {
    if (index < 0) input.current?.focus()
    else results.current?.querySelectorAll('button')[index]?.focus()
  }
  return (
    <div className="flex min-h-0 flex-col">
      <div className="px-4 pt-4 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input ref={input} type="text" aria-label={t('Search versions…')} autoComplete="off" placeholder={t('Search versions…')}
            className="h-9 pl-9 pr-[5.25rem] max-[370px]:text-sm" value={query} onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); focusRow(0) }
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && choices.length === 1 && !disabled) {
                e.preventDefault()
                choose(choices[0]!)
              }
            }} />
          <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
            <span className="text-xs text-muted-foreground tabular-nums" role="status">{visible.length} / {versions.size}</span>
            {query && <Button variant="ghost" size="icon-xs" aria-label={t('Clear search')}
              onClick={() => { setQuery(''); input.current?.focus() }}><X /></Button>}
          </div>
        </div>
      </div>
      <div ref={results} style={long ? undefined : { height: 49 * versions.size + 6 }}
        className={'min-h-0 overflow-y-auto overscroll-contain px-3 ' + (long ? 'h-[20.4375rem] [@media(max-height:600px)]:h-[17.375rem]' : 'pb-1.5')}>
        {!visible.length && <div className="flex h-full items-center justify-center text-muted-foreground">{t('No results')}</div>}
        {visible.map((version, i) => {
          const active = version === current
          const note = version === compatible ? t('Latest') : version === bundled ? t('Bundled') : ''
          const row = <>
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-medium tabular-nums">{version}</span>
              {note && <span className="text-xs text-muted-foreground">{note}</span>}
            </span>
            {active ? <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-success"><Check className="size-4" />{t('Current')}</span>
              : <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
          </>
          const style = 'flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left min-h-11'
          return (
            <div key={version} className={i ? 'border-t py-0.5' : 'py-0.5'}>
              {grouped && i === pinned.size && <div className="px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground">{t('Other versions')}</div>}
              {active ? <div className={style} aria-current="true">{row}</div> :
                <button disabled={disabled} className={style + ' hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50'}
                  onClick={() => choose(version)} onKeyDown={e => {
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                      e.preventDefault()
                      focusRow(choices.indexOf(version) + (e.key === 'ArrowDown' ? 1 : -1))
                    }
                  }}>{row}</button>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ModelChanges({ changes }: { changes: PiComparison['changes'] }) {
  return (
    <details className="group/list overflow-hidden rounded-lg border">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 hover:bg-muted/60 max-[370px]:gap-1 max-[370px]:px-2 max-[370px]:text-xs [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 text-muted-foreground group-open/list:rotate-90" />
        <span className="font-medium">{t('Model changes')}</span>
        <span className="ml-auto text-success tabular-nums">+{changes.reduce((n, p) => n + p.added.length, 0)}</span>
        <span className="text-destructive tabular-nums">−{changes.reduce((n, p) => n + p.removed.length, 0)}</span>
      </summary>
      <div className="max-h-[clamp(9rem,26dvh,18rem)] divide-y overflow-y-auto overscroll-contain border-t">
        {changes.map(change => (
          <details key={change.provider} className="group/item">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 hover:bg-muted/40 [&::-webkit-details-marker]:hidden">
              <ProviderIcon provider={change.provider} className="size-4" />
              <span className="min-w-0 flex-1 truncate">{change.provider}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{change.before ?? '—'} → {change.after ?? '—'}</span>
              <ChevronDown className="size-4 text-muted-foreground group-open/item:rotate-180" />
            </summary>
            <div className="grid gap-1 bg-muted/40 px-3 py-2 font-mono text-xs wrap-anywhere">
              {change.removed.map(id => <div key={id}><span className="text-destructive">− </span>{id}</div>)}
              {change.added.map(id => <div key={id}><span className="text-success">+ </span>{id}</div>)}
            </div>
          </details>
        ))}
      </div>
    </details>
  )
}

function ConfirmSwitch({ status, version, connected, cancel, confirm }: {
  status: PiRuntimeStatus
  version: string
  connected: string[]
  cancel: () => void
  confirm: () => void
}) {
  const hasCatalog = status.versions.includes(version)
  const pausesUpdates = version === status.bundled ||
    version !== status.compatible || order(version, status.current) > 0
  const [comparison, setComparison] = useState<PiComparison>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (!hasCatalog) return
    let live = true
    api.piCompare(version).then(data => {
      if (live) setComparison(data)
    }).catch(e => { if (live) setError((e as Error).message) })
    return () => { live = false }
  }, [hasCatalog, version, status.current])
  const changes = comparison?.changes.toSorted((a, b) =>
    Number(connected.includes(b.provider)) - Number(connected.includes(a.provider)) ||
    b.removed.length - a.removed.length)
  const stale = comparison && (comparison.current !== status.current || comparison.target !== version)
  const blocked = hasCatalog && (!comparison || stale || comparison.missing.length > 0)
  return (
    <>
      <div className="grid min-h-0 gap-4 overflow-y-auto overscroll-contain p-5 max-[360px]:p-3">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-xl bg-muted/60 px-2 py-3 text-center tabular-nums">
          <div><div className="mb-1 text-xs text-muted-foreground">{t('Current')}</div><div className="text-xl font-medium">{status.current}</div></div>
          <ArrowRight className="size-5 text-muted-foreground" />
          <div><div className="mb-1 text-xs text-muted-foreground">{t('Switch to')}</div><div className="text-xl font-medium text-primary">{version}</div></div>
        </div>
        {stale ? <p role="alert">{t('Model comparison unavailable. Check the release notes before switching.')}</p>
          : changes ? <ModelChanges changes={changes} /> : error ? <p role="alert" className="text-destructive wrap-anywhere">{error}</p>
          : hasCatalog ? <Spinner className="mx-auto" /> : <p>{t('Model comparison unavailable. Check the release notes before switching.')}</p>}
        {!!comparison?.missing.length && <p role="alert" className="text-destructive wrap-anywhere">
          {t('Missing Auto models. Change the routing configuration first.')} {comparison.missing.join(', ')}
        </p>}
        {status.automatic && pausesUpdates && <p className="text-amber-800 dark:text-amber-300">{t('This switch turns off automatic updates.')}</p>}
      </div>
      <DialogFooter className="m-0 flex-row flex-wrap items-center justify-end gap-2 p-4">
        <Button variant="outline" onClick={cancel}>{t('Cancel')}</Button>
        <Button disabled={blocked || status.busy} onClick={confirm}>{t('Switch version')}</Button>
      </DialogFooter>
    </>
  )
}

function Checked({ at }: { at: number }) {
  // Only the relative label changes while idle. No server requests.
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick(n => n + 1), 30_000)
    return () => clearInterval(timer)
  }, [])
  return <time dateTime={new Date(at).toISOString()}>{t('Last checked: {time}', { time: timeAgo(new Date(at)) })}</time>
}

export function PiRuntimeCard({ connected, onChanged }: { connected: string[]; onChanged: () => Promise<void> }) {
  const { status, pending, run, error } = usePiRuntime(onChanged)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [selection, select] = useState<string>()
  const [attempt, setAttempt] = useState<string>()
  const handle = useRef<HTMLButtonElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const target = status?.target ?? attempt
  const working = pending === 'switch' || !!status?.target
  const listing = !selection && !target
  // Follow a switch that was already running when this page opened.
  useEffect(() => {
    if (status?.target) setAttempt(status.target)
  }, [status?.target])
  function focusDialog() {
    const search = listing && matchMedia('(pointer:fine)').matches && title.current?.closest('[role=dialog]')?.querySelector('input')
    const element = search || title.current
    element?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => { if (open) focusDialog() }, [open, listing, target, working])

  if (!status) return error ? <p role="alert" className="text-destructive">{error}</p> : null
  const { current, compatible, bundled, upstream, automatic, enabled, checkedAt, download } = status
  const busy = !!pending || status.busy
  const checking = pending === 'check' || (status.busy && !working)
  const update = compatible && order(compatible, current) < 0
  const available = update ? t('Pi {version} available', { version: compatible }) : compatible === current ? t('Latest') : null
  const upstreamNote = upstream && upstream !== compatible && <span>{t('Latest upstream version')} · {upstream}</span>
  const percent = download && download.total > 0 ? Math.min(100, Math.floor(download.received * 100 / download.total)) : null
  const progress = !target ? null : percent !== null ? t('Downloading Pi {version}', { version: target }) : t('Switching to Pi {version}…', { version: target })
  const success = current === target
  function list() {
    select(undefined)
    setAttempt(undefined)
  }
  function start(version: string) {
    setAttempt(version)
    void run(version === bundled ? { action: 'bundled' } : { action: 'install', version })
  }
  const checkButton = (footer = false) => (
    <Button variant={footer ? 'outline' : 'ghost'} disabled={busy} onClick={() => run({ action: 'check' })}
      className="h-auto min-h-8 whitespace-normal max-sm:min-h-9 max-sm:gap-1 max-sm:px-1 max-sm:text-xs">
      {checking ? <Spinner /> : <RefreshCw className="text-muted-foreground" />}
      {checking ? t('Checking…') : t('Check for updates')}
    </Button>
  )
  const caption = available ?? upstreamNote
  const checked = checkedAt && <Checked at={checkedAt} />
  return (
    <Card data-setting="pi-runtime" className="col-span-full">
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex shrink-0 rounded-lg border bg-background p-2"><ToolIcon logo="pi" className="size-6" /></span>
            <div className="min-w-0">
              <CardTitle className="flex flex-wrap items-center gap-2">
                <span>{t('Pi runtime')} <span className="tabular-nums">{current}</span></span>
                <a className="inline-flex items-center gap-1 rounded-sm text-sm font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  href={`https://github.com/earendil-works/pi/blob/v${current}/packages/agent/CHANGELOG.md`} target="_blank" rel="noreferrer">
                  {t('Pi changelog')}<ArrowUpRight className="size-3.5" />
                </a>
              </CardTitle>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground" role="status">
                {working ? <span className="tabular-nums">{progress}{percent !== null && ' · ' + percent + '%'}</span>
                  : <>
                    {caption && <span className="tabular-nums">{caption}</span>}
                    {caption && checkedAt && <span aria-hidden="true">·</span>}
                    {checked}
                  </>}
              </div>
            </div>
          </div>
          <div className={'flex items-center gap-2 max-sm:grid max-sm:w-full ' + (enabled && !working ? 'max-sm:grid-cols-2 max-[370px]:grid-cols-1!' : '')}>
            {!working && checkButton()}
            {enabled && <Button ref={handle} variant="outline" aria-haspopup="dialog" disabled={checking || pending === 'automatic'}
              className="h-auto min-h-8 whitespace-normal max-sm:min-h-9 max-sm:gap-1 max-sm:px-1 max-sm:text-xs"
              onClick={() => { setQuery(''); if (!working) list(); setOpen(true) }}>
              {working ? t('View progress') : t('Manage versions')}<ChevronRight className="size-4 text-muted-foreground" />
            </Button>}
          </div>
        </div>
        {enabled && <label className="flex cursor-pointer items-center justify-between gap-3 border-t pt-3" htmlFor="pi-auto">
          <span className="flex flex-col gap-0.5">
            <span className="font-medium">{t('Automatic Pi updates')}</span>
            <span className="text-xs text-muted-foreground">{t('Install updates signed by ColTex.')}</span>
          </span>
          <Switch id="pi-auto" aria-label={t('Automatic Pi updates')} checked={automatic} disabled={busy}
            onCheckedChange={value => run({ action: 'automatic', enabled: value })} />
        </label>}
        {error && !open && <p role="alert" className="text-sm text-destructive wrap-anywhere">{error}</p>}
      </CardContent>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 max-h-[calc(100dvh-2rem)] sm:max-w-lg"
          onEscapeKeyDown={e => { if (listing && query) { e.preventDefault(); setQuery('') } }}
          onOpenAutoFocus={e => { e.preventDefault(); focusDialog() }}
          onCloseAutoFocus={e => { e.preventDefault(); handle.current?.focus({ preventScroll: true }) }}>
          <DialogHeader className="border-b p-5 pr-12">
            <DialogTitle ref={title} tabIndex={-1} className="flex items-center gap-2 outline-none">
              <ToolIcon logo="pi" className="size-5" />
              {listing ? t('Pi versions') : t('Switch Pi version')}
            </DialogTitle>
            <DialogDescription className="sr-only">{listing ? t('Search versions…') : target ?? selection}</DialogDescription>
          </DialogHeader>
          {target ? <>
            <div className="min-h-0 overflow-y-auto overscroll-contain">
              <div className="grid min-h-[min(10.875rem,38dvh)] place-items-center px-5 py-4">
                <div className="flex w-full min-w-0 flex-col items-center justify-center gap-3 text-center font-medium" role="status">
                  {working ? percent !== null ? <>
                    <span>{progress}</span>
                    <Progress value={percent} aria-label={t('Download progress')} aria-valuenow={percent} className="h-2 w-full max-w-xs" />
                    <span className="text-primary tabular-nums">{percent}%</span>
                  </> : <><Spinner className="size-7 text-primary" /><span>{progress}</span></>
                    : success ? <><CircleCheck className="size-8 text-success" />{t('Pi {version} is now active', { version: current })}</>
                      : <><CircleAlert className="size-8 text-destructive" />
                        <p>{t('Pi {version} is still active.', { version: current })}</p>
                        {error && <p role="alert" className="text-muted-foreground font-normal wrap-anywhere">{error}</p>}
                      </>}
                </div>
              </div>
            </div>
            <DialogFooter className="m-0 flex-row flex-wrap items-center justify-end gap-2 p-4">
              {working ? <Button variant="outline" onClick={() => setOpen(false)}>{t('Run in background')}</Button>
                : success ? <Button onClick={() => setOpen(false)}>{t('Done')}</Button>
                  : <>
                    <Button variant="outline" onClick={list}>{t('Back to versions')}</Button>
                    <Button onClick={() => start(target)}>{t('Retry')}</Button>
                  </>}
            </DialogFooter>
          </> : selection ? <ConfirmSwitch key={selection} status={status} version={selection} connected={connected} cancel={list} confirm={() => start(selection)} />
            : <>
              <VersionList status={status} disabled={busy} choose={select} query={query} setQuery={setQuery} />
              <DialogFooter className="m-0 flex-row flex-wrap items-center justify-end gap-2 p-4 max-[400px]:flex-col max-[400px]:items-stretch">
                <div className="mr-auto flex min-w-0 flex-col gap-0.5 text-xs text-muted-foreground max-[400px]:mx-auto max-[400px]:text-center" role="status">
                  {upstreamNote}
                  {checked}
                  {error && <p role="alert" className="max-h-16 overflow-auto text-destructive wrap-anywhere">{error}</p>}
                </div>
                {checkButton(true)}
              </DialogFooter>
            </>}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
