import { createPortal } from 'react-dom'
import { COMPACT_QUERY, useMediaQuery } from '../lib/use-media-query.ts'
import { PanelHeader } from './panel-header.tsx'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEventHandler, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUp,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FolderTree,
  Globe,
  Search,
  FileDiff,
  History,
  Loader2,
  SquarePen,
  TextSelect,
  Reply,
  X,
  CircleAlert,
  Copy,
  type LucideIcon,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Undo2,
  Wand2,
} from 'lucide-react'
import { motion } from 'motion/react'
import type { AiAllowance, AiItem, AiQuote, AiPermission, AiModelInfo, AiPreference, AiSessionState, AiSkillBody, AiSkillSummary, AiStatus, SkillSource, ThinkingLevel } from '@coltex/shared'
import { aiPick, modelFilter, thinkingLabel, useAiChat, type AiSessionHandle } from '../lib/ai.ts'
import { CURRENT_PERIOD, allowanceShare, compactTokens, dollars, useAiAllowance } from '../lib/ai-limits.ts'
import { PERMISSIONS, PERMISSION_TITLE, useAiPermission } from '../lib/ai-permission.ts'
import { ApiError } from '../lib/api.ts'
import { TurnRail } from './agent-turns.tsx'
import { ChatsDialog, ContextMeter, ConversationStats, tokens } from './ai-chats.tsx'
import { confirmDialog } from './confirm.tsx'
import { intlLocale, plural, t, tk, translateServerMessage } from '../lib/i18n.ts'
import { cn } from '../lib/utils.ts'
import { AiReview, type DraftReview } from './AiReview.tsx'
import { Markdown, type InlineReference } from './Markdown.tsx'
import { aiReference } from '../lib/ai-reference.ts'
import { SkillEditor } from './skills/skill-editor.tsx'
import { ModelIcon, ProviderIcon } from './provider-icon.tsx'
import { toast } from 'sonner'
import { copyText } from '../lib/clipboard.ts'
import { Button } from './ui/button.tsx'
import { Switch } from './ui/switch.tsx'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from './ui/command.tsx'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from './ui/popover.tsx'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip.tsx'
import { useComposerDraft, useComposerHeight } from './composer-height.tsx'

type Props = {
  session: AiSessionHandle
  focus?: { project: string; back: () => void }
  webSearch: boolean
  onWebSearch: (on: boolean) => void
  inputDraft: { current: string }
  readingTurn: { current: string | undefined }
  /** The models this person may use and their current pick. */
  status: AiStatus
  onChoose: (pick: AiPreference) => void
  errors: number
  quotes: AiQuote[]
  onRemoveQuote: (index: number) => void
  onQuote: (quote: AiQuote) => void
  paths: ReadonlySet<string>
  onSend: (text: string, errors: boolean, skill?: string) => Promise<boolean>
  onApplied: (result: Awaited<ReturnType<AiSessionHandle['apply']>>) => void
  onUndone: (result: Awaited<ReturnType<AiSessionHandle['undo']>>) => void
  onOpenFile: (path: string, line?: number) => void
  /** Editors can apply drafts; everyone else asks questions only. */
  canEdit: boolean
  draft: DraftReview
  reviewing: boolean
  setReviewing: (v: boolean) => void
}

