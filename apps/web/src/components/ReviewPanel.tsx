import { changeEntries, type ChangeEntry } from '../lib/review-changes.ts'
import { decideChanges } from '../lib/review-decision.ts'
import { useComposerDraft } from './composer-height.tsx'
import { PanelHeader } from './panel-header.tsx'
import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Check,
  CheckCheck,
  ChevronRight,
  Ellipsis,
  FileText,
  MessageSquare,
  Pencil,
  RotateCcw,
  SendHorizontal,
  Trash2,
  X,
  Undo2,
} from 'lucide-react'
import { toast } from 'sonner'
import type { ResolvedReview } from '@coltex/review'
import type { CommentThread, ProjectMember, ReviewState, TrackChangesState } from '@coltex/shared'
import { api } from '../lib/api.ts'
import { plural, t } from '../lib/i18n.ts'
import { timeAgo } from '../lib/format.ts'
import { mentionsToText, textToMentions, type Mentionable } from '../lib/mentions.ts'
import type { ReviewFocus } from '../lib/review-extension.ts'
import { cn } from '../lib/utils.ts'
import { confirmDialog } from './confirm.tsx'
import { MentionText, MentionTextarea, mentionPreview } from './mentions.tsx'
import { ReviewNavigator } from './DiffView.tsx'
import { Button } from './ui/button.tsx'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible.tsx'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu.tsx'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover.tsx'
import { Spinner } from './ui/spinner.tsx'
import { Switch } from './ui/switch.tsx'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs.tsx'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip.tsx'
import { UserAvatar } from './user-avatar.tsx'

/** A comment being written: the range, its anchors (taken when the composer opened) and the quoted text. */
export type CommentDraft = { docId: string; from: number; to: number; start: object; end: object; quote: string; input: { current: string } }

/** Names for showing mentions, and who can be mentioned, for every card in the panel. */
const MentionContext = createContext<{ names: ReadonlyMap<string, string>; people: readonly Mentionable[]; selfId: string }>({
  names: new Map(),
  people: [],
  selfId: '',
})

type Props = {
  projectId: string
  userId: string
  /** The project's members, for names and mentions. */
  members: ProjectMember[]
  canEdit: boolean
  state?: ReviewState
  reload: () => Promise<void>
  /** The file open in the editor. */
  doc?: { docId: string; path: string }
  /** Live positions in the open file, straight from its Yjs document. */
  live?: ResolvedReview
  lineOf: (pos: number) => number
  /** Comments and changes under the cursor. */
  focus: ReviewFocus
  draft: CommentDraft | null
  onDraftDone: () => void
  tracking: boolean
  /** Reviewers' edits are always tracked; they can't switch it. */
  reviewer?: boolean
  /** Select a range in the open file. */
  onSelect: (from: number, to: number, id: string) => void
  /** Open another file at a line. */
  onOpenFile: (path: string, line?: number) => void
  /** Highlight an item in the editor while the pointer is over its card. */
  onHover: (id: string | null) => void
  onClose: () => void
}

type ThreadEntry = { kind: 'thread'; key: string; from: number; to: number; thread: CommentThread }
type Entry = ChangeEntry | ThreadEntry

/** Changed text for a card: line breaks stay visible as ↵ instead of blank lines. */
// A whole-file change can put megabytes in one narrow card. Let the browser
// skip layout for off-screen blocks while keeping all text searchable.
function shown(text: string) {
  const flat = text.replace(/\n/g, '↵ ')
  if (flat.length <= 4096) return flat
  const blocks: ReactNode[] = []
  for (let start = 0; start < flat.length;) {
    let end = Math.min(start + 2048, flat.length)
    if (end < flat.length) {
      const space = flat.slice(end - 128, end).lastIndexOf(' ')
      if (space >= 0) end += space - 127
      else if (flat.charCodeAt(end) >= 0xdc00 && flat.charCodeAt(end) <= 0xdfff) end++
    }
    blocks.push(
      <span key={start} className="block [background-color:inherit] [text-decoration:inherit] [content-visibility:auto] [contain-intrinsic-block-size:auto_90em]">
        {flat.slice(start, end)}
      </span>,
    )
    start = end
  }
  return blocks
}

