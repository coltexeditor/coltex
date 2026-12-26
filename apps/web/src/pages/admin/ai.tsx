import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  CircleCheck,
  ExternalLink,
  Globe,
  KeyRound,
  LogIn,
  MoreHorizontal,
  Plus,
  Power,
  Server,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import type {
  AiAdminState,
  AiLoginState,
  AiModelInfo,
  AiProviderCheck,
  AiProviderStatus,
  AiSettingsPatch,
  CustomAiProvider,
  WebSearchService,
} from '@coltex/shared'
import { autoThinking, ThinkingLevel, WEB_SEARCH_SERVICES } from '@coltex/shared'
import { confirmDialog } from '@/components/confirm'
import { PiRuntimeCard } from './pi-runtime'
import { ModelIcon, ProviderIcon, ToolIcon } from '@/components/provider-icon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { EndpointDialog } from './endpoint-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { modelFilter, thinkingLabel } from '@/lib/ai'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Spinner } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { plural, t, tr, translateServerMessage } from '@/lib/i18n'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

function methodLabel(p: AiProviderStatus): string {
  if (p.configured?.type === 'oauth') return p.oauth?.subscription ? t('Subscription') : 'OAuth'
  if (p.configured?.source === 'no key') return t('No key needed')
  if (p.configured?.source && !['stored credential', 'OAuth'].includes(p.configured.source)) return t('From {source}', { source: p.configured.source })
  return t('API key')
}

/** One independent check per connected card. Updating Auto does not probe again. */
function ProviderLatency({ provider, service }: { provider: string; service?: WebSearchService }) {
  const [check, setCheck] = useState<AiProviderCheck>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(() => {
      const probe = service ? api.aiWebCheck(service, signal) : api.aiProviderCheck(provider, signal)
      probe.then(
        result => { if (!signal.aborted) setCheck(result) },
        () => { if (!signal.aborted) setCheck({ status: 'failed' }) },
      )
    }, 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [provider, service])

  const reachable = check?.status === 'reachable' && (!service || check.via === 'key')
  const label = !check ? t('Checking…') : reachable ? `${service ? t('API key verified') + ' · ' : ''}${formatNumber(check.ms)} ms`
    : check.status === 'unsupported' || check.status === 'reachable' ? t('Check unavailable')
    : check.status === 'denied' ? t('Access denied')
    : check.status === 'timeout' ? t('Request timed out')
    : check.http ? `HTTP ${check.http}` : t('Connection failed')
  const detail = reachable ? (check.via === 'key' ? t('API key verified') : t('Model list reachable')) : label
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} role="status" className={cn('inline-flex max-w-full items-center gap-1.5 text-xs tabular-nums',
          reachable ? 'text-emerald-700 dark:text-emerald-400' :
            !check || check.status === 'unsupported' ? 'text-muted-foreground' : 'text-amber-700 dark:text-amber-400')}>
          <span className="size-1.5 shrink-0 rounded-full bg-current" />
          <span className={service ? 'wrap-anywhere' : 'truncate'}>{label}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{detail}</TooltipContent>
    </Tooltip>
  )
}