export function AiPanel(props: Props) {
  const { session, status, errors, quotes, onSend, reviewing, setReviewing } = props
  const openFile = useRef(props.onOpenFile)
  openFile.current = props.onOpenFile
  const reference = useCallback<InlineReference>(code => {
    const target = aiReference(code, props.paths)
    if (!target) return null
    return <button className="text-left text-primary hover:underline" onClick={() => openFile.current(target.path, target.line)}>{code}</button>
  }, [props.paths])
  const review = () => {
    props.draft.setScope('all')
    setReviewing(true)
  }
  const { state, error, busy } = useAiChat(session)
  const [text, setText] = useComposerDraft(props.inputDraft)
  const box = useComposerHeight('ai', text)
  const [withErrors, setWithErrors] = useState(true)
  const previousQuotes = useRef<AiQuote[]>([])
  useLayoutEffect(() => {
    const added = quotes.length > previousQuotes.current.length
    previousQuotes.current = quotes
    if (!added) return
    setWithErrors(false)
    box.ref.current?.focus()
  }, [quotes, box.ref])
  const scroller = useRef<HTMLDivElement>(null)
  const running = state?.running ?? false
  // Asked again after each answer, so the meter follows.
  const allowance = useAiAllowance(running)
  const [permission, setPermission] = useAiPermission()
  // During a turn the server owns the policy, including turns sent in another tab.
  const locked = !!state?.webUsed || (state?.reviewingWeb ?? props.webSearch)
  const effective = state?.activePermission ?? (locked ? 'manual' : permission)
  const permissionChoice: PermissionChoice | undefined =
    props.canEdit && permission ? { value: permission, locked, webUsed: state?.webUsed && !props.webSearch, onChoose: p => void setPermission(p) } : undefined
  const limited = !!allowance?.exceeded
  const changes = state?.changes
  const changed = changes?.files.length ?? 0
  const { focus } = props
  const [chatsOpen, setChatsOpen] = useState(false)
  /** The highlighted entry of the "/" menu. */
  const [command, setCommand] = useState(0)

  /** Leaving this chat drops its draft (drafts aren't saved with the conversation): ask first. */
  const leave = async (): Promise<boolean> =>
    !changed ||
    confirmDialog({
      title: t('Leave this chat?'),
      description: plural(changed, 'Its draft changes ({n} file) are not kept.', 'Its draft changes ({n} files) are not kept.'),
      confirmLabel: t('Discard draft'),
      destructive: true,
    })
  const newChat = async () => {
    if (await leave()) await session.reset()
  }
  const commands: SlashEntry[] = SLASH_COMMANDS.filter(c => !running || c.whileRunning).map(c => ({
    name: c.name,
    label: t(c.label),
    run: () => {
      setText('')
      if (c.name === 'compact') void session.compact(aiPick(status))
      else if (c.name === 'new') void newChat()
      else setChatsOpen(true)
    },
  }))
  // The "/" menu: while the message is a single word starting with "/".
  const slash = /^\/(\S*)$/.exec(text)
  // Skills join the menu; fetched at first and each time it opens, so new ones show without a reload.
  const [skills, setSkills] = useState<AiSkillSummary[]>([])
  const menuOpen = !!slash
  useEffect(() => {
    session.skillMenu().then(setSkills, () => setSkills([]))
  }, [menuOpen, session.skillMenu])
  const skillEntries: SlashEntry[] = running
    ? []
    : skills.map(s => ({ name: s.name, label: s.description, source: s.scope, run: () => setText(`/${s.name} `) }))
  const matches = slash ? [...commands, ...skillEntries].filter(c => c.name.startsWith(slash[1]!.toLowerCase())) : []
  useEffect(() => setCommand(0), [slash?.[1]])

  // Follow new output only while reading the tail. A jump or a scroll up
  // must survive streamed deltas, including the final snapshot.
  const following = useRef(true)
  const turns = useMemo(() => state?.items.filter(i => i.kind === 'user') ?? [], [state?.items])
  const latest = turns.at(-1)?.id
  const editing = running && props.canEdit && (changed > 0 || state?.phase === 'applying' ||
    state?.items.slice(state.items.findLastIndex(i => i.kind === 'user') + 1)
      .some(i => i.kind === 'tool' && EDIT_TOOLS.has(i.name)))
  useLayoutEffect(() => { following.current = true }, [state?.id, latest])
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && following.current) el.scrollTop = el.scrollHeight
  }, [state?.items, state?.running, reviewing])

  // The sidebar remounts when switching to Agent only. Reflow changes
  // pixel offsets, so resume at the same question unless following the tail.
  const { readingTurn } = props
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || reviewing) return
    const nodes = () => Array.from(el.querySelectorAll<HTMLElement>('[data-agent-turn]'))
    const saved = readingTurn.current
    readingTurn.current = undefined
    const target = saved && nodes().find(n => n.dataset.agentTurn === saved)
    if (target) {
      el.scrollTop += target.getBoundingClientRect().top - el.getBoundingClientRect().top - 12
      following.current = false
    }
    return () => {
      if (following.current) return
      const top = el.getBoundingClientRect().top + 64
      readingTurn.current = nodes().findLast(n => n.getBoundingClientRect().top <= top)?.dataset.agentTurn
    }
  }, [readingTurn, reviewing, state?.id])

  // Leave the review once the draft is gone (applied, discarded or reset).
  useEffect(() => {
    if (reviewing && !changed) setReviewing(false)
  }, [changed, reviewing, setReviewing])

  const submit = (message = text) => {
    const trimmed = message.trim()
    if (!trimmed || busy || running || limited) return
    const typed = commands.find(c => `/${c.name}` === trimmed.toLowerCase())
    if (typed) return typed.run()
    // `/skill the rest`: the skill's instructions go with the rest of the message.
    const invoked = /^\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/.exec(trimmed)
    const skill = invoked && skills.some(s => s.name === invoked[1]) ? invoked[1] : undefined
    void onSend(skill ? (invoked![2] ?? '').trim() : trimmed, withErrors && errors > 0, skill).then(sent => {
      if (sent && props.inputDraft.current === message) setText('')
    })
  }

  const actions = (
    <>
      <Button variant="ghost" size="sm" className={cn('px-2', state?.title ? 'shrink-0' : 'min-w-0 shrink')} title={t('New chat')} aria-label={t('New chat')} onClick={() => void newChat()} disabled={busy || !state?.items.length}>
        <SquarePen />{(focus || !state?.title) && <span className={focus ? 'hidden md:inline' : 'truncate'}>{t('New chat')}</span>}
      </Button>
      <Button variant="ghost" size="sm" className={cn('px-2', state?.title ? 'shrink-0' : 'min-w-0 shrink')} title={t('Agent chats')} aria-label={t('Chats')} onClick={() => setChatsOpen(true)} disabled={busy}>
        <History />{(focus || !state?.title) && <span className={focus ? 'hidden md:inline' : 'truncate'}>{t('Chats')}</span>}
      </Button>
    </>
  )
  const header = (
    <>
      {focus ? (
        <header className="grid h-14 shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-border/65 px-2 sm:grid-cols-[1fr_minmax(0,2fr)_1fr] sm:px-5">
          <Button variant="ghost" size="sm" className="justify-self-start" onClick={focus.back}
            aria-label={t('Back to editor')} title={t('Back to editor')}>
            <ArrowLeft /><span className="hidden sm:inline">{t('Back to editor')}</span>
          </Button>
          <h2 className="min-w-0 truncate text-center text-sm font-semibold" title={state?.title || focus.project}>
            {state?.title || focus.project}
          </h2>
          <div className="flex items-center justify-self-end gap-1">{actions}</div>
        </header>
      ) : <PanelHeader title={state?.title}>{actions}</PanelHeader>}
      <ChatsDialog
        open={chatsOpen}
        onOpenChange={setChatsOpen}
        list={session.conversations}
        onPick={async id => {
          if (await leave()) await session.open(id)
        }}
        onRename={async (id, title) => void (await session.rename(id, title))}
        onDelete={async id => {
          // Deleting the open chat drops its draft too.
          if (id === state?.id && !(await leave())) return
          await session.remove(id)
        }}
      />
    </>
  )

  const entries = useMemo(() => groupItems(state?.items ?? [], running && !state?.pendingPrompt), [state?.items, running, state?.pendingPrompt])

  if (reviewing && state && changed) {
    const reviewPane = (
      <AiReview
        changes={state.changes}
        draft={props.draft}
        onOpenFile={props.onOpenFile}
        busy={busy}
        error={error}
        onBack={() => setReviewing(false)}
        onDiscard={() => void session.discard()}
        onApply={async files => {
          const result = await session.apply({ files })
          if (result) props.onApplied(result)
        }}
      />
    )
    return focus ? (
      <div className="flex h-full flex-col bg-card">
        {header}
        <div className="mx-auto min-h-0 w-full max-w-4xl flex-1 px-2 sm:px-6">{reviewPane}</div>
      </div>
    ) : reviewPane
  }

  const applied = state?.lastApplied
  const undo = applied && !changed && (
    <Button variant="ghost" size="xs" disabled={busy || running} onClick={async () => props.onUndone(await session.undo())}>
      <Undo2 /> {t('Undo')}
    </Button>
  )
  const last = entries.at(-1)
  const inlineUndo = applied?.noticeId && last?.kind === 'item' && last.result?.id === applied.noticeId
  const starting = state?.items.length === 0 && !running && !changed && !error
  return (
    <div className="flex h-full min-h-0 flex-col bg-card">
      {header}
      <div className={cn('flex min-h-0 flex-1 flex-col', focus && starting && 'agent-focus-scroll justify-center overflow-y-auto pb-[6dvh]')}>
        {starting && (
          <div className={focus ? 'agent-focus-scroll flex min-h-0 flex-col overflow-y-auto' : 'quiet-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto'}>
            <div className={cn('mx-auto my-auto w-full px-4 py-5', !focus && 'max-w-md')}>
              <h2 className="mb-3 text-center text-lg font-semibold tracking-tight text-balance">
                {t('What are we working on?')}
              </h2>
              <Suggestions wide={!!focus} onPick={prompt => {
                setText(prompt)
                box.ref.current?.focus()
              }} />
            </div>
          </div>
        )}
        <div hidden={starting} className="relative min-h-0 flex-1">
          {turns.length > 1 && (
            <div className={focus ? 'pointer-events-none absolute inset-0 mx-auto max-w-[54rem]' : 'contents'}>
              <TurnRail key={state?.id} turns={turns} scroller={scroller} />
            </div>
          )}
          <div ref={scroller} tabIndex={0} onScroll={e => {
            const el = e.currentTarget
            following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 12
          }} className={cn('h-full min-w-0 space-y-4 overflow-y-auto p-4 text-[15px] leading-relaxed [overflow-wrap:anywhere]',
            turns.length > 1 && 'pl-9', focus ? 'agent-focus-scroll space-y-5 pt-6 pb-8 sm:px-[max(2.5rem,calc((100%-48rem)/2))]' : 'quiet-scrollbar')}>
            {state &&
              entries.map(entry =>
                entry.kind === 'tools' ? (
                  <ToolGroup key={entry.id} items={entry.items} onOpenFile={props.onOpenFile} />
                ) : (
                  <Item
                    key={entry.item.id}
                    item={entry.item}
                    footer={entry.footer}
                    muted={entry.result?.outcome === 'undone' || entry.result?.outcome === 'restored'}
                    result={entry.result && (
                      <div data-outcome={entry.result.outcome} className={cn('flex items-center gap-2 border-t px-3 py-2 text-[13px]',
                        entry.result.level === 'success' ? 'bg-accent/60 text-emerald-800 dark:text-emerald-300'
                          : entry.result.level === 'error' ? 'text-destructive' : 'bg-muted text-muted-foreground')}>
                        {entry.result.level === 'success' ? <Check className="size-4 shrink-0" />
                          : entry.result.level === 'error' ? <AlertTriangle className="size-4 shrink-0" /> : <Undo2 className="size-4 shrink-0" />}
                        <span className="min-w-0 flex-1 wrap-anywhere">{resultText(entry.result)}</span>
                        {inlineUndo && entry.result.id === applied?.noticeId && undo}
                      </div>
                    )}
                    onSaveSkill={(body, replace) => session.saveSkill(entry.item.id, { ...body, replace }).then(() => undefined)}
                    onOpenFile={props.onOpenFile}
                    reference={reference}
                  />
                ),
              )}
            <FollowUp scroller={scroller} onQuote={props.onQuote} />
            {state?.running && <AgentActivity state={state} />}
          </div>
        </div>

        {error && <div className="border-t border-destructive/20 bg-destructive/10 px-3 py-1.5 text-sm break-words text-destructive">{error}</div>}

        {state?.lastApplied && !changed && !inlineUndo && (
          <div className="flex items-center gap-2 border-t border-border bg-accent px-3 py-1.5 text-sm text-emerald-800 dark:text-emerald-300">
            <Check className="size-3.5" />
            <span className="flex-1 wrap-anywhere">{t('Applied to {files}', { files: state.lastApplied.files.join(', ') })}</span>
            {undo}
          </div>
        )}

        {changes && changed > 0 && (
          <div className={focus ? 'mx-auto w-[calc(100%-1.5rem)] max-w-3xl shrink-0 overflow-hidden rounded-lg' : 'contents'}>
            <DraftCard state={state!} running={running} busy={busy} onReview={review} onDiscard={() => void session.discard()} />
          </div>
        )}

        <div className={cn('mx-auto w-full shrink-0 p-3', focus ? 'max-w-[49.5rem] sm:pb-4' : 'max-w-2xl')}>
          <AllowanceWarning allowance={allowance} />
          {errors > 0 && (
            <div className="mb-1.5">
              <Chip active={withErrors} icon={CircleAlert} onClick={() => setWithErrors(v => !v)}>
                {plural(errors, '{n} compile error', '{n} compile errors')}
              </Chip>
            </div>
          )}
          {quotes.length > 0 && <QuoteTray quotes={quotes} remove={props.onRemoveQuote} />}
          <AgentComposer box={box} text={text} onChange={setText} focus={!!focus}
            running={running} disabled={busy || limited} onSend={() => submit()} onStop={() => void session.abort()}
            placeholder={editing ? t('Try to avoid editing the same text while the Agent works.') : t('Describe a task, debug an error or ask a question…')}
            model={(
              <ModelPicker sidebar={!focus} allowance={allowance} status={status} onChoose={props.onChoose} permission={permissionChoice}
                web={{ on: props.webSearch, disabled: !state || running || busy, onChange: props.onWebSearch }} />
            )}
            onKeyDown={e => {
              if (matches.length > 0 && !e.nativeEvent.isComposing) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  setCommand(i => (i + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length)
                  return
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault()
                  matches[command]?.run()
                  return
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  setText('')
                  return
                }
              }
            }}>
            {matches.length > 0 && (
              <div role="listbox" aria-label={t('Commands')} className="absolute inset-x-0 bottom-full z-10 mb-1.5 max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
                {matches.map((c, i) => (
                  <button
                    key={c.name}
                    type="button"
                    role="option"
                    aria-selected={i === command}
                    onMouseDown={e => e.preventDefault()}
                    onMouseEnter={() => setCommand(i)}
                    onClick={c.run}
                    className={cn('flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-sm', i === command && 'bg-accent text-accent-foreground')}
                  >
                    <span className="shrink-0 font-mono">/{c.name}</span>
                    <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{c.label}</span>
                    {c.source === 'builtin' && <span className="shrink-0 text-xs text-muted-foreground">{t('Built-in')}</span>}
                  </button>
                ))}
              </div>
            )}
          </AgentComposer>
          <SessionStatus focus={!!focus} className="pt-2" status={status} state={state} permission={permissionChoice && effective} />
        </div>
      </div>
    </div>
  )
}