export function ReviewPanel(props: Props) {
  const { projectId, state, doc, live, focus, draft, canEdit } = props
  const [tab, setTab] = useState<'file' | 'all'>('file')
  const { members } = props
  const listRef = useRef<HTMLDivElement>(null)

  // The overview reads tracked changes from the server, which aren't pushed while people type.
  useEffect(() => {
    if (tab !== 'all') return
    void props.reload().catch(() => {})
    const timer = setInterval(() => void props.reload().catch(() => {}), 10_000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  // A new comment is written in "This file".
  useEffect(() => {
    if (draft) setTab('file')
  }, [draft])

  const names = useMemo(() => {
    const m = new Map<string, string>(Object.entries(state?.users ?? {}))
    for (const p of members) m.set(p.userId, p.name)
    return m
  }, [state?.users, members])
  const nameOf = (id: string | null) => (id && names.get(id)) || t('Someone')
  const mentions = useMemo(
    () => ({ names, people: members.filter(p => p.userId !== props.userId), selfId: props.userId }),
    [names, members, props.userId],
  )

  const openThreads = useMemo(() => state?.threads.filter(th => !th.resolved) ?? [], [state])
  const resolvedThreads = useMemo(() => state?.threads.filter(th => th.resolved) ?? [], [state])

  const fileEntries = useMemo<Entry[]>(() => {
    if (!doc) return []
    const changes = changeEntries(live?.changes ?? [])
    const anchors = new Map(live?.comments.map(c => [c.id, c]))
    const threads: ThreadEntry[] = openThreads
      .filter(th => th.docId === doc.docId)
      .map(th => {
        const c = anchors.get(th.id)
        return { kind: 'thread', key: th.id, from: c?.from ?? Number.MAX_SAFE_INTEGER, to: c?.to ?? Number.MAX_SAFE_INTEGER, thread: th }
      })
    return [...changes, ...threads].sort((a, b) => a.from - b.from || (a.kind === 'thread' ? 1 : -1))
  }, [doc, live, openThreads])
  const entriesRef = useRef(fileEntries)
  const propsRef = useRef(props)

  const focused = new Set([...focus.threadIds, ...focus.changeIds])
  const isFocused = (e: Entry) => (e.kind === 'thread' ? focused.has(e.thread.id) : e.ids.some(id => focused.has(id)))

  const focusKey = [...focused].join()
  const [current, setCurrent] = useState<{ key: string; focus: string }>()
  const activeIndex = fileEntries.findIndex(e => e.key === current?.key && (isFocused(e) || current.focus === focusKey))
  const jump = (index: number) => {
    const entry = fileEntries[index]
    if (!entry) return
    setCurrent({ key: entry.key, focus: focusKey })
    if (entry.from !== Number.MAX_SAFE_INTEGER) props.onSelect(entry.from, entry.to, entry.kind === 'change' ? entry.ids[0]! : entry.thread.id)
    listRef.current?.querySelectorAll('[data-focused]')[index]?.scrollIntoView({ block: 'nearest' })
  }

  // Bring the card for the text under the cursor into view.
  useEffect(() => {
    if (!focusKey) return
    listRef.current?.querySelector('[data-focused="true"]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [focusKey])

  const fileChangeIds = (live?.changes ?? []).map(c => c.id)
  const allChanges = state?.changes ?? []
  const totalOpen = openThreads.length + allChanges.filter(c => c.docId !== doc?.docId).length + fileChangeIds.length

  /** `scope` names what a bulk decision covers, for its confirmation. */
  const decide = async (decision: 'accept' | 'reject', target: { docId?: string; ids?: string[] }, scope?: 'file' | 'project') => {
    if (!target.ids) {
      const accept = decision === 'accept'
      if (
        !(await confirmDialog({
          title:
            scope === 'file'
              ? accept
                ? t('Accept all changes in this file?')
                : t('Reject all changes in this file?')
              : accept
                ? t('Accept all changes in the project?')
                : t('Reject all changes in the project?'),
          description: accept
            ? t('The changes stay in the text and their markers are removed.')
            : t('Insertions are removed and deleted text is restored. The previous state is kept in the history.'),
          confirmLabel: accept ? t('Accept all') : t('Reject all'),
          destructive: decision === 'reject',
        }))
      ) {
        return
      }
    }
    await decideChanges(projectId, decision, target, props.reload)
  }
  const decideRef = useRef(decide)
  useLayoutEffect(() => {
    entriesRef.current = fileEntries
    propsRef.current = props
    decideRef.current = decide
  })
  const onSelectEntry = useCallback((key: string) => {
    const entry = entriesRef.current.find(e => e.key === key)
    if (!entry || entry.from === Number.MAX_SAFE_INTEGER) return
    propsRef.current.onSelect(entry.from, entry.to, entry.kind === 'change' ? entry.ids[0]! : entry.thread.id)
  }, [])
  const onHoverEntry = useCallback((key: string) => {
    const entry = entriesRef.current.find(e => e.key === key)
    propsRef.current.onHover(entry ? (entry.kind === 'thread' ? entry.thread.id : entry.ids[entry.ids.length - 1]!) : null)
  }, [])
  const onDecideEntry = useCallback((decision: 'accept' | 'reject', key: string) => {
    const entry = entriesRef.current.find(e => e.key === key)
    const currentDoc = propsRef.current.doc
    if (entry?.kind !== 'change' || !currentDoc) return
    void decideRef.current(decision, { docId: currentDoc.docId, ids: entry.ids })
  }, [])

  return (
    <MentionContext.Provider value={mentions}>
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-sidebar">
        <PanelHeader onClose={props.onClose} leading={
          tab === 'file' && <ReviewNavigator compact index={activeIndex < 0 ? fileEntries.findIndex(isFocused) : activeIndex} count={fileEntries.length} onMove={jump} />
        }>
          <TrackChangesMenu
            projectId={projectId}
            canEdit={canEdit}
            value={state?.trackChanges}
            members={members}
            tracking={props.tracking}
            reviewer={props.reviewer}
            onChanged={props.reload}
          />
        </PanelHeader>

        <div className="@container/review-tabs flex h-panel-tabs shrink-0 items-center gap-1 border-b bg-card px-2">
          <Tabs value={tab} onValueChange={v => setTab(v as 'file' | 'all')} className="min-w-0 flex-1">
            <TabsList variant="line" className="w-full group-data-horizontal/tabs:h-7">
              <TabsTrigger value="file" className="min-w-0 gap-1.5 px-1 text-xs after:bottom-[-3px]">
                <span className="truncate" title={t('This file')}>{t('This file')}</span>
                <span className="tabular-nums text-muted-foreground">{fileEntries.length}</span>
              </TabsTrigger>
              <TabsTrigger value="all" className="min-w-0 gap-1.5 px-1 text-xs after:bottom-[-3px]">
                <span className="truncate" title={t('All files')}>{t('All files')}</span>
                <span className="tabular-nums text-muted-foreground">{totalOpen}</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
          {canEdit && (tab === 'file' ? fileChangeIds.length > 0 : allChanges.length > 0) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" aria-label={t('All')} title={t('All')} className="px-1.5">
                  <CheckCheck /><span className="hidden @[20rem]/review-tabs:block">{t('All')}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem
                  onSelect={() => void decide('accept', tab === 'file' ? { docId: doc?.docId } : {}, tab === 'file' ? 'file' : 'project')}
                >
                  <Check className="text-emerald-600 dark:text-emerald-400" /> {tab === 'file' ? t('Accept all in this file') : t('Accept all changes')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => void decide('reject', tab === 'file' ? { docId: doc?.docId } : {}, tab === 'file' ? 'file' : 'project')}
                >
                  <X /> {tab === 'file' ? t('Reject all in this file') : t('Reject all changes')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        <div ref={listRef} data-review-list="" className="quiet-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3 [overflow-wrap:anywhere]" onMouseLeave={() => props.onHover(null)}>
          <AnimatePresence initial={false}>
            {draft && tab === 'file' && (
              <motion.div key="draft" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}>
                <NewComment projectId={projectId} draft={draft} onDone={props.onDraftDone} reload={props.reload} />
              </motion.div>
            )}
          </AnimatePresence>

          {tab === 'file' ? (
            <>
              {!doc && <EmptyState icon={FileText} text={t('Open a file to see its comments and changes.')} />}
              {doc && fileEntries.length === 0 && !draft && (
                <EmptyState
                  icon={MessageSquare}
                  text={
                    props.tracking
                      ? t('Nothing to review here yet. Your edits are being tracked.')
                      : t('No comments or tracked changes in this file')
                  }
                />
              )}
              {fileEntries.map((e, i) => (
                <EntryRow
                  key={e.key}
                  entry={e}
                  index={i}
                  name={nameOf(e.kind === 'change' ? e.userId : null)}
                  line={e.kind === 'change' ? props.lineOf(e.from + (e.inserted?.match(/^\n*/)?.[0].length ?? 0)) : e.from === Number.MAX_SAFE_INTEGER ? null : props.lineOf(e.from)}
                  active={isFocused(e)}
                  canEdit={canEdit}
                  mine={e.kind === 'change' && e.userId === props.userId}
                  projectId={projectId}
                  userId={props.userId}
                  reload={props.reload}
                  onSelectEntry={onSelectEntry}
                  onHoverEntry={onHoverEntry}
                  onDecideEntry={onDecideEntry}
                />
              ))}
            </>
          ) : (
            <Overview
              state={state}
              openThreads={openThreads}
              onOpen={(path, line) => props.onOpenFile(path, line)}
              canEdit={canEdit}
              onDecide={(d, docId, ids) => void decide(d, { docId, ids })}
            />
          )}
        </div>

        {resolvedThreads.length > 0 && (
          <Collapsible className="flex max-h-[45%] shrink-0 flex-col border-t bg-card">
            <CollapsibleTrigger className="group flex w-full shrink-0 items-center gap-2 px-3 py-2.5 text-sm font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
              <span className="min-w-0 truncate">{t('Resolved comments')}</span>
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">{resolvedThreads.length}</span>
            </CollapsibleTrigger>
            <CollapsibleContent className="quiet-scrollbar min-h-0 divide-y overflow-y-auto overscroll-contain px-3 wrap-anywhere">
              {resolvedThreads.map(th => (
                <ResolvedCard
                  key={th.id}
                  projectId={projectId}
                  thread={th}
                  userId={props.userId}
                  canEdit={canEdit}
                  onOpen={() => props.onOpenFile(th.path, th.line ?? undefined)}
                  reload={props.reload}
                />
              ))}
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>
    </MentionContext.Provider>
  )
}

function EmptyState({ icon: Icon, text }: { icon: typeof MessageSquare; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-sm text-muted-foreground">
      <span className="rounded-full bg-muted p-3">
        <Icon className="size-5" />
      </span>
      {text}
    </div>
  )
}

function CardShell({ active, children, onClick }: { active: boolean; children: ReactNode; onClick: () => void }) {
  return (
    <div
      onClick={onClick}
      className={cn(
        'cursor-pointer rounded-xl border bg-card p-3 transition-colors',
        active ? 'border-primary/60 ring-2 ring-primary/10' : 'hover:border-foreground/25',
      )}
    >
      {children}
    </div>
  )
}

function Who({ id, name, at, extra }: { id: string | null; name: string; at: string | number; extra?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <UserAvatar id={id ?? name} name={name} className="size-6" />
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 leading-tight">
        <div className="wrap-anywhere text-sm font-semibold">{name}</div>
        <div className="wrap-anywhere text-xs text-muted-foreground">
          {timeAgo(new Date(at))}
          {extra}
        </div>
      </div>
    </div>
  )
}

type EntryRowProps = {
  entry: Entry
  index: number
  name: string
  line: number | null
  active: boolean
  canEdit: boolean
  mine: boolean
  projectId: string
  userId: string
  reload: () => Promise<void>
  onSelectEntry: (key: string) => void
  onHoverEntry: (key: string) => void
  onDecideEntry: (decision: 'accept' | 'reject', key: string) => void
}

function sameEntryRow(prev: EntryRowProps, next: EntryRowProps): boolean {
  if (prev.entry.kind !== next.entry.kind || prev.entry.key !== next.entry.key) return false
  if (prev.active !== next.active || prev.canEdit !== next.canEdit || prev.mine !== next.mine || prev.line !== next.line || prev.name !== next.name) return false
  if (prev.projectId !== next.projectId || prev.userId !== next.userId || prev.reload !== next.reload) return false
  if (prev.entry.kind === 'change' && next.entry.kind === 'change') {
    const a = prev.entry, b = next.entry
    return a.inserted === b.inserted && a.deleted === b.deleted && a.userId === b.userId && a.ts === b.ts && a.ids.length === b.ids.length && a.ids.every((id, i) => id === b.ids[i])
  }
  if (prev.entry.kind === 'thread' && next.entry.kind === 'thread') {
    // Only the line is displayed. Selection reads the live range by key.
    return prev.entry.thread === next.entry.thread
  }
  return false
}

const EntryRow = memo(function EntryRow({
  entry, index, name, line, active, canEdit, mine, projectId, userId, reload, onSelectEntry, onHoverEntry, onDecideEntry,
}: EntryRowProps) {
  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 10) * 0.02, duration: 0.18 }}
      data-focused={active}
      onMouseEnter={() => onHoverEntry(entry.key)}
    >
      {entry.kind === 'change' ? (
        <ChangeCard
          entry={entry}
          name={name}
          line={line ?? 1}
          active={active}
          canEdit={canEdit}
          mine={mine}
          onSelect={() => onSelectEntry(entry.key)}
          onDecide={decision => onDecideEntry(decision, entry.key)}
        />
      ) : (
        <ThreadCard
          projectId={projectId}
          thread={entry.thread}
          userId={userId}
          canEdit={canEdit}
          active={active}
          line={line}
          onSelect={() => onSelectEntry(entry.key)}
          reload={reload}
        />
      )}
    </motion.div>
  )
}, sameEntryRow)

function ChangeCard({
  entry,
  name,
  line,
  active,
  canEdit,
  mine,
  onSelect,
  onDecide,
}: {
  entry: ChangeEntry
  name: string
  line: number
  active: boolean
  canEdit: boolean
  /** Your own suggestion: you can withdraw it even when you can't decide (reviewers). */
  mine: boolean
  onSelect: () => void
  onDecide: (d: 'accept' | 'reject') => void
}) {
  const verb = entry.deleted !== undefined && entry.inserted !== undefined ? t('Replaced') : entry.inserted !== undefined ? t('Added') : t('Deleted')
  return (
    <CardShell active={active} onClick={onSelect}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Who id={entry.userId} name={name} at={entry.ts} extra={` · ${t('line {line}', { line })}`} />
        </div>
        {canEdit && (
          <div className="flex shrink-0 gap-0.5" onClick={e => e.stopPropagation()}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-xs" className="text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700 dark:text-emerald-400 dark:hover:bg-emerald-500/15 dark:hover:text-emerald-300"
                  onClick={() => onDecide('accept')}
                  aria-label={t('Accept')}
                >
                  <Check />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('Accept')}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-xs" className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-500/15 dark:hover:text-red-300"
                  onClick={() => onDecide('reject')}
                  aria-label={t('Reject')}
                >
                  <X />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('Reject')}</TooltipContent>
            </Tooltip>
          </div>
        )}
        {!canEdit && mine && (
          <div className="flex shrink-0" onClick={e => e.stopPropagation()}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-xs" onClick={() => onDecide('reject')} aria-label={t('Withdraw')}>
                  <Undo2 />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('Withdraw')}</TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>
      <div className="mt-2 max-h-60 overflow-y-auto text-sm leading-relaxed">
        <span className="mr-1 font-medium text-muted-foreground">{verb}</span>
        {entry.deleted !== undefined && (
          <del className="rounded bg-red-500/10 px-0.5 whitespace-pre-wrap break-words text-red-700 decoration-red-500/70 dark:text-red-400">{shown(entry.deleted)}</del>
        )}
        {entry.deleted !== undefined && entry.inserted !== undefined && <span className="mx-1 text-muted-foreground">→</span>}
        {entry.inserted !== undefined && (
          <ins className="rounded bg-emerald-500/10 px-0.5 whitespace-pre-wrap break-words text-emerald-800 no-underline dark:text-emerald-300">{shown(entry.inserted)}</ins>
        )}
      </div>
    </CardShell>
  )
}

/** Enter sends, Shift+Enter adds a line. */
function onEnterSend(e: KeyboardEvent<HTMLTextAreaElement>, send: () => void) {
  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
    e.preventDefault()
    send()
  }
}

function fitInput(el: HTMLTextAreaElement) {
  el.style.height = 'auto'
  if (el.value) el.style.height = el.scrollHeight + 'px'
}

/** Keep replies compact when a file has many open threads. */
function ReviewComposer({ mode, value, onChange, onSubmit, onCancel, busy }: {
  mode: 'comment' | 'reply' | 'edit'
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  onCancel?: () => void
  busy: boolean
}) {
  const { people } = useContext(MentionContext)
  const compact = mode === 'reply'
  const input = useRef<HTMLTextAreaElement>(null)
  // Only observe non-empty fields in browsers without native content sizing.
  const hasText = !!value
  useLayoutEffect(() => {
    const el = input.current
    if (!el || !hasText || CSS.supports('field-sizing', 'content')) return
    let width = el.clientWidth
    const observer = new ResizeObserver(() => {
      if (el.clientWidth !== width) {
        width = el.clientWidth
        fitInput(el)
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasText])
  useLayoutEffect(() => {
    if (input.current && !CSS.supports('field-sizing', 'content')) fitInput(input.current)
  }, [value])

  const label = compact ? t('Send reply') : mode === 'edit' ? t('Save') : t('Comment')
  const placeholder = compact ? t('Reply…') : mode === 'edit' ? t('Edit') : t('Add a comment…')
  const submit = (
    <Button type="button" size={compact ? 'icon-sm' : 'icon'} className="rounded-full" onClick={onSubmit}
      disabled={!value.trim() || busy} aria-label={label} title={label}>
      {busy ? <Spinner /> : mode === 'edit' ? <Check /> : <SendHorizontal />}
    </Button>
  )
  return (
    <div
      className={cn(
        'mt-3 cursor-text rounded-2xl border border-foreground/20 bg-background shadow-xs transition-shadow focus-within:border-primary/70 focus-within:ring-3 focus-within:ring-primary/10',
        compact ? 'flex items-end gap-1.5 p-1.5' : 'grid grid-cols-1 gap-1 p-2',
      )}
      onClick={e => {
        e.stopPropagation()
        if (e.target === e.currentTarget) input.current?.focus()
      }}
    >
      <MentionTextarea
        textareaRef={input}
        autoFocus={!compact}
        people={people}
        value={value}
        onValueChange={onChange}
        readOnly={busy}
        onKeyDown={e => {
          if (busy || e.nativeEvent.isComposing) return
          if (e.key === 'Escape' && onCancel) onCancel()
          else onEnterSend(e, onSubmit)
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        rows={compact ? 1 : 2}
        className={cn(
          'quiet-scrollbar max-h-40 min-w-0 resize-none border-0 bg-transparent px-1.5 text-sm leading-5 shadow-none focus-visible:ring-0 dark:bg-transparent',
          compact ? 'min-h-7 flex-1 py-1' : 'min-h-14 py-1.5',
        )}
      />
      {compact ? submit : (
        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>{t('Cancel')}</Button>
          {submit}
        </div>
      )}
    </div>
  )
}

function NewComment({ projectId, draft, onDone, reload }: { projectId: string; draft: CommentDraft; onDone: () => void; reload: () => Promise<void> }) {
  const [text, setText] = useComposerDraft(draft.input)
  const [busy, setBusy] = useState(false)
  const { people } = useContext(MentionContext)
  const send = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    try {
      await api.createThread(projectId, { docId: draft.docId, start: draft.start, end: draft.end, content: textToMentions(text.trim(), people) })
      await reload()
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="rounded-xl border bg-card p-3">
      <Quote text={draft.quote} />
      <ReviewComposer mode="comment" value={text} onChange={setText} onSubmit={send} onCancel={onDone} busy={busy} />
    </div>
  )
}

function Quote({ text }: { text: string }) {
  return text ? (
    <div className="quiet-scrollbar max-h-32 overflow-y-auto border-l-2 border-[var(--review-comment)] pl-2.5 font-mono text-[13px] leading-snug whitespace-pre-wrap wrap-anywhere text-muted-foreground">{text}</div>
  ) : (
    <div className="border-l-2 border-muted-foreground/30 pl-2 text-[13px] italic text-muted-foreground">{t('The commented text was deleted')}</div>
  )
}

function Message({
  projectId,
  threadId,
  m,
  mine,
  canDelete,
  reload,
}: {
  projectId: string
  threadId: string
  m: CommentThread['messages'][number]
  mine: boolean
  canDelete: boolean
  reload: () => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [text, setText] = useState('')
  const { names, people, selfId } = useContext(MentionContext)
  const save = async () => {
    if (!text.trim() || saving) return
    setSaving(true)
    try {
      await api.editMessage(projectId, threadId, m.id, textToMentions(text.trim(), people))
      setEditing(false)
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const remove = async () => {
    if (!(await confirmDialog({ title: t('Delete this message?'), confirmLabel: t('Delete'), destructive: true }))) return
    try {
      await api.deleteMessage(projectId, threadId, m.id)
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  return (
    <div className="group/msg">
      <div className="flex items-start justify-between gap-2">
        <Who id={m.userId} name={m.name} at={m.createdAt} extra={m.editedAt ? ` · ${t('edited')}` : undefined} />
        {(mine || canDelete) && !editing && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild onClick={e => e.stopPropagation()}>
              <Button variant="ghost" size="icon-xs" className="opacity-0 group-hover/msg:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100" aria-label={t('Message actions')}>
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onClick={e => e.stopPropagation()}>
              {mine && (
                <DropdownMenuItem
                  onSelect={() => {
                    setText(mentionsToText(m.content, names))
                    setEditing(true)
                  }}
                >
                  <Pencil /> {t('Edit')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem variant="destructive" onSelect={() => void remove()}>
                <Trash2 /> {t('Delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {editing ? (
        <ReviewComposer mode="edit" value={text} onChange={setText} onSubmit={save} onCancel={() => setEditing(false)} busy={saving} />
      ) : (
        <p className="mt-0.5 pl-8 text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere">
          <MentionText content={m.content} names={names} selfId={selfId} />
        </p>
      )}
    </div>
  )
}

function ThreadCard({
  projectId,
  thread,
  userId,
  canEdit,
  active,
  line,
  onSelect,
  reload,
}: {
  projectId: string
  thread: CommentThread
  userId: string
  canEdit: boolean
  active: boolean
  line: number | null
  onSelect: () => void
  reload: () => Promise<void>
}) {
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const { people } = useContext(MentionContext)
  const canModerate = canEdit || thread.createdBy === userId

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const send = () => {
    const content = reply.trim()
    if (!content || busy) return
    void act(async () => {
      await api.replyThread(projectId, thread.id, textToMentions(content, people))
      setReply('')
    })
  }
  const remove = async () => {
    const ok = await confirmDialog({
      title: t('Delete this comment thread?'),
      description: t('All replies are deleted too.'),
      confirmLabel: t('Delete'),
      destructive: true,
    })
    if (!ok) return
    void act(() => api.deleteThread(projectId, thread.id))
  }

  return (
    <CardShell active={active} onClick={onSelect}>
      <div className="mb-3 flex items-start gap-2 border-b pb-3">
        <div className="min-w-0 flex-1">
          <Quote text={thread.quote} />
        </div>
        {line !== null && <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">L{line}</span>}
        {canModerate && (
          <div className="-mt-1 -mr-1 flex shrink-0 gap-1 text-muted-foreground" onClick={e => e.stopPropagation()}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="hover:text-emerald-600 dark:hover:text-emerald-400" disabled={busy} onClick={() => void act(() => api.resolveThread(projectId, thread.id, true))} aria-label={t('Resolve')}>
                  <CheckCheck />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('Resolve')}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="hover:bg-destructive/10 hover:text-destructive"
                  disabled={busy} onClick={() => void remove()} aria-label={t('Delete thread')}>
                  <Trash2 />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('Delete thread')}</TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>
      <div className="space-y-3.5">
        {thread.messages.map(m => (
          <Message key={m.id} projectId={projectId} threadId={thread.id} m={m} mine={m.userId === userId} canDelete={canEdit} reload={reload} />
        ))}
      </div>
      <ReviewComposer mode="reply" value={reply} onChange={setReply} onSubmit={send} busy={busy} />
    </CardShell>
  )
}

function ResolvedCard({
  projectId,
  thread,
  userId,
  canEdit,
  onOpen,
  reload,
}: {
  projectId: string
  thread: CommentThread
  userId: string
  canEdit: boolean
  onOpen: () => void
  reload: () => Promise<void>
}) {
  const canModerate = canEdit || thread.createdBy === userId
  const first = thread.messages[0]
  const { names } = useContext(MentionContext)
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  return (
    <div className="py-3 text-sm">
      <button type="button" onClick={onOpen} className="flex w-full items-center gap-1.5 text-left text-[13px] text-muted-foreground hover:text-foreground">
        <FileText className="size-3" />
        <span className="wrap-anywhere font-mono">{thread.path}</span>
        {thread.line !== null && <span className="tabular-nums">:{thread.line}</span>}
      </button>
      <div className="mt-1.5">
        <Quote text={thread.quote} />
      </div>
      {first && (
        <p className="mt-1.5 max-h-40 overflow-y-auto text-sm leading-relaxed">
          <span className="font-medium">{first.name}:</span> {mentionPreview(first.content, names)}
          {thread.messages.length > 1 && <span className="text-muted-foreground"> (+{thread.messages.length - 1})</span>}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1">
        <span className="min-w-24 flex-1 text-[13px] text-muted-foreground">
          {t('Resolved by {name}', { name: thread.resolved?.name ?? '' })} · {thread.resolved && timeAgo(thread.resolved.at)}
        </span>
        {canModerate && (
          <>
            <Button variant="ghost" size="xs" onClick={() => void act(() => api.resolveThread(projectId, thread.id, false))}>
              <RotateCcw /> {t('Reopen')}
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('Delete thread')}
              onClick={async () => {
                if (await confirmDialog({ title: t('Delete this comment thread?'), confirmLabel: t('Delete'), destructive: true }))
                  void act(() => api.deleteThread(projectId, thread.id))
              }}
            >
              <Trash2 />
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

/** Every file with open comments or tracked changes, from the server. */
function Overview({
  state,
  openThreads,
  onOpen,
  canEdit,
  onDecide,
}: {
  state?: ReviewState
  openThreads: CommentThread[]
  onOpen: (path: string, line?: number) => void
  canEdit: boolean
  onDecide: (d: 'accept' | 'reject', docId: string, ids?: string[]) => void
}) {
  const { names } = useContext(MentionContext)
  const groups = useMemo(() => {
    const m = new Map<string, { path: string; docId: string; rows: { line: number; node: ReactNode; key: string }[] }>()
    const group = (docId: string, path: string) => {
      let g = m.get(docId)
      if (!g) m.set(docId, (g = { path, docId, rows: [] }))
      return g
    }
    for (const c of state?.changes ?? []) {
      group(c.docId, c.path).rows.push({
        key: c.id,
        line: c.line,
        node: (
          <>
            <span className={cn('size-1.5 shrink-0 rounded-full', c.type === 'insert' ? 'bg-emerald-500' : 'bg-red-500')} />
            <span className="min-w-0 wrap-anywhere">
              <span className="text-muted-foreground">{c.name} </span>
              {c.type === 'insert' ? (
                <ins className="text-emerald-800 no-underline dark:text-emerald-300">{shown(c.text)}</ins>
              ) : (
                <del className="text-red-700 dark:text-red-400">{shown(c.text)}</del>
              )}
            </span>
          </>
        ),
      })
    }
    for (const th of openThreads) {
      const first = th.messages[0]
      group(th.docId, th.path).rows.push({
        key: th.id,
        line: th.line ?? Number.MAX_SAFE_INTEGER,
        node: (
          <>
            <MessageSquare className="size-3.5 shrink-0 text-amber-500" />
            <span className="min-w-0 wrap-anywhere">
              <span className="text-muted-foreground">{first?.name} </span>
              {first && mentionPreview(first.content, names)}
              {th.messages.length > 1 && (
                <span className="text-muted-foreground"> · {plural(th.messages.length - 1, '{n} reply', '{n} replies')}</span>
              )}
            </span>
          </>
        ),
      })
    }
    return [...m.values()].map(g => ({ ...g, rows: g.rows.sort((a, b) => a.line - b.line) })).sort((a, b) => a.path.localeCompare(b.path))
  }, [state, openThreads, names])

  if (!state) return null
  if (groups.length === 0) return <EmptyState icon={CheckCheck} text={t('Nothing to review in this project')} />
  return (
    <div className="space-y-2">
      {groups.map((g, i) => (
        <motion.div
          key={g.docId}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: Math.min(i, 10) * 0.03 }}
          className="overflow-hidden rounded-lg border bg-card shadow-xs"
        >
          <div className="flex items-center gap-1.5 border-b bg-muted/40 px-2.5 py-1.5">
            <FileText className="size-3.5 text-primary" />
            <span className="min-w-0 flex-1 wrap-anywhere font-mono text-sm font-medium">{g.path}</span>
            {canEdit && (state.changes.some(c => c.docId === g.docId)) && (
              <>
                <Button variant="ghost" size="icon-xs" className="text-emerald-600 dark:text-emerald-400" aria-label={t('Accept all in this file')} onClick={() => onDecide('accept', g.docId)}>
                  <Check />
                </Button>
                <Button variant="ghost" size="icon-xs" className="text-red-600 dark:text-red-400" aria-label={t('Reject all in this file')} onClick={() => onDecide('reject', g.docId)}>
                  <X />
                </Button>
              </>
            )}
          </div>
          <ul className="divide-y">
            {g.rows.map(r => (
              <li key={r.key}>
                <button
                  type="button"
                  onClick={() => onOpen(g.path, r.line === Number.MAX_SAFE_INTEGER ? undefined : r.line)}
                  className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-accent/60"
                >
                  <span className="w-8 shrink-0 text-right font-mono text-[13px] text-muted-foreground tabular-nums">
                    {r.line === Number.MAX_SAFE_INTEGER ? '–' : r.line}
                  </span>
                  {r.node}
                </button>
              </li>
            ))}
          </ul>
        </motion.div>
      ))}
    </div>
  )
}

/** Who has track changes on. Editors can switch it for everyone or per person. */
function TrackChangesMenu({
  projectId,
  canEdit,
  value,
  members,
  tracking,
  reviewer,
  onChanged,
}: {
  projectId: string
  canEdit: boolean
  value?: TrackChangesState
  members: ProjectMember[]
  tracking: boolean
  reviewer?: boolean
  onChanged: () => Promise<void>
}) {
  const save = async (next: TrackChangesState) => {
    try {
      await api.setTrackChanges(projectId, next)
      await onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const v = value ?? { everyone: false, users: [] }
  const writers = members.filter(m => m.role === 'owner' || m.role === 'editor')
  const reviewers = members.filter(m => m.role === 'reviewer')
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={t('Track changes')} title={t('Track changes')}
          className={cn('min-w-0 max-w-[calc(100cqw-7rem)] shrink gap-1.5 px-1.5', tracking && 'text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300')}>
          <span className={cn('size-2 rounded-full', tracking ? 'bg-emerald-500 shadow-[0_0_0_3px] shadow-emerald-500/20' : 'bg-muted-foreground/40')} />
          <span className="truncate">{t('Track changes')}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-0">
        <div className="border-b p-3">
          <div className="text-sm font-semibold">{t('Track changes')}</div>
        </div>
        <div className="space-y-1 p-2">
          <label className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted">
            <span className="flex-1 text-sm font-medium">{t('For everyone')}</span>
            <Switch checked={v.everyone} disabled={!canEdit} onCheckedChange={everyone => void save({ ...v, everyone })} />
          </label>
          {writers.map(m => {
            const on = v.everyone || v.users.includes(m.userId)
            return (
              <label key={m.userId} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted">
                <UserAvatar id={m.userId} name={m.name} className="size-6" />
                <span className="min-w-0 flex-1 truncate text-sm">{m.name}</span>
                <Switch
                  checked={on}
                  disabled={!canEdit || v.everyone}
                  onCheckedChange={checked =>
                    void save({ ...v, users: checked ? [...v.users, m.userId] : v.users.filter(id => id !== m.userId) })
                  }
                />
              </label>
            )
          })}
          {reviewers.length > 0 && (
            <p className="px-2 pt-1 text-sm text-muted-foreground">
              {t('Always tracked (reviewers): {names}', { names: reviewers.map(m => m.name).join(', ') })}
            </p>
          )}
          {!canEdit && (
            <p className="px-2 pb-1 text-sm text-muted-foreground">
              {reviewer ? t('As a reviewer, your edits are always tracked.') : t('Only editors can change this.')}
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
