import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Loader2 } from 'lucide-react'
import type { AiChanges } from '@coltex/shared'
import { applyHunks, computeHunks } from '../lib/hunks.ts'
import type { DraftPreview } from '../lib/ai-preview.ts'
import { HunkList, ReviewNavigator } from './DiffView.tsx'
import { plural, t } from '../lib/i18n.ts'
import { Button } from './ui/button.tsx'
import { Checkbox } from './ui/checkbox.tsx'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs.tsx'

type ReviewScope = 'all' | 'turn'
type File = AiChanges['files'][number]
type Decision = { base: string; proposed: string; rejected: Set<number> }
const empty = new Set<number>()

/** The panel and the source preview share decisions. Switching panels or opening a
 * file on a phone must not silently put a rejected change back into the draft. */
export function useDraftReview(changes: AiChanges | undefined, active: boolean, path: string | undefined, busy: boolean) {
  const [scope, setScope] = useState<ReviewScope>('all')
  const [decisions, setDecisions] = useState(new Map<string, Decision>())
  const turn = scope === 'turn' ? changes?.turn?.base : undefined
  const files = useMemo(() => {
    if (!active || !changes) return []
    return changes.files.filter(f => !turn || Object.hasOwn(turn, f.path)).map(f => {
      const base = turn ? turn[f.path] ?? '' : f.base
      return { ...f, created: turn ? turn[f.path] === null : f.kind === 'created', ...computeHunks(base, f.proposed, 0) }
    })
  }, [active, changes?.files, turn])
  const rejected = useCallback((file: File) => {
    const d = decisions.get(file.path)
    return d && d.base === file.base && d.proposed === file.proposed ? d.rejected : empty
  }, [decisions])
  useEffect(() => {
    setDecisions(prev => {
      if (!prev.size) return prev
      const next = new Map(prev)
      for (const [path, d] of prev) {
        const file = changes?.files.find(f => f.path === path)
        if (file?.base !== d.base || file.proposed !== d.proposed) next.delete(path)
      }
      return next.size === prev.size ? prev : next
    })
  }, [changes?.files])
  const toggle = useCallback((file: File, id: number) => {
    const next = new Set(rejected(file))
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setDecisions(prev => new Map(prev).set(file.path, { base: file.base, proposed: file.proposed, rejected: next }))
  }, [rejected])
  const preview = useMemo<DraftPreview | undefined>(() => {
    const file = files.find(f => f.path === path)
    if (!file || turn || file.created) return
    return { base: file.base, hunks: file.hunks, rejected: rejected(file), toggle: id => toggle(file, id), busy }
  }, [files, path, turn, rejected, toggle, busy])
  return { files, rejected, toggle, preview, setScope, turn }
}
export type DraftReview = ReturnType<typeof useDraftReview>

type Props = {
  changes: AiChanges
  draft: DraftReview
  busy: boolean
  error?: string
  onBack: () => void
  onDiscard: () => void
  onOpenFile: (path: string, line: number) => void
  onApply: (files: { path: string; content: string }[]) => Promise<void>
}