export function AdminAiPage() {
  const [state, setState] = useState<AiAdminState>()
  const [models, setModels] = useState<AiModelInfo[]>([])
  const [login, setLogin] = useState<AiLoginState>()
  const [connecting, setConnecting] = useState(false)
  const [revisions, setRevisions] = useState<Record<string, number>>({})
  const recheck = (id: string) => setRevisions(prev => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }))
  const [addingEndpoint, setAddingEndpoint] = useState(false)
  const [editing, setEditing] = useState<CustomAiProvider>()

  const load = useCallback(async () => {
    const [s, m] = await Promise.all([api.aiAdmin(), api.aiModels()])
    setState(s)
    setModels(m)
  }, [])

  useEffect(() => {
    load().catch(e => toast.error((e as Error).message))
  }, [load])

  const save = async (patch: AiSettingsPatch, message?: string) => {
    try {
      await api.aiUpdateSettings(patch)
      if (message) toast.success(message)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const startLogin = async (provider: string, type: 'api_key' | 'oauth') => {
    setConnecting(false)
    try {
      setLogin(await api.aiLogin(provider, type))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = async (p: AiProviderStatus) => {
    const ok = await confirmDialog({
      title: t('Disconnect {name}?', { name: p.name }),
      description: t('The stored credential is deleted. People using its models move to another model they may use.'),
      confirmLabel: t('Disconnect'),
      destructive: true,
    })
    if (!ok) return
    await api.aiLogout(p.id).catch(e => toast.error((e as Error).message))
    toast.success(t('Disconnected {name}', { name: p.name }))
    await load()
  }

  if (!state) {
    return (
      <>
        <div className="grid gap-6 grid-cols-1 lg:grid-cols-[minmax(0,1.8fr)_minmax(23rem,1fr)]">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      </>
    )
  }

  const { settings, providers } = state
  const connected = providers.filter(p => p.configured)
  const endpoints = new Map(settings.customProviders.map(p => [p.id, p]))
  const providerName = (id: string) => providers.find(p => p.id === id)?.name ?? id
  const inAuto = (id: string) => [settings.auto.judge, settings.auto.light, settings.auto.strong].some(r => r?.provider === id)

  return (
    <>
      {/* Providers and the auto choice side by side (one height); the endpoints below, full width. */}
      <div className="grid gap-6 grid-cols-1 lg:grid-cols-[minmax(0,1.8fr)_minmax(23rem,1fr)]">
        <div className="grid min-w-0 [&>[data-slot=card]]:h-full">
          {/* Providers */}
          <Card data-setting="providers">
            <CardHeader>
              <CardTitle>{t('Providers')}</CardTitle>
              <CardAction>
                <Button onClick={() => setConnecting(true)}>
                  <Plus /> {t('Connect')}
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent>
              {connected.length === 0 ? (
                <button
                  onClick={() => setConnecting(true)}
                  className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:bg-accent/40"
                >
                  <span className="flex -space-x-2">
                    {['anthropic', 'openai', 'deepseek', 'google'].map(id => (
                      <span key={id} className="rounded-full border-2 border-card bg-card p-1.5 shadow-sm">
                        <ProviderIcon provider={id} className="size-5" />
                      </span>
                    ))}
                  </span>
                  {t('Connect your first provider')}
                </button>
              ) : (
                <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3">
                  <AnimatePresence initial={false}>
                    {connected.map((p, i) => (
                      <motion.div
                        key={p.id}
                        layout
                        initial={{ opacity: 0, scale: 0.97 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.97 }}
                        transition={{ delay: i * 0.04 }}
                        className="flex items-center gap-3 rounded-xl border bg-card p-3 transition-shadow hover:shadow-md"
                      >
                        <span className="rounded-lg border bg-background p-2">
                          <ProviderIcon provider={p.id} localService={endpoints.get(p.id)?.localService} hint={`${p.name} ${endpoints.get(p.id)?.baseUrl ?? ''}`} className="size-6" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 truncate text-sm font-medium">
                            {p.name}
                            {inAuto(p.id) && <Badge className="h-4 px-1.5 text-[11px]">{t('Used by Auto')}</Badge>}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                            <span>{methodLabel(p)} · {plural(p.modelCount, '{n} model', '{n} models')}</span>
                            <ProviderLatency key={revisions[p.id] ?? 0} provider={p.id} />
                          </div>
                          {p.health.state !== 'healthy' && p.health.lastError && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <div className="mt-1 truncate text-xs text-red-600 dark:text-red-400">
                                  {p.health.state === 'open'
                                    ? t('Failing; requests go to other models for now')
                                    : plural(p.health.failures, '{n} failed request in a row', '{n} failed requests in a row')}
                                </div>
                              </TooltipTrigger>
                              <TooltipContent className="max-w-sm">{p.health.lastError}</TooltipContent>
                            </Tooltip>
                          )}
                        </div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={t('{name} actions', { name: p.name })}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {p.oauth && (
                              <DropdownMenuItem onSelect={() => void startLogin(p.id, 'oauth')}>
                                <LogIn /> {t('Sign in again')}
                              </DropdownMenuItem>
                            )}
                            {p.apiKey && (
                              <DropdownMenuItem onSelect={() => void startLogin(p.id, 'api_key')}>
                                <KeyRound /> {p.custom ? t('Set API key') : t('Change API key')}
                              </DropdownMenuItem>
                            )}
                            {p.stored && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem variant="destructive" onSelect={() => void remove(p)}>
                                  <Trash2 /> {t('Disconnect')}
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
        <div className="grid min-w-0 [&>[data-slot=card]]:h-full">
          <AutoRoutingCard settings={settings} models={models} providerName={providerName} onSave={save} />
        </div>
        <div className="grid min-w-0 [&>[data-slot=card]]:h-full">
          <WebSearchCard deepseekRevision={revisions.deepseek ?? 0} state={state} providerName={providerName} onSave={save} onChanged={load} />
        </div>
        <div className="grid min-w-0 [&>[data-slot=card]]:h-full">
          {/* Self-hosted */}
          <Card data-setting="endpoints">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Server className="size-4 text-muted-foreground" /> {t('Self-hosted endpoints')}
              </CardTitle>
              <CardAction>
                <Button variant="outline" onClick={() => setAddingEndpoint(true)}>
                  <Plus /> {t('Add')}
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="grid grid-cols-1 content-start gap-2">
              {settings.customProviders.length === 0 ? (
                <button
                  onClick={() => setAddingEndpoint(true)}
                  className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:bg-accent/40"
                >
                  <span className="flex -space-x-2">
                    {['ollama', 'lmstudio', 'vllm', 'llamacpp', 'apple'].map(id => (
                      <span key={id} className="rounded-full border-2 border-card bg-card p-1.5 shadow-sm">
                        <ToolIcon logo={id} className="size-5" />
                      </span>
                    ))}
                  </span>
                  {t('Add a self-hosted endpoint')}
                </button>
              ) : (
                settings.customProviders.map(p => (
                  <div key={p.id} className="flex items-center gap-3 rounded-xl border bg-card p-3">
                    <span className="rounded-lg border bg-background p-2">
                      <ProviderIcon provider={p.id} localService={p.localService} hint={`${p.name} ${p.baseUrl}`} className="size-6" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{p.name}</div>
                      <div className="truncate font-mono text-xs text-muted-foreground">
                        {p.baseUrl} · {p.api === 'openai-responses' ? 'Responses' : 'Chat Completions'} · {p.models.map(m => m.id).join(', ')}
                      </div>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => { setEditing(p); setAddingEndpoint(true) }}>{t('Edit')}</Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t('Remove {name}', { name: p.name })}
                      onClick={async () => {
                        if (await confirmDialog({ title: t('Remove {name}?', { name: p.name }), confirmLabel: t('Remove'), destructive: true })) {
                          void save({ customProviders: settings.customProviders.filter(x => x.id !== p.id) }, t('Removed {name}', { name: p.name }))
                        }
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
        <PiRuntimeCard connected={connected.map(p => p.id)} onChanged={load} />
      </div>

      <ConnectDialog open={connecting} onOpenChange={setConnecting} providers={providers.filter(p => !p.custom)} onConnect={startLogin} />
      <EndpointDialog
        open={addingEndpoint}
        onOpenChange={open => { setAddingEndpoint(open); if (!open) setEditing(undefined) }}
        existing={settings.customProviders}
        editing={editing}
        hasKey={!!editing && providers.some(p => p.id === editing.id && p.configured?.source === 'stored credential')}
        onSave={async (provider, key) => {
          const customProviders = editing ? settings.customProviders.map(p => p.id === provider.id ? provider : p) : [...settings.customProviders, provider]
          await api.aiUpdateSettings({
            customProviders,
            ...(key !== undefined && { customKey: { providerId: provider.id, key } }),
          })
          setAddingEndpoint(false)
          setEditing(undefined)
          recheck(provider.id)
          await load()
          toast.success(editing ? t('Saved') : t('Added {name}', { name: provider.name }))
        }}
      />
      {login && (
        <LoginDialog
          initial={login}
          providerName={providerName(login.providerId)}
          onClose={connected => {
            if (connected) recheck(login.providerId)
            setLogin(undefined)
            void load()
          }}
        />
      )}
    </>
  )
}

/** Searchable model picker grouped by provider (OpenRouter alone lists hundreds). */
function ModelPicker(props: {
  models: AiModelInfo[]
  openBelow: boolean
  label: string
  disabled: boolean
  value?: AiModelInfo
  providerName: (id: string) => string
  onChange: (m: AiModelInfo) => void
  onClear?: () => void
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (!open || !props.openBelow) return
    // Leave room for search and several rows, scrolling the settings pane
    // only when the trigger is too close to the bottom of the viewport.
    const makeRoom = () => trigger.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    makeRoom()
    window.addEventListener('resize', makeRoom)
    window.visualViewport?.addEventListener('resize', makeRoom)
    return () => {
      window.removeEventListener('resize', makeRoom)
      window.visualViewport?.removeEventListener('resize', makeRoom)
    }
  }, [open, props.openBelow])
  const groups = useMemo(() => {
    const map = new Map<string, AiModelInfo[]>()
    for (const m of props.models) map.set(m.provider, [...(map.get(m.provider) ?? []), m])
    return [...map]
  }, [props.models])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button ref={trigger} variant="outline" role="combobox" aria-label={props.label} aria-expanded={open} disabled={props.disabled || (!props.models.length && !props.onClear)}
          className={cn('h-9 w-full min-w-0 justify-start gap-2 rounded-md px-2.5 font-normal', props.openBelow && 'scroll-mb-[min(14rem,40dvh)]')}>
          {props.value ? (
            <>
              <ModelIcon provider={props.value.provider} id={props.value.id} localService={props.value.localService} className="size-4 shrink-0" />
              <span className="truncate" title={`${props.value.name} · ${props.providerName(props.value.provider)}`}>{props.value.name}</span>
            </>
          ) : (
            <span className="truncate text-muted-foreground">{props.models.length ? t('Choose a model…') : t('Connect a provider first')}</span>
          )}
          <ChevronDown className="ml-auto text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="bottom" align="start" avoidCollisions={!props.openBelow} collisionPadding={8}
        className="max-h-(--radix-popover-content-available-height) w-(--radix-popover-trigger-width) max-w-[calc(100dvw-1rem)] overflow-hidden p-0 min-w-[min(20rem,calc(100dvw-4rem))]">
        <Command filter={modelFilter} className="h-auto min-h-0 [&>[data-slot=command-input-wrapper]]:shrink-0">
          <CommandInput placeholder={t('Search models…')} />
          <CommandList className="min-h-0 max-h-80 overscroll-contain">
            <CommandEmpty>{t('No model found')}</CommandEmpty>
            {groups.map(([provider, list]) => (
              <CommandGroup
                key={provider}
                heading={
                  <span className="flex items-center gap-1.5">
                    <ProviderIcon provider={provider} localService={list[0]?.localService} className="size-3.5" /> {props.providerName(provider)}
                  </span>
                }
              >
                {list.map(m => (
                  <CommandItem
                    key={`${m.provider}/${m.id}`}
                    value={`${props.providerName(provider)} ${m.name} ${m.id}`}
                    onSelect={() => {
                      setOpen(false)
                      props.onChange(m)
                    }}
                  >
                    <ModelIcon provider={m.provider} id={m.id} localService={m.localService} className="size-4" />
                    <span className="min-w-0 flex-1 whitespace-normal wrap-anywhere">{m.name}</span>
                    {m.reasoning && (
                      <Badge variant="secondary" className="h-4 px-1.5 text-[11px]">
                        {t('reasoning')}
                      </Badge>
                    )}
                    <Check className={cn('size-4', props.value === m ? 'opacity-100' : 'opacity-0')} />
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
          {props.onClear && (
            <button type="button" className="flex h-8 shrink-0 items-center gap-2 border-t px-3 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => { setOpen(false); props.onClear?.() }}>
              <X className="size-3.5" />{t('Clear')} · {props.label}
            </button>
          )}
        </Command>
      </PopoverContent>
    </Popover>
  )
}

/** Pick a provider, then how to connect it. */
function ConnectDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  providers: AiProviderStatus[]
  onConnect: (provider: string, type: 'api_key' | 'oauth') => void
}) {
  const [picked, setPicked] = useState<AiProviderStatus>()
  useEffect(() => {
    if (props.open) setPicked(undefined)
  }, [props.open])

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="shrink-0 p-5 pr-11 pb-3">
          <DialogTitle className="leading-snug wrap-anywhere">{picked ? t('Connect {name}', { name: picked.name }) : t('Connect a provider')}</DialogTitle>
          {picked && <DialogDescription>{t('Choose how to sign in')}</DialogDescription>}
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto">
          {!picked ? (
            <div className="motion-safe:animate-in motion-safe:fade-in-0">
              <Command className="rounded-none border-t">
                <CommandInput placeholder={t('Search providers…')} />
                <CommandList className="max-h-[min(24rem,calc(100dvh-9rem))]">
                  <CommandEmpty>{t('No provider found')}</CommandEmpty>
                  <CommandGroup>
                    {props.providers.map(p => (
                      <CommandItem key={p.id} value={`${p.name} ${p.id}`} onSelect={() => setPicked(p)} className="gap-3 py-2">
                        <ProviderIcon provider={p.id} hint={p.name} className="size-5" />
                        <span className="flex-1">{p.name}</span>
                        {p.oauth?.subscription && <Badge variant="secondary">{t('Subscription')}</Badge>}
                        {p.configured && (
                          <Badge variant="outline" className="gap-1">
                            <span className="size-1.5 rounded-full bg-emerald-500" /> {t('Connected')}
                          </Badge>
                        )}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </div>
          ) : (
            <div key="method" className="grid grid-cols-1 gap-3 border-t p-5 wrap-anywhere motion-safe:animate-in motion-safe:fade-in-0">
              <div className="flex items-center gap-3 rounded-xl bg-muted/60 p-3">
                <ProviderIcon provider={picked.id} hint={picked.name} className="size-8" />
                <div className="text-sm">
                  <div className="font-medium">{picked.name}</div>
                  <div className="text-xs text-muted-foreground">{plural(picked.modelCount, '{n} model', '{n} models')}</div>
                </div>
              </div>
              {picked.oauth && (
                <button
                  onClick={() => props.onConnect(picked.id, 'oauth')}
                  className="flex items-center gap-3 rounded-xl border p-4 text-left transition-all hover:border-primary hover:bg-accent/40"
                >
                  <span className="rounded-lg bg-primary p-2 text-primary-foreground">
                    <LogIn className="size-4" />
                  </span>
                  <span className="grid">
                    <span className="text-sm font-medium">{picked.oauth.name}</span>
                    <span className="text-xs text-muted-foreground">{picked.oauth.subscription ? t('Sign in with an account (uses its subscription)') : t('Sign in with an account')}</span>
                  </span>
                </button>
              )}
              {picked.apiKey && (
                <button
                  onClick={() => props.onConnect(picked.id, 'api_key')}
                  className="flex items-center gap-3 rounded-xl border p-4 text-left transition-all hover:border-primary hover:bg-accent/40"
                >
                  <span className="rounded-lg bg-muted p-2 text-foreground">
                    <KeyRound className="size-4" />
                  </span>
                  <span className="grid">
                    <span className="text-sm font-medium">{picked.apiKey}</span>
                    <span className="text-xs text-muted-foreground">{t('Paste a key from the provider’s console')}</span>
                  </span>
                </button>
              )}
              <Button variant="ghost" className="justify-self-start" onClick={() => setPicked(undefined)}>
                ← {t('All providers')}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Drives a provider login: shows links and codes, and answers the flow's questions. */
function LoginDialog({ initial, providerName, onClose }: { initial: AiLoginState; providerName: string; onClose: (connected: boolean) => void }) {
  const [login, setLogin] = useState(initial)
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (login.status !== 'running') return
    const timer = setInterval(() => {
      api.aiLoginState(login.id).then(setLogin, e => setError((e as Error).message))
    }, 1000)
    return () => clearInterval(timer)
  }, [login.id, login.status])

  useEffect(() => {
    if (login.status === 'done') {
      toast.success(t('Connected {name}', { name: providerName }))
      const timer = setTimeout(() => onClose(true), 600)
      return () => clearTimeout(timer)
    }
  }, [login.status, onClose, providerName])

  const submit = async (value = answer) => {
    if (!login.prompt) return
    setError(undefined)
    try {
      setLogin(await api.aiLoginAnswer(login.id, login.prompt.id, value))
      setAnswer('')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const close = async () => {
    if (login.status === 'running') await api.aiLoginCancel(login.id).catch(() => {})
    onClose(login.status === 'done')
  }

  const prompt = login.prompt
  return (
    <Dialog open onOpenChange={open => !open && void close()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-cols-1 overflow-y-auto wrap-anywhere sm:max-w-lg">
        <DialogHeader className="pr-7">
          <DialogTitle className="flex items-center gap-2">
            <ProviderIcon provider={login.providerId} className="size-5" />
            {login.type === 'oauth' ? t('Sign in to {name}', { name: providerName }) : t('{name} API key', { name: providerName })}
          </DialogTitle>
        </DialogHeader>

        <div className="grid gap-3 text-sm">
          {login.events.map((e, i) => {
            if (e.type === 'auth_url') {
              return (
                <div key={i} className="grid gap-2 rounded-xl border bg-muted/40 p-3">
                  <Button asChild className="justify-self-start">
                    <a href={e.url} target="_blank" rel="noreferrer">
                      {t('Open the sign-in page')} <ExternalLink />
                    </a>
                  </Button>
                  {e.instructions && <p className="text-muted-foreground">{translateServerMessage(e.instructions)}</p>}
                  {/redirect_uri=https?%3A%2F%2F(localhost|127\.0\.0\.1)/i.test(e.url) && (
                    <p className="text-xs text-muted-foreground">
                      {t('If the page then redirects to a localhost address that doesn’t load, copy that full address from the address bar and paste it below.')}
                    </p>
                  )}
                </div>
              )
            }
            if (e.type === 'device_code') {
              return (
                <div key={i} className="rounded-xl border bg-muted/40 p-3">
                  {tr('Enter {code} at {url}', {
                    code: <span className="rounded bg-background px-2 py-0.5 font-mono text-base font-semibold">{e.userCode}</span>,
                    url: (
                      <a href={e.verificationUri} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                        {e.verificationUri}
                      </a>
                    ),
                  })}
                </div>
              )
            }
            if (e.type === 'info') {
              return (
                <p key={i} className="text-muted-foreground">
                  {translateServerMessage(e.message)}{' '}
                  {e.links?.map(l => (
                    <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                      {l.label ?? l.url}
                    </a>
                  ))}
                </p>
              )
            }
            return (
              <p key={i} className="text-muted-foreground">
                {translateServerMessage(e.message)}
              </p>
            )
          })}

          {prompt && login.status === 'running' && (
            <div className="grid gap-2">
              <Label>{translateServerMessage(prompt.message)}</Label>
              {prompt.type === 'select' ? (
                <div className="grid gap-2">
                  {prompt.options?.map(o => (
                    <button
                      key={o.id}
                      onClick={() => void submit(o.id)}
                      className="rounded-xl border p-3 text-left transition-all hover:border-primary hover:bg-accent/40"
                    >
                      <div className="font-medium">{translateServerMessage(o.label)}</div>
                      {o.description && <div className="text-xs text-muted-foreground">{translateServerMessage(o.description)}</div>}
                    </button>
                  ))}
                </div>
              ) : (
                <form
                  onSubmit={e => {
                    e.preventDefault()
                    void submit()
                  }}
                  className="flex gap-2"
                >
                  <Input
                    autoFocus
                    type={prompt.type === 'secret' ? 'password' : 'text'}
                    placeholder={prompt.placeholder}
                    value={answer}
                    onChange={e => setAnswer(e.target.value)}
                    autoComplete="off"
                  />
                  <Button type="submit">{t('Connect')}</Button>
                </form>
              )}
            </div>
          )}

          {login.status === 'running' && !prompt && (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Spinner /> {t('Waiting…')}
            </p>
          )}
          {login.status === 'done' && (
            <p className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <CircleCheck className="size-4" /> {t('Connected')}
            </p>
          )}
          {login.status === 'error' && login.error && <p className="text-destructive">{login.error}</p>}
          {error && <p className="text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => void close()}>
            {login.status === 'running' ? t('Cancel') : t('Close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Auto model choice: a cheap judge reads each message and sends quick
 * questions to the light model and real work to the strong one. People turn
 * it on in the editor ("Auto") when all three are set.
 */
function AutoRoutingCard({
  settings,
  models,
  providerName,
  onSave,
}: {
  settings: AiAdminState['settings']
  models: AiModelInfo[]
  providerName: (id: string) => string
  onSave: (patch: AiSettingsPatch, message?: string) => Promise<void>
}) {
  const auto = settings.auto
  const eligible = useMemo(() => models.filter(m => autoThinking('judge', m.thinkingLevels)), [models])
  const find = (ref: { provider: string; id: string } | null) => (ref ? eligible.find(m => m.provider === ref.provider && m.id === ref.id) : undefined)
  const [saving, setSaving] = useState(false)
  const set = async (key: keyof typeof auto, model: AiModelInfo | null, level?: ThinkingLevel) => {
    const choice = model && { provider: model.provider, id: model.id, thinkingLevel: level }
    setSaving(true)
    try {
      await onSave({ auto: { ...auto, [key]: choice } }, t('Auto model choice updated'))
    } finally {
      setSaving(false)
    }
  }
  const ready = !!(find(auto.judge) && find(auto.light) && find(auto.strong))
  const rows = [
    ['judge', t('Judge model')],
    ['light', t('Light model')],
    ['strong', t('Strong model')],
  ] as const
  return (
    <Card data-setting="auto">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <Wand2 className="size-4 text-muted-foreground" /> {t('Auto model choice')}
          <Badge variant="secondary" className="h-auto max-w-full rounded-lg font-normal whitespace-normal">
            {ready ? t('On') : t('Off until all three are set')}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {rows.map(([key, label]) => {
          const model = find(auto[key])
          const effort = model && autoThinking(key, model.thinkingLevels, auto[key]?.thinkingLevel)
          return (
            <div key={key} className="grid min-w-0 grid-cols-[minmax(0,1fr)_clamp(5.75rem,28%,8rem)] items-end gap-2.5">
              <div className="grid min-w-0 gap-1.5">
                <Label className="text-[13px]">{label}</Label>
                <ModelPicker label={label} openBelow={key === 'strong'} disabled={saving} models={eligible} value={model} providerName={providerName}
                  onClear={auto[key] ? () => void set(key, null) : undefined}
                  onChange={m => { if (m !== model) void set(key, m) }} />
              </div>
              <div className="grid min-w-0 gap-1.5">
                <Label htmlFor={`thinking-${key}`} className="text-[13px]">{t('Thinking')}</Label>
                {model && effort ? (
                  <Select disabled={saving || effort.levels.length < 2} value={effort.override ?? 'default'}
                    onValueChange={v => set(key, model, v === 'default' ? undefined : ThinkingLevel.parse(v))}>
                    <SelectTrigger id={`thinking-${key}`} className="h-9 w-full rounded-md px-2.5 data-[size=default]:h-9" aria-label={`${label} · ${t('Thinking')}`}>
                      <SelectValue>{thinkingLabel(effort.value, model.thinkingLevels)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent position="popper" align="end">
                      <SelectItem value="default">{t('Default')} · {thinkingLabel(effort.recommended, model.thinkingLevels)}</SelectItem>
                      {effort.levels.map(level => <SelectItem key={level} value={level}>{thinkingLabel(level, model.thinkingLevels)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                ) : (
                  <Button id={`thinking-${key}`} variant="outline" className="h-9 justify-between rounded-md px-2.5" disabled>
                    — <ChevronDown className="size-4" />
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

const SERVICE_NAMES: Record<WebSearchService, string> = { deepseek: 'DeepSeek', tavily: 'Tavily', exa: 'Exa', brave: 'Brave Search' }
const ServiceIcon = ({ service, className }: { service: WebSearchService; className?: string }) =>
  service === 'deepseek' ? <ProviderIcon provider="deepseek" className={className} /> : <ToolIcon logo={service} className={className} />

/**
 * The AI agent on the web, laid out like the providers: models with a
 * built-in search use it (each provider can be switched off, as some
 * accounts must first allow it), and a search service, optional, serves the
 * other models. Project chats offer search when a service is available.
 */
function WebSearchCard({
  deepseekRevision,
  state,
  providerName,
  onSave,
  onChanged,
}: {
  deepseekRevision: number
  state: AiAdminState
  providerName: (id: string) => string
  onSave: (patch: AiSettingsPatch, message?: string) => Promise<void>
  onChanged: () => Promise<void>
}) {
  const web = state.settings.web
  const [revision, setRevision] = useState<Partial<Record<WebSearchService, number>>>({})
  const credential = (service: WebSearchService) =>
    service === 'deepseek' && !state.web.keys.includes(service) ? `provider-${deepseekRevision}` : `stored-${revision[service] ?? 0}`
  const refresh = (service: WebSearchService) => {
    setRevision(prev => ({ ...prev, [service]: (prev[service] ?? 0) + 1 }))
  }
  const [connecting, setConnecting] = useState<{ service?: WebSearchService }>()

  const remove = async (service: WebSearchService) => {
    if (!(await confirmDialog({ title: t('Remove {name}?', { name: SERVICE_NAMES[service] }), confirmLabel: t('Remove'), destructive: true }))) return
    try {
      if (state.web.keys.includes(service)) await api.aiDeleteWebKey(service)
      const services = web.services.filter(s => s !== service)
      // Removing the service in use hands the search to the next one connected.
      await onSave({ web: { ...web, services, search: web.search === service ? (services[0] ?? null) : web.search } }, t('Removed {name}', { name: SERVICE_NAMES[service] }))
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  const use = (service: WebSearchService) => void onSave({ web: { ...web, search: service } }, t('{name} is used for search', { name: SERVICE_NAMES[service] }))

  const setNative = (provider: string, on: boolean) =>
    void onSave({ web: { ...web, nativeOff: on ? web.nativeOff.filter(p => p !== provider) : [...web.nativeOff, provider] } }, t('Web search updated'))

  const tiles = state.web.native.length + web.services.length
  return (
    <Card data-setting="web-search">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Globe className="size-4 text-muted-foreground" /> {t('Web search')}
        </CardTitle>
        <CardAction>
          <Button variant="outline" onClick={() => setConnecting({})}>
            <Plus /> {t('Connect')}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {tiles === 0 ? (
          <button
            onClick={() => setConnecting({})}
            className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:bg-accent/40"
          >
            <span className="flex -space-x-2">
              {WEB_SEARCH_SERVICES.map(s => (
                <span key={s} className="rounded-full border-2 border-card bg-card p-1.5 shadow-sm">
                  <ServiceIcon service={s} className="size-5" />
                </span>
              ))}
            </span>
            {t('Connect a search service')}
          </button>
        ) : (
          <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3">
            {state.web.native.map(id => {
              const on = !web.nativeOff.includes(id)
              return (
                <div key={id} className="flex items-center gap-3 rounded-xl border bg-card p-3 transition-shadow hover:shadow-md">
                  <span className="rounded-lg border bg-background p-2">
                    <ProviderIcon provider={id} className="size-6" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{providerName(id)}</div>
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span className={cn('size-1.5 rounded-full', on ? 'bg-emerald-500' : 'bg-muted-foreground/40')} />
                      {on ? t('Built-in search') : t('Built-in search off')}
                    </div>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={t('{name} actions', { name: providerName(id) })}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setNative(id, !on)}>
                        <Power /> {on ? t('Turn off built-in search') : t('Turn on built-in search')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )
            })}
            {web.services.map(service => {
              const stored = state.web.keys.includes(service)
              const fromProvider = service === 'deepseek' && !stored && state.web.deepseekConnected
              const ready = stored || fromProvider
              const inUse = web.search === service
              return (
                <div
                  key={service}
                  className={cn('flex items-center gap-3 rounded-xl border bg-card p-3 transition-shadow hover:shadow-md', inUse && 'border-primary ring-1 ring-primary/30')}
                >
                  <span className="rounded-lg border bg-background p-2">
                    <ServiceIcon service={service} className="size-6" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{SERVICE_NAMES[service]}</span>
                      {inUse && (
                        <Badge variant="outline" className="shrink-0 border-primary/40 text-primary">
                          {t('In use')}
                        </Badge>
                      )}
                    </div>
                    <div className={cn('flex items-center gap-1.5 text-xs', ready ? 'text-muted-foreground' : 'text-amber-700 dark:text-amber-400')}>
                      <span className="truncate">{stored ? t('API key') : fromProvider ? t('Uses the DeepSeek provider’s key') : t('No API key')}</span>
                    </div>
                    {ready && <ProviderLatency key={credential(service)} provider={service} service={service} />}
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={t('{name} actions', { name: SERVICE_NAMES[service] })}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {!inUse && (
                        <DropdownMenuItem onSelect={() => use(service)}>
                          <Check /> {t('Use for search')}
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onSelect={() => setConnecting({ service })}>
                        <KeyRound /> {stored ? t('Change API key') : t('Set API key')}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => void remove(service)}>
                        <Trash2 /> {t('Remove')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
      <SearchConnectDialog
        open={!!connecting}
        initial={connecting?.service}
        state={state}
        onOpenChange={open => !open && setConnecting(undefined)}
        onConnected={async service => {
          const name = SERVICE_NAMES[service]
          setConnecting(undefined)
          toast.success(t('Connected {name}', { name }))
          await onChanged()
          if (state.web.keys.includes(service)) refresh(service)
        }}
      />
    </Card>
  )
}

/** Connects a search service with its key, like connecting a provider; the first one connected is used. */
function SearchConnectDialog(props: {
  open: boolean
  initial?: WebSearchService
  state: AiAdminState
  onOpenChange: (open: boolean) => void
  onConnected: (service: WebSearchService) => Promise<void>
}) {
  const [picked, setPicked] = useState<WebSearchService>()
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (props.open) {
      setPicked(props.initial)
      setKey('')
    }
  }, [props.open, props.initial])
  const web = props.state.settings.web

  const connect = async (withKey: boolean) => {
    if (!picked) return
    setBusy(true)
    try {
      if (withKey) await api.aiSetWebKey(picked, key.trim())
      // Another service joins the connected ones; the one in use stays until the admin picks another.
      await api.aiUpdateSettings({ web: { ...web, services: [...new Set([...web.services, picked])], search: web.search ?? picked } })
      await props.onConnected(picked)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={open => { if (!busy) props.onOpenChange(open) }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto rounded-lg p-0 sm:max-w-[28rem]" aria-describedby={undefined}>
        <DialogHeader className="gap-3 px-5 pt-5 pr-10 pb-4">
          {picked && !props.initial && (
            <Button type="button" variant="ghost" size="sm" className="-mt-2 -ml-2 self-start text-muted-foreground"
              disabled={busy} onClick={() => { setKey(''); setPicked(undefined) }}>
              <ArrowLeft /> {t('All search services')}
            </Button>
          )}
          <DialogTitle className="flex items-center gap-2.5">
            {picked && <ServiceIcon service={picked} className="size-6" />}
            {picked ? t('Connect {name}', { name: SERVICE_NAMES[picked] }) : t('Connect a search service')}
          </DialogTitle>
        </DialogHeader>
        <div key={picked ?? 'services'} className="motion-safe:animate-in motion-safe:fade-in-0">
          {!picked ? (
            <div>
              <Command className="rounded-none border-t">
                <CommandList className="max-h-96">
                  <CommandGroup>
                    {WEB_SEARCH_SERVICES.map(s => (
                      <CommandItem key={s} value={SERVICE_NAMES[s]} onSelect={() => { setKey(''); setPicked(s) }} className="gap-3 py-2">
                        <ServiceIcon service={s} className="size-5" />
                        <span className="flex-1">{SERVICE_NAMES[s]}</span>
                        {web.services.includes(s) && (
                          <Badge variant="outline" className="gap-1">
                            <span className="size-1.5 rounded-full bg-emerald-500" /> {t('Connected')}
                          </Badge>
                        )}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </div>
          ) : (
            <div className="grid gap-4 px-5 pb-4">
              {picked === 'deepseek' && props.state.web.deepseekConnected && (
                <button
                  disabled={busy}
                  onClick={() => void connect(false)}
                  className="flex items-center gap-2 rounded-md border p-2 text-left hover:bg-accent/40"
                >
                  <span className="rounded-lg bg-primary p-2 text-primary-foreground">
                    <LogIn className="size-4" />
                  </span>
                  <span className="text-sm font-medium">{t('Use the DeepSeek provider’s key')}</span>
                </button>
              )}
              <form
                onSubmit={e => {
                  e.preventDefault()
                  if (key.trim()) void connect(true)
                }}
                className="grid gap-4"
              >
                <div className="grid gap-2">
                  <Label htmlFor="search-key">{t('{name} API key', { name: SERVICE_NAMES[picked] })}</Label>
                  <Input id="search-key" autoFocus required type="password" className="h-9 rounded-md font-mono"
                    autoComplete="off" spellCheck={false} aria-describedby="search-key-help"
                    value={key} onChange={e => setKey(e.target.value)} />
                  <p id="search-key-help" className="text-xs leading-relaxed text-muted-foreground">
                    {t('ColTex saves the key without running a search.')}
                  </p>
                </div>
                <DialogFooter className="-mx-5 flex-row justify-end rounded-b-lg bg-transparent px-5 py-3">
                  <Button type="button" variant="outline" disabled={busy} onClick={() => props.onOpenChange(false)}>{t('Cancel')}</Button>
                  <Button type="submit" disabled={busy || !key.trim()}>
                    {busy && <Spinner />} {t('Connect')}
                  </Button>
                </DialogFooter>
              </form>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