/** Common composer for project and personal Skill conversations. */
export function AgentComposer({ box, text, onChange, focus, running, disabled, onSend, onStop, placeholder, model, onKeyDown, children }: {
  box: ReturnType<typeof useComposerHeight>
  text: string
  onChange: (text: string) => void
  focus: boolean
  running: boolean
  disabled: boolean
  onSend: () => void
  onStop: () => void
  placeholder: string
  model: ReactNode
  onKeyDown?: KeyboardEventHandler<HTMLTextAreaElement>
  children?: ReactNode
}) {
  return (
    <div className={cn('relative rounded-2xl border border-foreground/20 bg-card shadow-sm transition-shadow focus-within:border-primary/70 focus-within:ring-3 focus-within:ring-primary/10', focus && 'rounded-xl bg-background')}>
      {box.handle}
      {children}
      <textarea
        value={text}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => {
          onKeyDown?.(e)
          if (!e.defaultPrevented && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            if (!running && !disabled && text.trim()) onSend()
          }
        }}
        rows={2}
        ref={box.ref}
        style={box.style}
        aria-label={t('Agent')}
        placeholder={placeholder}
        className={cn('block min-h-16 w-full bg-transparent p-3 text-sm leading-relaxed outline-none placeholder:text-muted-foreground/85', focus && 'sm:min-h-20')}
      />
      <div className="flex items-center gap-2 px-2 pb-2">
        {model}
        <span className="flex-1" />
        {running ? (
          <Button variant="secondary" size="icon-sm" onClick={onStop} aria-label={t('Stop')}>
            <Square className="fill-current" />
          </Button>
        ) : (
          <Button size="icon" className={focus ? undefined : 'rounded-full'} onClick={onSend} disabled={!text.trim() || disabled} aria-label={t('Send')}>
            <ArrowUp />
          </Button>
        )}
      </div>
    </div>
  )
}

type SlashEntry = { name: string; label: string; source?: SkillSource; run: () => void }

/** The "/" commands built in; the person's and the project's skills follow them in the menu. */
const SLASH_COMMANDS: { name: 'compact' | 'new' | 'chats'; label: string; whileRunning: boolean }[] = [
  { name: 'compact', label: tk('Summarise the chat to free its context'), whileRunning: false },
  { name: 'new', label: tk('Start a new chat'), whileRunning: false },
  { name: 'chats', label: tk('Previous chats'), whileRunning: true },
]

