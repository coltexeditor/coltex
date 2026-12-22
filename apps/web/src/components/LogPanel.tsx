import { useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, CircleCheck, CircleX, Clock3, FileOutput, ScrollText, FileWarning, Info, Lightbulb, Sparkles, TriangleAlert } from 'lucide-react'
import { OUTPUT, TEXT_OUTPUT, type CompileResult, type Diagnostic } from '@coltex/shared'
import { api } from '../lib/api.ts'
import { BuildFiles, Preview } from './build-files.tsx'
import { t, tk, translateServerMessage } from '../lib/i18n.ts'
import { Button } from './ui/button.tsx'
import { Input } from './ui/input.tsx'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group.tsx'

const LEVEL = {
  error: { icon: CircleX, accent: 'border-l-destructive', iconColor: 'text-destructive', label: tk('Errors') },
  warning: { icon: TriangleAlert, accent: 'border-l-amber-500', iconColor: 'text-amber-500', label: tk('Warnings') },
  typesetting: { icon: Info, accent: 'border-l-sky-500', iconColor: 'text-sky-500', label: tk('Typesetting') },
} as const

type Filter = 'all' | Diagnostic['level']

type Props = {
  result: CompileResult
  diagnosticSources?: ReadonlySet<string>
  projectId: string
  onJump: (file: string, line: number) => void
  /** Hand the build's errors to the AI assistant. Absent when AI is unavailable. */
  onAskAi?: (diagnostic?: Diagnostic) => void
  /** Editors get "Fix with AI"; others can only have errors explained. */
  canFix?: boolean
}

type OutputLocation = { buildId: string; name: string; line: number }
export type BuildPanel = 'raw' | 'logs' | 'files' | OutputLocation | null
const textNames = new Set<string>(Object.values(TEXT_OUTPUT))

type BuildState = { compiling: boolean; stale: boolean }

function diagnosticCounts(diagnostics: Diagnostic[]) {
  const counts = { error: 0, warning: 0, typesetting: 0 }
  for (const d of diagnostics) counts[d.level]++
  return counts
}

/** A build may fail without a parsed error, or succeed with warnings. */
function CompileStatus({ result, stale, compiling, expanded, onClick }: BuildState & {
  result: CompileResult; expanded: boolean; onClick: () => void
}) {
  const counts = useMemo(() => diagnosticCounts(result.diagnostics), [result.diagnostics])
  const ok = result.status === 'success'
  const failed = !ok && !compiling
  const status = failed ? result.status === 'timeout' ? t('Timed out') : t('Build failed')
    : stale ? t('Preview out of date') : compiling ? t('Compiling…') : t('Compiled')
  const time = t('{seconds} s', { seconds: (result.durationMs / 1000).toFixed(1) })
  const detail = failed && stale ? t('Preview out of date') : stale || compiling ? '' : time
  const summary = `${t('Errors')} ${counts.error} · ${t('Warnings')} ${counts.warning}`
  const Icon = failed ? FileWarning : stale || compiling ? Clock3 : CircleCheck
  return (
    <button type="button" onClick={onClick} aria-label={status} aria-expanded={expanded}
      title={[status, detail, summary].filter(Boolean).join(' · ')} aria-description={summary}
      className="ml-auto flex h-7 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-xs tabular-nums hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent">
      <Icon className={`size-4 shrink-0 ${failed ? 'text-destructive' : stale || compiling ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`} />
      <span aria-live="polite" className="truncate font-medium">
        {status}
        {detail && <span className="hidden font-normal text-muted-foreground @[32rem]/footer:inline"> · {detail}</span>}
      </span>
      {(['error', 'warning'] as const).map(level => {
        const L = LEVEL[level]
        return <span key={level} className="flex shrink-0 items-center gap-1 text-muted-foreground" title={t(L.label)}>
          <L.icon className={`size-3.5 ${counts[level] ? L.iconColor : ''}`} />{counts[level]}
        </span>
      })}
      {expanded ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronUp className="size-3.5 shrink-0" />}
    </button>
  )
}