export function AiReview({ changes, draft, busy, error, onBack, onDiscard, onOpenFile, onApply }: Props) {
  const { files, rejected, toggle, turn } = draft
  const list = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(-1)
  const entries = files.flatMap(file => file.hunks.map(hunk => ({ file, hunk })))
  const total = entries.length
  const acceptedCount = entries.filter(({ file, hunk }) => !rejected(file).has(hunk.id)).length
  const [applying, setApplying] = useState(false)
  const trial = changes.trial
  const jump = (i: number) => {
    const entry = entries[i]
    if (!entry) return
    setIndex(i)
    list.current?.querySelectorAll('[data-hunk]')[i]?.scrollIntoView({ block: 'nearest' })
    if (!turn && !entry.file.created) onOpenFile(entry.file.path, entry.hunk.oldStart)
  }
  const apply = () => {
    if (turn || busy) return
    const out = files.flatMap(f => {
      const accepted = new Set(f.hunks.filter(h => !rejected(f).has(h.id)).map(h => h.id))
      if (accepted.size === 0) return []
      return [{ path: f.path, content: accepted.size === f.hunks.length ? f.proposed : applyHunks(f.ops, accepted) }]
    })
    if (!out.length) return
    setApplying(true)
    void onApply(out).finally(() => setApplying(false))
  }

  return (
    <div className="flex h-full flex-col text-sm">
      <div className="flex h-panel-bar shrink-0 items-center justify-between gap-1 border-b px-2 py-1">
        <Button variant="ghost" size="sm" onClick={onBack} title={t('Conversation')} className="min-w-0 shrink">
          <ArrowLeft /><span className="truncate">{t('Conversation')}</span>
        </Button>
        <ReviewNavigator index={index} count={total} onMove={jump} />
        {trial ? (
          <span className={`truncate rounded-full px-2 py-0.5 text-xs ${trial.errors ? 'bg-destructive/10 text-destructive' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}`}
            title={t('Test build of the project with all proposed changes')}>
            {trial.errors ? plural(trial.errors, 'Test build: {n} error', 'Test build: {n} errors') : t('Test build: passes')}
          </span>
        ) : <span className="truncate text-xs text-muted-foreground" title={t('Not test-compiled')}>{t('Not test-compiled')}</span>}
      </div>
      {changes.turn && (
        <div className="flex h-panel-tabs shrink-0 items-center border-b px-1">
          <Tabs value={turn ? 'turn' : 'all'} onValueChange={v => { setIndex(-1); draft.setScope(v as ReviewScope) }} className="min-w-0 flex-1">
            <TabsList className="w-full group-data-horizontal/tabs:h-7">
              <TabsTrigger value="turn" className="min-w-0 text-xs"><span className="truncate" title={t('Latest changes')}>{t('Latest changes')}</span></TabsTrigger>
              <TabsTrigger value="all" className="min-w-0 text-xs"><span className="truncate" title={t('All changes')}>{t('All changes')}</span></TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      )}
      <div ref={list} className="min-h-0 flex-1 space-y-4 overflow-auto p-3">
        {files.map(f => (
          <section key={f.path} className="overflow-hidden rounded-lg border">
            <header className="flex items-center gap-2 border-b bg-muted px-2 py-1.5">
              <span className="truncate font-mono font-medium" title={f.path}>{f.path}</span>
              {f.created && <span className="shrink-0 text-xs text-emerald-700 dark:text-emerald-300">{t('new file')}</span>}
            </header>
            <HunkList hunks={f.hunks} dimmed={h => !turn && rejected(f).has(h.id)} header={h => {
              const included = !rejected(f).has(h.id)
              const label = t('Line {line}', { line: h.oldStart })
              return (
                <div className={`flex items-center gap-2 px-2 py-1 text-xs ${entries[index]?.hunk === h ? 'bg-accent' : 'bg-muted/50'}`}>
                  {!turn && <Checkbox checked={included} disabled={busy} aria-label={`${included ? t('Reject') : t('Accept')} · ${label}`} onCheckedChange={() => toggle(f, h.id)} />}
                  {turn || f.created ? label : (
                    <button title={t('Go to line')} className="text-primary hover:underline" onClick={() => jump(entries.findIndex(e => e.hunk === h))}>{label}</button>
                  )}
                  {!turn && !included && <span className="text-muted-foreground">{t('will be left out')}</span>}
                </div>
              )
            }} />
          </section>
        ))}
      </div>
      {error && <div role="alert" className="border-t px-3 py-1.5 text-destructive">{error}</div>}
      {!turn && (
        <div className="grid shrink-0 grid-cols-1 gap-2.5 border-t px-3 py-3.5">
          <div role="status" className="flex min-w-0 items-center gap-2 text-sm font-medium tabular-nums">
            {busy && <Loader2 className="size-4 shrink-0 animate-spin" />}
            <span className="truncate">
              {applying ? t('Applying and compiling…') : plural(total, '{accepted} of {n} change selected', '{accepted} of {n} changes selected', { accepted: acceptedCount })}
            </span>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-2.5">
            <Button variant="outline" disabled={busy} onClick={onDiscard} className="h-auto min-h-9 min-w-0 px-2 text-sm leading-tight whitespace-normal wrap-anywhere">
              {t('Discard all')}
            </Button>
            <Button className="h-auto min-h-9 min-w-0 px-2 text-sm leading-tight whitespace-normal wrap-anywhere" onClick={apply}
              disabled={busy || !acceptedCount} title={t('Snapshot the project, apply, and recompile. Changes that make the build worse are rolled back.')}>
              {t('Apply selected')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
