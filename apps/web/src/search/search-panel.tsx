import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Toggle } from '@/components/ui/toggle'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { confirmDialog } from '@/components/confirm'
import { api } from '@/lib/api'
import { plural, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { replacementFor, type SearchMatch, type SearchOptions } from './project-search'

import { useProjectSearch } from './use-project-search.ts'

const PAGE_SIZE = 80

/**
 * Search (and replace) across the project's text files. The files are read
 * fresh from the server (which first saves live edits), searched here, and
 * replacements are sent back as checked edits (POST /projects/:id/replace).
 */
export function SearchPanel({
  projectId,
  canReplace,
  seed,
  currentPath,
  onOpenMatch,
  onClose,
}: {
  projectId: string
  canReplace: boolean
  /** Ctrl/Cmd+F: the selected text to search for (each press has a new n). */
  seed?: { text: string; n: number }
  /** The open file, whose matches come first. */
  currentPath?: string
  onOpenMatch: (path: string, from: number, to: number) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState(seed?.text.split('\n')[0] ?? '')
  const [replacement, setReplacement] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [regex, setRegex] = useState(false)
  const [wholeWord, setWholeWord] = useState(false)
  const [visible, setVisible] = useState(PAGE_SIZE)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)

  const options: SearchOptions = useMemo(
    () => ({ query, caseSensitive, regex, wholeWord }),
    [query, caseSensitive, regex, wholeWord],
  )

  const { result, error, run, signal, loading, replacing, setReplacing } = useProjectSearch(projectId, options)
  const busy = replacing || loading
  useEffect(() => {
    setVisible(PAGE_SIZE)
    setSelected(undefined)
    if (list.current) list.current.scrollTop = 0
  }, [result])

  // Every Ctrl/Cmd+F lands in the search box, with the selection (one line of it) if there is one.
  useEffect(() => {
    const text = seed?.text.split('\n')[0]
    if (text) setQuery(text)
    input.current?.focus()
    input.current?.select()
  }, [seed])

  const groups = useMemo(() => {
    const map = new Map<string, SearchMatch[]>()
    for (const m of result?.matches ?? []) {
      const list = map.get(m.path)
      if (list) list.push(m)
      else map.set(m.path, [m])
    }
    // The open file first, as Ctrl/Cmd+F is usually about it.
    return [...map].sort(([a], [b]) => Number(b === currentPath) - Number(a === currentPath))
  }, [result, currentPath])

  const incomplete = result?.truncated || groups.length > 1000
  const replace = async (matches: SearchMatch[]) => {
    if (!signal || signal.aborted || busy) return
    const byFile = new Map<string, { from: number; to: number; expected: string; insert: string }[]>()
    for (const m of matches) {
      const edit = { from: m.from, to: m.to, expected: m.matched, insert: replacementFor(m, replacement, regex) }
      const list = byFile.get(m.path)
      if (list) list.push(edit)
      else byFile.set(m.path, [edit])
    }
    setReplacing(true)
    try {
      const res = await api.replaceInProject(projectId, {
        files: [...byFile].map(([path, edits]) => ({ path, revision: result?.revisions.get(path), edits })),
      })
      if (res.skipped.length) {
        toast.warning(t('Some files changed since the search and were left alone: {files}', { files: res.skipped.join(', ') }))
      }
      if (res.replaced) toast.success(plural(res.replaced, 'Replaced 1 match', 'Replaced {n} matches'))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setReplacing(false)
    }
  }

  const replaceAll = async () => {
    const matches = result?.matches ?? []
    if (!matches.length || incomplete || busy) return
    const ok = await confirmDialog({
      title: t('Replace all matches?'),
      description: t('{n} matches in {files} files will be replaced. The current state is saved as a version first, so you can restore it from the history.', {
        n: matches.length,
        files: groups.length,
      }),
      confirmLabel: t('Replace all'),
    })
    if (ok) await replace(matches)
  }

  const toggle = (label: string, pressed: boolean, onChange: (v: boolean) => void, text: string) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Toggle size="sm" className="h-7 min-w-7 px-1.5 font-mono text-xs" pressed={pressed} onPressedChange={onChange} aria-label={label}>
          {text}
        </Toggle>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )

  const count = result?.matches.length ?? 0
  // Rendering is paged separately from matching and replacement.
  const rows = useMemo(() => {
    let remaining = visible
    const page = []
    for (const [path, matches] of groups) {
      if (remaining <= 0) break
      const open = !collapsed.has(path)
      const shown = open ? matches.slice(0, remaining) : []
      page.push({ path, open, shown, total: matches.length })
      remaining -= Math.max(1, shown.length)
    }
    return { page, more: page.length < groups.length || page.some(row => row.open && row.shown.length < row.total) }
  }, [visible, groups, collapsed])
  const more = () => setVisible(n => n + PAGE_SIZE)

  return (
    <div className="flex h-full min-h-0 flex-col">

      <div className="flex h-panel-bar shrink-0 items-center gap-1 border-b px-2">
        <Input
          ref={input}
          value={query}
          placeholder={t('Search in project')}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter' && !busy) void run(!!result)
            if (e.key === 'Escape') onClose()
          }}
          className="h-8"
        />
        {toggle(t('Match case'), caseSensitive, setCaseSensitive, 'Aa')}
        {toggle(t('Whole word'), wholeWord, setWholeWord, 'ab')}
        {toggle(t('Regular expression'), regex, setRegex, '.*')}
        <Button variant="ghost" size="icon-sm" onClick={() => void run(true)} aria-label={t('Search again')} disabled={!query || busy}>
          <RefreshCw className={cn(busy && 'animate-spin')} />
        </Button>
      </div>
      <div className="grid shrink-0 gap-1.5 px-2 pt-2">
        {canReplace && (
          <div className="flex items-center gap-1">
            <Input value={replacement} placeholder={t('Replace with')} onChange={e => setReplacement(e.target.value)} className="h-8" />
            <Button variant="outline" size="sm" className="h-8 shrink-0" disabled={!count || busy || incomplete} onClick={() => void replaceAll()}>
              {t('Replace all')}
            </Button>
          </div>
        )}
        {!!query && !!result?.skippedEncoding?.length && (
          <p className="text-xs break-words text-amber-700 dark:text-amber-400">{t('Skipped non-UTF-8 files: {files}', { files: result.skippedEncoding.join(', ') })}</p>
        )}
        <div className="text-xs text-muted-foreground">
          {error ? (
            <span className="text-destructive">{error}</span>
          ) : !query ? null : result ? (
            count ? (
              <>
                {plural(count, '1 result', '{n} results')} · {plural(groups.length, 'in 1 file', 'in {n} files')}
                {result.truncated && ` · ${t('showing the first {n}', { n: count })}`}
                {canReplace && incomplete && <p className="mt-1 text-amber-700 dark:text-amber-400">{t('Narrow your search to replace all matches.')}</p>}
              </>
            ) : (
              t('No results')
            )
          ) : (
            t('Searching…')
          )}
        </div>
      </div>

      <div ref={list} className="min-h-0 flex-1 overflow-y-auto py-1" onScroll={e => {
        const el = e.currentTarget
        if (rows.more && el.scrollHeight - el.scrollTop - el.clientHeight < 160) more()
      }}>
        {rows.page.map(({ path, open, shown, total }) => {
          return (
            <div key={path}>
              <button
                type="button"
                className="flex w-full items-center gap-1 px-2 py-1 text-left text-sm font-medium hover:bg-accent"
                onClick={() =>
                  setCollapsed(prev => {
                    const next = new Set(prev)
                    if (next.has(path)) next.delete(path)
                    else next.add(path)
                    return next
                  })
                }
              >
                {open ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronRight className="size-3.5 shrink-0" />}
                <span className="min-w-0 wrap-anywhere">{path}</span>
                <span className="ml-auto shrink-0 rounded bg-muted px-1.5 text-xs text-muted-foreground">{total}</span>
              </button>
              {open &&
                shown.map(m => {
                  const key = `${m.path}:${m.from}`
                  return (
                    <div key={key} className={cn('group flex items-start', selected === key && 'bg-accent')}>
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 gap-2 py-0.5 pr-1 pl-6 text-left text-xs hover:bg-accent"
                        onClick={() => {
                          setSelected(key)
                          onOpenMatch(m.path, m.from, m.to)
                        }}
                      >
                        <span className="w-7 shrink-0 text-right font-mono text-muted-foreground">{m.line}</span>
                        <span className="min-w-0 wrap-anywhere font-mono">
                          {m.before}
                          <mark className="rounded-sm bg-amber-200 px-px text-foreground dark:bg-amber-500/40">{m.text}</mark>
                          {m.after}
                        </span>
                      </button>
                      {canReplace && (
                        <Button
                          variant="ghost"
                          size="xs"
                          className="mr-1 hidden h-5 shrink-0 px-1.5 group-hover:inline-flex"
                          disabled={busy}
                          onClick={() => void replace([m])}
                        >
                          {t('Replace')}
                        </Button>
                      )}
                    </div>
                  )
                })}
            </div>
          )
        })}
        {rows.more && <Button variant="ghost" size="sm" className="w-full" onClick={more}>{t('Load more')}</Button>}
      </div>
    </div>
  )
}