export function LogPanel({ panel, onChange, stale, compiling, ...props }: Props & BuildState & {
  panel: BuildPanel; onChange: (panel: BuildPanel) => void
}) {
  const { result, projectId } = props
  const hasLog = result.outputFiles.includes(OUTPUT.log)
  const raw = panel === 'raw' && hasLog
  const hasFiles = Object.values(TEXT_OUTPUT).some(name => result.outputFiles.includes(name))
  const target = panel && typeof panel === 'object' && panel.buildId === result.buildId ? panel : undefined
  const files = !!panel && panel !== 'logs' && panel !== 'raw' && hasFiles
  const logs = !!panel && !files && !raw
  return (
    <>
      {panel && (
        <section aria-label={raw ? t('Raw log') : files ? t('Build files') : t('Logs')} className="flex h-[49%] min-h-0 shrink-0 flex-col border-t bg-card"
          onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) onChange(null) }}>
          {raw ? <Preview key={result.buildId} name={OUTPUT.log} url={api.buildUrl(projectId, result.buildId, OUTPUT.log)} />
            : files ? <BuildFiles projectId={projectId} result={result} target={target} />
            : <Diagnostics {...props} onOutput={onChange} />}
        </section>
      )}
      <div className="@container/footer flex h-9 shrink-0 items-center gap-0.5 border-t bg-card px-1">
        {hasFiles && (
          <Button variant={files ? 'secondary' : 'ghost'} size="sm" aria-expanded={files} className="px-1.5 text-xs"
            aria-label={t('Build files')} title={t('Build files')} onClick={() => onChange(files ? null : 'files')}>
            <FileOutput /><span className="hidden max-w-28 truncate @[27rem]/footer:inline">{t('Build files')}</span>
          </Button>
        )}
        {hasLog && (
          <Button variant={raw ? 'secondary' : 'ghost'} size="sm" aria-expanded={raw} className="px-1.5 text-xs"
            aria-label={t('Raw log')} title={t('Raw log')} onClick={() => onChange(raw ? null : 'raw')}>
            <ScrollText /><span className="hidden max-w-24 truncate @[27rem]/footer:inline">{t('Raw log')}</span>
          </Button>
        )}
        <CompileStatus result={result} compiling={compiling} stale={stale} expanded={logs} onClick={() => onChange(logs ? null : 'logs')} />
      </div>
    </>
  )
}

const order = { error: 0, warning: 1, typesetting: 2 }