/** Keep the permission and context visible together, even for reasoning models. */
export function SessionStatus({
  status,
  state,
  permission,
  focus,
  narrow,
  className,
}: {
  status: AiStatus
  state: AiSessionState | undefined
  permission?: AiPermission
  focus?: boolean
  narrow?: boolean
  className?: string
}) {
  const compact = useMediaQuery(COMPACT_QUERY)
  const showStats = focus && !compact && !narrow
  // Use the last model's context window, or the next model's before the first reply.
  const next = status.auto.on ? status.auto.strong : status.model
  const window = (state?.model?.contextWindow ?? next?.contextWindow) || null
  const used = state?.contextTokens ?? (state && state.items.length === 0 ? 0 : null)
  if (!focus && !window && !used && !permission && !state?.lastRequestCache && !state?.lastRequestOutputRate) return null
  const PermissionIcon = permission && PERMISSION_ICON[permission]
  const meter = <ContextMeter mode={showStats ? 'inline' : focus ? 'compact' : 'sidebar'} used={used} window={window}
    cache={state?.lastRequestCache} outputRate={state?.lastRequestOutputRate} total={state?.conversationTokens ?? (state?.items.length === 0 ? 0 : null)} />
  return (
    <div data-conversation-stats={focus || undefined}
      className={cn('flex min-w-0 items-center gap-3 px-1 pt-1.5 text-xs whitespace-nowrap text-muted-foreground',
        showStats ? 'justify-center gap-x-5' : permission ? 'justify-between' : 'justify-end', className)}>
      {permission && PermissionIcon && (
        <span className={cn('inline-flex items-center gap-1 font-medium', {
          manual: 'text-blue-700 dark:text-blue-300',
          auto: 'text-emerald-700 dark:text-emerald-400',
          full: 'text-amber-700 dark:text-amber-400',
        }[permission])}>
          <PermissionIcon className="size-3.5 shrink-0" aria-hidden />{t(PERMISSION_TITLE[permission])}
        </span>
      )}
      {showStats ? (
        <div className="flex min-w-0 flex-wrap items-center justify-center gap-x-5 gap-y-1.5 tabular-nums">
          <ConversationStats state={state} />
          {meter}
        </div>
      ) : meter}
    </div>
  )
}

export function AllowanceWarning({ allowance }: { allowance?: AiAllowance | null }) {
  if (!allowance?.exceeded) return null
  return (
    <p className="mb-2 text-xs text-destructive" role="status">
      {t('You have reached your AI usage limit. It resets on {date}.', {
        date: new Date(allowance.resetsAt).toLocaleDateString(intlLocale(), { month: 'short', day: 'numeric' }),
      })}
    </p>
  )
}

/** What the person has used of their AI group's limit this period: a small bar and the tighter of the two. */
function AllowanceMeter({ allowance: a }: { allowance: AiAllowance }) {
  const share = allowanceShare(a)
  const tone = a.exceeded || share >= 0.9 ? 'bg-destructive' : share >= 0.7 ? 'bg-amber-500' : 'bg-primary'
  const byCost = a.cost !== null && (a.tokens === null || a.usedCost / a.cost >= a.usedTokens / a.tokens)
  const resets = new Date(a.resetsAt).toLocaleDateString(intlLocale(), { month: 'short', day: 'numeric' })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="flex items-center gap-1.5 tabular-nums" aria-label={t('AI usage')}>
          {t(CURRENT_PERIOD[a.period])}
          <span className="h-1.5 w-8 overflow-hidden rounded-full bg-muted">
            <span className={cn('block h-full rounded-full', tone)} style={{ width: `${Math.max(4, share * 100)}%` }} />
          </span>
          {byCost ? `${dollars(a.usedCost)} / ${dollars(a.cost!)}` : `${compactTokens(a.usedTokens)} / ${compactTokens(a.tokens!)}`}
        </span>
      </TooltipTrigger>
      <TooltipContent className="grid gap-0.5">
        <span>{t('AI usage')}</span>
        {a.tokens !== null && <span>{t('{used} of {limit} tokens', { used: a.usedTokens.toLocaleString(intlLocale()), limit: a.tokens.toLocaleString(intlLocale()) })}</span>}
        {a.cost !== null && <span>{t('{used} of {limit}', { used: dollars(a.usedCost), limit: dollars(a.cost) })}</span>}
        <span>{t('Resets on {date}', { date: resets })}</span>
      </TooltipContent>
    </Tooltip>
  )
}

/** Suggestions populate the composer for editing before sending. */
export function Suggestions({ onPick, wide, actions }: {
  wide?: boolean
  onPick: (prompt: string) => void
  actions?: { title: string; prompt?: string; icon: LucideIcon }[]
}) {
  const suggestions = actions ?? [
    { title: t('Explore this project'), prompt: t('Give me an overview of this project: files, packages and structure.'), icon: FolderTree },
    { title: t('Check cross-references'), prompt: t('Are there labels that are never referenced, or references to missing labels?'), icon: Search },
  ]
  return (
    <div className={cn('mx-auto grid w-fit max-w-full gap-1', wide && 'sm:flex sm:gap-3')}>
      {suggestions.map(action => (
        <button key={action.title} type="button" onClick={() => onPick(action.prompt ?? action.title)}
          className={cn('flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground', wide && 'rounded-md')}>
          <action.icon className="size-4 shrink-0" />
          {action.title}
        </button>
      ))}
    </div>
  )
}

/** Keep native Markdown selection intact until the author chooses to quote it. */
export function FollowUp({ scroller, onQuote }: { scroller: React.RefObject<HTMLDivElement | null>; onQuote: (quote: AiQuote) => void }) {
  const [target, setTarget] = useState<{ quote: AiQuote; x: number; y: number; above: boolean }>()
  useEffect(() => {
    const read = () => {
      const selection = window.getSelection()
      if (!selection?.rangeCount || selection.isCollapsed) return setTarget(undefined)
      const range = selection.getRangeAt(0)
      const node = range.commonAncestorContainer
      const reply = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-agent-reply]')
      if (!reply?.dataset.agentReply || !scroller.current?.contains(reply)) return setTarget(undefined)
      const text = selection.toString()
      const rect = range.getBoundingClientRect()
      const bounds = scroller.current.getBoundingClientRect()
      if (!text.trim() || rect.bottom <= bounds.top || rect.top >= bounds.bottom) return setTarget(undefined)
      const above = rect.top >= 52
      setTarget({
        quote: { replyId: reply.dataset.agentReply, text },
        x: Math.max(84, Math.min(window.innerWidth - 84, rect.left + rect.width / 2)),
        y: above ? rect.top - 8 : rect.bottom + 8, above,
      })
    }
    document.addEventListener('selectionchange', read)
    window.addEventListener('resize', read)
    window.addEventListener('scroll', read, true)
    return () => {
      document.removeEventListener('selectionchange', read)
      window.removeEventListener('resize', read)
      window.removeEventListener('scroll', read, true)
    }
  }, [scroller])
  if (!target) return null
  return createPortal(
    <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => {
      onQuote(target.quote)
      window.getSelection()?.removeAllRanges()
      setTarget(undefined)
    }} style={{ left: target.x, top: target.y }}
      className={cn('fixed z-50 flex -translate-x-1/2 items-center gap-1.5 rounded-lg border bg-popover px-3 py-2 text-sm font-medium text-popover-foreground shadow-md hover:bg-accent', target.above && '-translate-y-full')}>
      <Reply className="size-4" /> {t('Follow up')}
    </button>, document.body,
  )
}

function quoteLabel(quote: AiQuote) {
  if ('path' in quote) return `${quote.path} L${quote.fromLine}${quote.toLine !== quote.fromLine ? `–${quote.toLine}` : ''}`
  if ('fromPage' in quote) return `PDF · ${quote.fromPage}${quote.toPage !== quote.fromPage ? `–${quote.toPage}` : ''}`
  return t('Agent reply')
}

/** Collapse all excerpts to a single line. Only the summary is shortened. */
export function QuoteTray({ quotes, remove }: { quotes: AiQuote[]; remove: (index: number) => void }) {
  const [expanded, setExpanded] = useState(false)
  const latest = quotes.at(-1)!
  const single = quotes.length === 1
  const Icon = single && 'replyId' in latest ? Reply : TextSelect
  const count = plural(quotes.length, '{n} quote', '{n} quotes')
  const dismiss = (i: number) => (
    <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Remove quote')} title={t('Remove quote')} onClick={() => remove(i)}>
      <X />
    </Button>
  )
  return (
    <div className="mb-2 overflow-hidden rounded-lg border bg-muted/40 text-xs">
      <div className="flex items-center pr-0.5">
        <button
          type="button" aria-expanded={expanded} aria-label={count}
          className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 text-left hover:bg-accent"
          onClick={() => setExpanded(v => !v)}
        >
          <Icon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="max-w-[55%] truncate font-medium">{single && !expanded ? quoteLabel(latest) : count}</span>
          {!expanded && <span className="min-w-0 truncate text-muted-foreground">{latest.text}</span>}
          <ChevronDown className={cn('ml-auto size-3.5 shrink-0 text-muted-foreground', expanded && 'rotate-180')} />
        </button>
        {single && !expanded && dismiss(0)}
      </div>
      {expanded && (
        <ol aria-label={count} className="max-h-[min(16rem,28vh)] divide-y overflow-y-auto overscroll-contain border-t bg-card">
          {quotes.map((quote, i) => (
            <li key={i} className="flex items-start gap-1 py-1 pr-0.5 pl-2.5">
              <div className="min-w-0 flex-1 py-1.5 wrap-anywhere">
                <div className="font-medium">{quoteLabel(quote)}</div>
                <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{quote.text}</p>
              </div>
              {dismiss(i)}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

/** Context sent with the message; click to leave it out or put it back. */
function Chip({ active, icon: Icon, onClick, children }: { active: boolean; icon: LucideIcon; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors',
        active ? 'border-primary/30 bg-accent text-accent-foreground' : 'border-border text-muted-foreground line-through hover:text-foreground',
      )}
    >
      <Icon className="size-3 shrink-0" />
      <span className="truncate">{children}</span>
    </button>
  )
}

function DraftCard(props: { state: AiSessionState; running: boolean; busy: boolean; onReview: () => void; onDiscard: () => void }) {
  const { files } = props.state.changes
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-primary/30 bg-accent px-3 py-2 text-sm">
      <FileDiff className="size-4 shrink-0 text-primary" />
      <span className="min-w-0 flex-1 truncate font-medium text-accent-foreground tabular-nums" title={files.map(f => f.path).join(', ')}>
        {plural(files.length, '{n} file changed', '{n} files changed')}
      </span>
      <div className="flex shrink-0 gap-1.5">
        <Button variant="ghost" size="sm" onClick={props.onDiscard} disabled={props.running || props.busy}>
          {t('Discard')}
        </Button>
        <Button size="sm" onClick={props.onReview} disabled={props.running}>
          {t('Review')}
        </Button>
      </div>
    </div>
  )
}

/**
 * What one turn changed: files in the draft with lines added and removed,
 * and files deleted or moved in the project (full access).
 */
function TurnCard({ item, onOpenFile, result, muted }: { muted?: boolean; result?: ReactNode; item: Extract<AiItem, { kind: 'changes' }>; onOpenFile: (path: string) => void }) {
  const label = { modified: '', created: t('new file'), reverted: t('undone'), deleted: t('deleted'), moved: t('moved') }
  const inDraft = item.files.every(f => f.kind !== 'deleted' && f.kind !== 'moved')
  const summary = inDraft && !result
    ? plural(item.files.length, 'Changed {n} file in the draft', 'Changed {n} files in the draft')
    : plural(item.files.length, 'Changed {n} file', 'Changed {n} files')
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={cn('overflow-hidden rounded-md border text-sm',
      muted ? 'bg-muted/50 text-muted-foreground grayscale' : 'bg-card')}>
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <FileDiff className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate font-medium" title={summary}>{summary}</span>
      </div>
      <ul className="divide-y">
        {item.files.map(f => (
          <li key={`${f.kind}:${f.path}`} className="flex items-center gap-2 px-3 py-1.5">
            {f.kind === 'deleted' ? (
              <span className="min-w-0 flex-1 wrap-anywhere font-mono text-[13px] text-muted-foreground line-through">{f.path}</span>
            ) : (
              <button type="button" className="min-w-0 flex-1 wrap-anywhere text-left font-mono text-[13px] hover:underline" onClick={() => onOpenFile(f.to ?? f.path)}>
                {f.kind === 'moved' ? `${f.path} → ${f.to}` : f.path}
              </button>
            )}
            {label[f.kind] && <span className="text-[13px] text-muted-foreground">{label[f.kind]}</span>}
            {f.kind !== 'deleted' && f.kind !== 'moved' && (
              <>
                <span className="font-mono text-[13px] tabular-nums text-emerald-600 dark:text-emerald-400">+{f.added}</span>
                <span className="font-mono text-[13px] tabular-nums text-red-600 dark:text-red-400">−{f.removed}</span>
              </>
            )}
          </li>
        ))}
      </ul>
      {result}
    </motion.div>
  )
}

export type SaveDraftedSkill = (body: AiSkillBody, replace: boolean) => Promise<void>

/** A skill the agent drafted: saved to the person's skills only when they save it (as it is, or edited). */
function SkillCard({ item, onSave }: { item: Extract<AiItem, { kind: 'skill' }>; onSave: SaveDraftedSkill }) {
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const files = Object.keys(item.files ?? {})
  /** Saving under a name already taken replaces that skill, once the person agrees. False: they didn't. */
  const saveAs = async (body: AiSkillBody): Promise<void | false> => {
    try {
      await onSave(body, false)
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409) throw e
      const ok = await confirmDialog({ title: t('Replace your skill “{name}”?', { name: body.name }), confirmLabel: t('Replace') })
      if (!ok) return false
      await onSave(body, true)
    }
    toast.success(t('Saved to your skills'))
  }
  const save = async () => {
    setSaving(true)
    try {
      await saveAs({ name: item.name, description: item.description, body: item.body })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="overflow-hidden rounded-md border bg-card text-sm">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Sparkles className="size-4 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono font-medium">{item.name}</span>
        {item.saved ? (
          <span className="flex items-center gap-1 text-[13px] text-emerald-700 dark:text-emerald-400">
            <Check className="size-3.5" />
            {t('In your skills')}
          </span>
        ) : (
          <Button variant="ghost" size="xs" className="text-primary" onClick={() => setEditing(true)}>
            {t('Edit')}
          </Button>
        )}
      </div>
      <div className="grid gap-1 px-3 py-2">
        <p className="text-muted-foreground">{item.description}</p>
        <pre className="max-h-40 overflow-y-auto rounded-md bg-muted/50 px-2 py-1.5 font-mono text-[13px] whitespace-pre-wrap">{item.body}</pre>
        {files.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {files.map(f => (
              <span key={f} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[13px] text-muted-foreground">
                {f}
              </span>
            ))}
          </div>
        )}
      </div>
      {!item.saved && (
        <div className="flex flex-wrap justify-end gap-1.5 border-t px-3 py-2">
          <Button size="xs" disabled={saving} onClick={() => void save()}>
            {saving && <Loader2 className="animate-spin" />}
            {t('Save to my skills')}
          </Button>
        </div>
      )}
      <SkillEditor
        open={editing}
        onOpenChange={setEditing}
        title={t('Save skill')}
        initial={item}
        files={Object.entries(item.files ?? {}).map(([path, text]) => ({ path, size: new Blob([text]).size }))}
        saveLabel={t('Save to my skills')}
        onSave={saveAs}
      />
    </motion.div>
  )
}

type ItemProps = {
  muted?: boolean
  result?: ReactNode
  item: AiItem
  footer?: ReplyFooter
  onSaveSkill: SaveDraftedSkill
  onOpenFile?: (path: string) => void
  reference?: InlineReference
}

function ItemImpl({
  item,
  footer,
  onSaveSkill,
  onOpenFile,
  reference,
  result,
  muted,
}: ItemProps) {
  switch (item.kind) {
    case 'skill':
      return <SkillCard item={item} onSave={onSaveSkill} />
    case 'compacted':
      return (
        <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
          <span className="h-px flex-1 bg-border" />
          {t('Context compacted')}
          {item.before !== null && item.after !== null && ` · ${tokens(item.before)} → ${tokens(item.after)}`}
          <span className="h-px flex-1 bg-border" />
        </div>
      )
    case 'changes':
      return <TurnCard item={item} onOpenFile={onOpenFile ?? (() => {})} result={result} muted={muted} />
    case 'user':
      return (
        <motion.div
          initial={{ opacity: 0, y: 6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          data-agent-turn={item.id}
          className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-primary-foreground"
        >
          {item.skill && (
            <span className="mb-0.5 inline-block rounded-full bg-white/20 px-2 py-0.5 font-mono text-[13px]">/{item.skill}</span>
          )}
          {item.text && <div className="whitespace-pre-wrap break-words">{item.text}</div>}
          {item.attachments.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {item.attachments.map((a, i) => {
                const preview = item.quotePreviews?.[i - (item.attachments.length - item.quotePreviews.length)]
                return (
                  <span key={i} className="max-w-full rounded-lg bg-white/20 px-2 py-0.5 text-[13px] text-primary-foreground">
                    {translateServerMessage(a)}
                    {preview && <span className="line-clamp-2 text-xs opacity-85" title={preview}>{preview}</span>}
                  </span>
                )
              })}
            </div>
          )}
        </motion.div>
      )
    case 'assistant':
      return <AssistantReply id={item.id} text={item.text} reference={reference} footer={footer} />
    case 'tool':
      return <ToolStep item={item} onOpenFile={onOpenFile} />
    case 'notice': {
      const style = {
        info: 'bg-muted text-foreground/80 border-border',
        success: 'bg-accent text-emerald-800 border-emerald-200 dark:text-emerald-300 dark:border-emerald-500/30',
        error: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30',
      }[item.level]
      return <div className={`rounded border px-2 py-1.5 text-sm ${style}`}>{resultText(item)}</div>
    }
  }
}

/** Footer presence and model label both decide whether reply actions render. */
function sameFooter(prev: ReplyFooter | undefined, next: ReplyFooter | undefined) {
  return (prev === undefined) === (next === undefined) && prev?.autoModel === next?.autoModel
}

/** One entry of a conversation with the agent (also used by the skills chat). */
function sameItem(prev: ItemProps, next: ItemProps) {
  return (
    prev.item === next.item &&
    sameFooter(prev.footer, next.footer) &&
    prev.reference === next.reference &&
    prev.onOpenFile === next.onOpenFile &&
    prev.muted === next.muted &&
    prev.result === next.result &&
    (prev.item.kind !== 'skill' || prev.onSaveSkill === next.onSaveSkill)
  )
}

export const Item = memo(ItemImpl, sameItem)

const EDIT_TOOLS = new Set(['edit_file', 'create_file', 'delete_file', 'move_file', 'revert_file'])

type ToolItem = Extract<AiItem, { kind: 'tool' }>

type Notice = Extract<AiItem, { kind: 'notice' }>
function resultText(item: Notice) {
  if (item.outcome === 'undone') return t('Undone')
  if (item.outcome === 'restored') return t('Reverted in History')
  if (item.outcome === 'changed') return t('Files changed in History')
  if (item.outcome === 'conflict') return translateServerMessage(item.text)
  return item.level === 'error' ? item.text : translateServerMessage(item.text)
}

type ReplyFooter = { autoModel?: string }
type Entry = { kind: 'item'; item: AiItem; footer?: ReplyFooter; result?: Notice } | { kind: 'tools'; id: string; items: ToolItem[] }

/** Group successive tools. Only the final answer in a completed turn gets copy actions and a model label.
 * Existing conversations store this as a notice just after the user message. */
export function groupItems(items: AiItem[], activeTurn: boolean): Entry[] {
  const out: Entry[] = []
  let model: string | undefined
  let reply: Extract<Entry, { kind: 'item' }> | undefined
  for (const item of items) {
    if (item.kind === 'user') {
      if (reply) reply.footer = { autoModel: model }
      model = undefined
      reply = undefined
    }
    if (item.kind === 'notice' && item.level === 'info') {
      const route = /^Auto: (.+) for (?:a quick answer|this task)$/.exec(item.text)
      if (route) {
        model = route[1]
        continue
      }
    }
    if (item.kind === 'assistant') {
      reply = { kind: 'item', item }
      out.push(reply)
      continue
    }
    // A turn may stop after a tool without ever producing a final answer.
    if (item.kind === 'tool') reply = undefined
    const last = out.at(-1)
    if (last?.kind === 'item' && last.item.kind === 'changes' && !last.result &&
        item.kind === 'notice' && (item.outcome || (item.level === 'success' && item.text.startsWith('Applied changes to ')))) {
      last.result = item
      continue
    }
    // Older transcripts stored an adjacent undo as a separate notice.
    if (last?.kind === 'item' && last.result?.level === 'success' && item.kind === 'notice' &&
        item.level === 'info' && item.text === "Undid the AI agent's changes.") {
      last.result = { ...item, outcome: 'undone' }
      continue
    }
    if (item.kind === 'tool' && last?.kind === 'tools') last.items.push(item)
    else if (item.kind === 'tool' && last?.kind === 'item' && last.item.kind === 'tool') out[out.length - 1] = { kind: 'tools', id: last.item.id, items: [last.item, item] }
    else out.push({ kind: 'item', item })
  }
  if (reply && !activeTurn) reply.footer = { autoModel: model }
  return out
}

export function AgentActivity({ state }: { state: AiSessionState }) {
  // Parallel tools may complete out of order. Ignore previous turns.
  let tool: ToolItem | undefined
  for (let i = state.items.length - 1; i >= 0; i--) {
    const item = state.items[i]!
    if (item.kind !== 'tool') break
    if (item.status === 'running') { tool = item; break }
  }
  const label = tool
    ? ['read_file', 'read_skill', 'read_log', 'read_web_page'].includes(tool.name) ? t('Reading…')
      : EDIT_TOOLS.has(tool.name) ? t('Editing…')
      : tool.name === 'compile' ? t('Compiling…')
      : ['search', 'web_search'].includes(tool.name) ? t('Searching…') : translateServerMessage(tool.label)
    : state.phase === 'thinking' ? t('Thinking')
      : state.phase === 'replying' ? t('Replying…')
      : state.phase === 'compacting' ? t('Summarising…')
      : state.phase === 'applying' ? t('Applying and compiling…') : t('Working…')
  return <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
    <Loader2 className="size-3.5 shrink-0 animate-spin" /> {label}
  </div>
}

function stepIcon(status: ToolItem['status']) {
  if (status === 'running') return <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
  if (status === 'ok') return <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
  return <AlertTriangle className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
}

/** One tool step: what the agent did (a file it read opens in the editor), and its result. */
function ToolStep({ item, onOpenFile }: { item: ToolItem; onOpenFile?: (path: string) => void }) {
  // Labels come from the server in English; the path is found there and then in the translated label.
  const label = translateServerMessage(item.label)
  const found = /^(?:Read|Edit|Create) (\S+)/.exec(item.label)?.[1]
  const path = found && onOpenFile && label.includes(found) ? found : undefined
  return (
    <div className="text-sm text-muted-foreground">
      <div className="flex items-start gap-1.5">
        {/* On the first line when a long label wraps. */}
        <span className="flex h-5 items-center">{stepIcon(item.status)}</span>
        {path ? (
          <span className="min-w-0 break-words">
            {label.slice(0, label.indexOf(path))}
            <button className="text-left font-mono break-all hover:underline" onClick={() => onOpenFile?.(path)}>
              {path}
            </button>
            {label.slice(label.indexOf(path) + path.length)}
          </span>
        ) : (
          <span className="min-w-0 break-words">{label}</span>
        )}
      </div>
      {item.result && <div className="ml-5 mt-0.5 whitespace-pre-wrap break-words text-muted-foreground">{item.name === 'edit_file' && /(?:old_text was not found in|Could not find the text to edit in)/.test(item.result)
          ? t('Could not find the text to edit.') : translateServerMessage(item.result)}</div>}
    </div>
  )
}

/**
 * Tool steps in a row, folded into one line (how many, and the latest one)
 * so a busy turn doesn't flood the conversation; opened, it lists them all.
 */
export function ToolGroup({ items, onOpenFile }: { items: ToolItem[]; onOpenFile?: (path: string) => void }) {
  const [open, setOpen] = useState(false)
  const status = items.some(i => i.status === 'running') ? 'running' : items.some(i => i.status === 'error') ? 'error' : 'ok'
  const latest = items.at(-1)!
  return (
    <div className="text-sm text-muted-foreground">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="flex w-full min-w-0 items-center gap-1.5 text-left transition-colors hover:text-foreground"
      >
        {stepIcon(status)}
        <span className="shrink-0">{plural(items.length, '{n} step', '{n} steps')}</span>
        {!open && <span className="min-w-0 truncate">· {translateServerMessage(latest.label)}</span>}
        <ChevronRight className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <div className="mt-1.5 ml-1.5 space-y-1.5 border-l pl-3">
          {items.map(i => (
            <ToolStep key={i.id} item={i} onOpenFile={onOpenFile} />
          ))}
        </div>
      )}
    </div>
  )
}

const pickerButton =
  'flex h-8 min-w-0 max-w-full items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none data-[state=open]:bg-muted'

const AssistantReply = memo(function AssistantReply({ id, text, reference, footer }: { id: string; text: string; reference?: InlineReference; footer?: ReplyFooter }) {
  return (
    <div className={footer ? 'group relative' : 'mb-3'}>
      <div data-agent-reply={id}><Markdown copyBlocks={!!footer} className="min-w-0 text-[15px] [&_pre]:whitespace-pre-wrap [&_pre]:wrap-anywhere [&_pre]:text-[13px]" text={text} reference={reference} /></div>
      {footer && (
        <div className="mt-1 flex items-center gap-1.5">
          {footer.autoModel && <span className="min-w-0 truncate text-[13px] text-muted-foreground" title={footer.autoModel}>{t('Auto')} · {footer.autoModel}</span>}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                aria-label={t('Copy')}
                onClick={async () => {
                  if (await copyText(text)) toast.success(t('Copied'))
                }}
              >
                <Copy />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('Copy')}</TooltipContent>
          </Tooltip>
        </div>
      )}
    </div>
  )
}, (a, b) => a.id === b.id && a.text === b.text && a.reference === b.reference && sameFooter(a.footer, b.footer))