function Diagnostics({ result, diagnosticSources, onJump, onOutput, onAskAi, canFix = true }: Props & {
  onOutput: (target: OutputLocation) => void
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Diagnostic>()
  const list = useRef<HTMLDivElement>(null)
  const { items, counts } = useMemo(() => {
    const items = [...result.diagnostics].sort((a, b) => order[a.level] - order[b.level])
    return { items, counts: diagnosticCounts(items) }
  }, [result.diagnostics])
  // A successful recompile can clear the selected severity but leave other findings.
  const level = filter !== 'all' && counts[filter] ? filter : 'all'
  const shown = useMemo(() => {
    const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
    return items.filter(d => {
      if (level !== 'all' && d.level !== level) return false
      if (!words.length) return true
      const text = [d.file && `${d.file}:${d.line ?? ''}`, d.message, d.content, d.raw, d.command,
        d.hint && translateServerMessage(d.hint)].join(' ').toLocaleLowerCase()
      return words.every(word => text.includes(word))
    })
  }, [items, level, query])
  const destinations = useMemo(() => {
    const map = new Map<Diagnostic, { name: string; line: number; output: boolean }>()
    for (const d of items) {
      if (!d.file || !d.line || d.line < 1) continue
      const name = d.file.replace(/^\.\//, '')
      const output = textNames.has(name) && result.outputFiles.includes(name)
      if (output || diagnosticSources?.has(name)) map.set(d, { name, line: d.line, output })
    }
    return map
  }, [items, diagnosticSources, result.outputFiles])
  const targets = useMemo(() => shown.filter(d => destinations.has(d)), [shown, destinations])
  const current = selected ? targets.indexOf(selected) : -1
  const jump = (d: Diagnostic) => {
    const dest = destinations.get(d)
    if (!dest) return
    if (dest.output) {
      onOutput({ buildId: result.buildId, name: dest.name, line: dest.line })
      return
    }
    setSelected(d)
    list.current?.querySelector(`[data-diagnostic="${shown.indexOf(d)}"]`)?.scrollIntoView({ block: 'nearest' })
    onJump(dest.name, dest.line)
  }
  const move = (step: number) => {
    if (!targets.length) return
    const start = current < 0 && step < 0 ? 0 : current
    jump(targets[(start + step + targets.length) % targets.length]!)
  }
  const ok = result.status === 'success'

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 bg-card px-2 py-1.5">
        <ToggleGroup type="single" size="sm" value={level} onValueChange={v => {
          if (v) { setFilter(v as Filter); setSelected(undefined) }
        }}>
          <ToggleGroupItem value="all" className="h-8 px-2.5 text-sm">
            {t('All {count}', { count: items.length })}
          </ToggleGroupItem>
          {(['error', 'warning', 'typesetting'] as const).map(level => {
            const L = LEVEL[level]
            return (
              <ToggleGroupItem key={level} value={level} className="h-8 gap-1 px-2.5 text-sm" disabled={!counts[level]} title={t(L.label)} aria-label={`${t(L.label)} ${counts[level]}`}>
                <L.icon className={L.iconColor} /> {counts[level]}
              </ToggleGroupItem>
            )
          })}
        </ToggleGroup>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
          {onAskAi && (counts.error > 0 || !ok) && (
            <Button size="sm" onClick={() => onAskAi()}>
              <Sparkles /> {canFix ? t('Fix with AI') : t('Explain with AI')}
            </Button>
          )}
        </div>
      </div>

      {items.length > 0 && (
        <div className="flex shrink-0 items-center gap-1 border-b px-2 pb-1.5">
          <Input type="search" value={query} placeholder={t('Search logs')} aria-label={t('Search logs')}
            className="h-7 flex-1 text-xs md:text-xs" onChange={e => { setQuery(e.target.value); setSelected(undefined) }}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter') { e.preventDefault(); move(e.shiftKey ? -1 : 1) }
              if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); setSelected(undefined) }
            }} />
          <span className="px-1 text-xs tabular-nums text-muted-foreground" role="status">{current >= 0 ? `${current + 1}/${targets.length}` : shown.length}</span>
          <Button variant="ghost" size="icon-sm" className="size-7" aria-label={t('Previous match')} title={t('Previous match')}
            disabled={!targets.length} onClick={() => move(-1)}><ChevronUp /></Button>
          <Button variant="ghost" size="icon-sm" className="size-7" aria-label={t('Next match')} title={t('Next match')}
            disabled={!targets.length} onClick={() => move(1)}><ChevronDown /></Button>
        </div>
      )}
      <div ref={list} className="min-h-0 flex-1 space-y-2 overflow-auto border-t bg-muted/30 p-2.5">
        {result.message && <pre className="whitespace-pre-wrap rounded-lg bg-muted p-3 font-mono text-sm">{result.message}</pre>}
        {items.length > 0 && !shown.length && <p className="py-4 text-center text-sm text-muted-foreground">{t('No results')}</p>}
        {ok && items.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-12 text-sm text-muted-foreground">
            <CircleCheck className="size-8 text-emerald-500" />
            {t('No errors or warnings.')}
          </div>
        )}
        {shown.map((d, i) => {
          const L = LEVEL[d.level]
          return (
            <div
              data-diagnostic={i} aria-current={selected === d || undefined}
              key={`${d.level}-${d.file}-${d.line}-${i}`}
              className={`rounded-md border border-l-[3px] bg-card px-3 py-2.5 wrap-anywhere aria-current:ring-2 aria-current:ring-primary/50 ${L.accent}`}
            >
              <div className="flex items-start gap-2">
                <L.icon className={`mt-0.5 size-4 shrink-0 ${L.iconColor}`} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium leading-snug">{d.message}</div>
                  {d.file && (
                    <button
                      disabled={!destinations.has(d)}
                      onClick={() => jump(d)}
                      className="mt-1 max-w-full rounded bg-muted px-1.5 py-0.5 text-left font-mono text-[13px] text-muted-foreground transition-colors enabled:hover:bg-accent enabled:hover:text-accent-foreground"
                    >
                      {d.file}
                      {d.line ? `:${d.line}` : ''}
                    </button>
                  )}
                </div>
                {onAskAi && d.level === 'error' && counts.error > 1 && (
                  <Button size="icon-sm" variant="ghost" aria-label={canFix ? t('Fix with AI') : t('Explain with AI')}
                    title={canFix ? t('Fix with AI') : t('Explain with AI')} onClick={() => onAskAi(d)}><Sparkles /></Button>
                )}
              </div>
              {d.content && (
                <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-md bg-muted/70 p-2 font-mono text-sm text-muted-foreground">
                  {d.content.trim()}
                </pre>
              )}
              {d.hint && (
                <div className="mt-2 flex gap-2 rounded-md bg-accent/50 p-2 text-sm leading-relaxed text-accent-foreground">
                  <Lightbulb className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    {/* The diagnostic keeps the English hint: the AI assistant reads that one. */}
                    {translateServerMessage(d.hint)}
                    {d.hintUrl && (
                      <>
                        {' '}
                        <a href={d.hintUrl} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-2">
                          {t('Learn more')}
                        </a>
                      </>
                    )}
                  </span>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