/**
 * The model messages go to and how hard it thinks, in one control (one
 * button, so the composer's row fits a narrow panel): the models the admin
 * lets this person use, and the thinking levels pi-ai lists for the picked
 * one. Auto routing sets the thinking level per message.
 */
const PERMISSION_ICON: Record<AiPermission, LucideIcon> = { manual: ShieldCheck, auto: Shield, full: ShieldAlert }

/** The permission choice inside the model picker (editors only): what the agent may change. */
export type PermissionChoice = { value: AiPermission; locked?: boolean; webUsed?: boolean; onChoose: (p: AiPermission) => void }

function PermissionOptions({ permission, divided }: { permission: PermissionChoice; divided?: boolean }) {
  return (
    <div className={cn('grid shrink-0 gap-2 p-3', divided && 'border-t')}>
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Shield className="size-3.5" /> {t('Permissions')}
        {permission.locked && (
          <span className="ml-auto inline-flex items-center gap-1 text-blue-700 dark:text-blue-300">
            <ShieldCheck className="size-3.5" />{t('Manual')}
          </span>
        )}
      </span>
      {permission.locked ? (
        <span className="text-xs text-muted-foreground">
          {permission.webUsed ? t('Web content requires Manual.') : t('Web search requires Manual.')}
        </span>
      ) : (
        <div className="@container grid grid-cols-[1fr_1fr_1.4fr] gap-1" role="radiogroup" aria-label={t('Permissions')}>
          {PERMISSIONS.map(p => {
            const Icon = PERMISSION_ICON[p.value]
            return (
              <Tooltip key={p.value} disableHoverableContent>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={permission.value === p.value}
                    onClick={() => { if (permission.value !== p.value) permission.onChoose(p.value) }}
                    className={cn(
                      'flex min-h-9 items-center justify-center gap-1 rounded-md border px-1 py-1.5 text-xs font-medium wrap-anywhere transition-colors',
                      permission.value === p.value ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
                    )}
                  >
                    <Icon className="hidden size-3.5 shrink-0 @min-[290px]:block" />
                    {t(p.title)}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="pointer-events-none max-w-64">
                  {t(p.description)}
                </TooltipContent>
              </Tooltip>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function ModelPicker({ status, onChoose, permission, web, sidebar, allowance }: {
  status: AiStatus
  onChoose: (pick: AiPreference) => void
  permission?: PermissionChoice
  web?: { on: boolean; disabled: boolean; onChange: (on: boolean) => void }
  sidebar?: boolean
  allowance?: AiAllowance | null
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  // Place the list directly over the trigger, centered on the resizable panel.
  const anchor = useRef({
    getBoundingClientRect() {
      const button = trigger.current
      if (!button) return new DOMRect()
      const row = button.getBoundingClientRect()
      const panel = button.closest('[data-tool="ai"]')?.getBoundingClientRect() ?? row
      return new DOMRect(panel.left, row.top, panel.width, row.height)
    },
  })
  const autoDescription = t('{light} or {strong}, depending on the question', {
    light: status.auto.light?.name ?? '', strong: status.auto.strong?.name ?? '',
  })
  const model = status.model
  const auto = status.auto.on
  const keep = (m: { provider: string; id: string }) => ({ provider: m.provider, id: m.id })
  const byProvider = useMemo(() => {
    const groups = new Map<string, AiModelInfo[]>()
    for (const m of status.models) groups.set(m.provider, [...(groups.get(m.provider) ?? []), m])
    return [...groups]
  }, [status.models])
  const levels = model?.thinkingLevels ?? []
  const thinking = !!model && levels.length >= 2 && !auto
  const choosable = status.models.length > 1 || status.auto.available
  const enabled = choosable || thinking || !!permission || !!allowance || !!(web && status.web)
  const chooseLevel = (thinkingLevel: ThinkingLevel) => model && onChoose({ model: keep(model), thinkingLevel, auto: false })
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {sidebar && <PopoverAnchor virtualRef={anchor} />}
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button ref={trigger} type="button" className={pickerButton} aria-label={t('Model')} disabled={!enabled}>
              {auto ? <Wand2 className="size-3.5 shrink-0" /> : model && <ModelIcon provider={model.provider} id={model.id} localService={model.localService} className="size-3.5 shrink-0" />}
              <span className="truncate">{auto ? t('Auto') : (model?.name ?? t('No model'))}</span>
              {enabled && <ChevronUp className="size-3 shrink-0 opacity-60" />}
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        {!open && model && <TooltipContent className="wrap-anywhere">{auto ? autoDescription : model.name}</TooltipContent>}
      </Tooltip>
      <PopoverContent align={sidebar ? 'center' : 'start'} side="top" collisionPadding={8}
        className={cn('max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-1rem)] gap-0 overflow-y-auto p-0',
          sidebar && 'w-(--radix-popover-trigger-width) max-w-[min(28rem,calc(100vw-1rem))]')}>
        {choosable && (
          <Command filter={modelFilter} className="h-auto shrink-0">
            <CommandInput placeholder={t('Search models…')} />
            <CommandList className="max-h-[min(10rem,25dvh)] overscroll-contain">
              <CommandEmpty>{t('No models found')}</CommandEmpty>
              {status.auto.available && model && (
                <CommandGroup>
                  <CommandItem
                    value="auto"
                    className="p-0 [&>svg:last-child]:hidden"
                    onSelect={() => {
                      onChoose({ model: keep(model), thinkingLevel: status.thinkingLevel, auto: true })
                      setOpen(false)
                    }}
                  >
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="flex min-h-9 flex-1 items-center gap-2 px-2">
                          <Wand2 className="size-4 text-muted-foreground" />
                          <span className="flex-1">{t('Auto')}</span>
                          {auto && <Check className="size-3.5 text-primary" />}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="wrap-anywhere">{autoDescription}</TooltipContent>
                    </Tooltip>
                  </CommandItem>
                </CommandGroup>
              )}
              {byProvider.map(([provider, models]) => (
                <CommandGroup
                  key={provider}
                  heading={
                    <span className="flex items-center gap-1.5">
                      <ProviderIcon provider={provider} localService={models[0]?.localService} className="size-3.5" /> {provider}
                    </span>
                  }
                >
                  {models.map(m => (
                    <CommandItem
                      key={m.id}
                      className="min-h-9 [&>svg:last-child]:hidden"
                      value={`${m.provider} ${m.id} ${m.name}`}
                      onSelect={() => {
                        // Keep the thinking level; it is clamped to what the new model supports.
                        onChoose({ model: keep(m), thinkingLevel: m.defaultThinking ?? (status.thinkingLevel === 'off' ? 'medium' : status.thinkingLevel), auto: false })
                      }}
                    >
                      <ModelIcon provider={m.provider} id={m.id} localService={m.localService} className="size-4" />
                      <span className="min-w-0 flex-1 wrap-anywhere">{m.name}</span>
                      {m.reasoning && <Brain className="size-3.5 text-muted-foreground" />}
                      {!auto && model?.provider === m.provider && model.id === m.id && <Check className="size-3.5 text-primary" />}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        )}
        {thinking && (
          <div className={cn('grid gap-2 p-3', choosable && 'border-t')}>
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Brain className="size-3.5" /> {t('Thinking')}
            </span>
            <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t('Thinking')}>
              {levels.map(level => (
                <button
                  key={level}
                  type="button"
                  role="radio"
                  aria-checked={status.thinkingLevel === level}
                  onClick={() => chooseLevel(level)}
                  className={cn(
                    'h-7 rounded-md border px-2.5 text-xs transition-colors',
                    status.thinkingLevel === level ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
                  )}
                >
                  {thinkingLabel(level, levels)}
                </button>
              ))}
            </div>
          </div>
        )}
        {web && (
          <label className={cn('flex shrink-0 items-center gap-1.5 px-3 py-2.5 text-xs font-medium text-muted-foreground',
            (choosable || thinking) && 'border-t', status.web && !web.disabled && 'cursor-pointer')}>
            <Globe className="size-3.5" /> {t('Web search')}
            <span className="flex-1" />
            {!status.web && <span className="font-normal">{t('Unavailable')}</span>}
            <Switch aria-label={t('Web search')} checked={web.on} disabled={!status.web || web.disabled} onCheckedChange={web.onChange} />
          </label>
        )}
        {permission && <PermissionOptions permission={permission} divided={!!(choosable || thinking || web)} />}
        {allowance && (
          <div className={cn('flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs text-muted-foreground',
            (choosable || thinking || web || permission) && 'border-t')}>
            <span>{t('AI usage')}</span>
            <AllowanceMeter allowance={allowance} />
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
