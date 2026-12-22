import { useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { ChevronDown, ChevronUp, CircleCheck, CircleX, ExternalLink, FileWarning, Info, Lightbulb, Maximize2, Minimize2, Sparkles, TriangleAlert, X } from 'lucide-react'
import { OUTPUT, TEXT_OUTPUT, type CompileResult, type Diagnostic } from '@coltex/shared'
import { api } from '../lib/api.ts'
import { BuildFiles } from './build-files.tsx'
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
export type BuildPanel = 'logs' | 'files' | OutputLocation | null
const textNames = new Set<string>(Object.values(TEXT_OUTPUT))

export function LogPanel({ panel, onChange, ...props }: Props & { panel: BuildPanel; onChange: (panel: BuildPanel) => void }) {
  const { result, projectId } = props
  const [expanded, setExpanded] = useState(false)
  const hasFiles = Object.values(TEXT_OUTPUT).some(name => result.outputFiles.includes(name))
  const target = panel && typeof panel === 'object' && panel.buildId === result.buildId ? panel : undefined
  const files = (panel === 'files' || !!target) && hasFiles
  const ok = result.status === 'success'
  const status = ok ? t('Compiled') : result.status === 'timeout' ? t('Timed out') : t('Build failed')
  return (
    <>
      {panel && (
        <section aria-label={files ? t('Build files') : t('Logs')} className={`flex min-h-0 shrink-0 flex-col border-t bg-card ${expanded ? 'h-[78%]' : 'h-[43%]'}`}
          onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) onChange(null) }}>
          {files ? <BuildFiles key={result.buildId} projectId={projectId} result={result} target={target} />
            : <Diagnostics {...props} onOutput={onChange} />}
        </section>
      )}
      <div className="@container/footer flex h-9 shrink-0 items-center gap-1 border-t bg-card px-1 text-xs">
        <button className="flex min-w-0 items-center gap-1.5 rounded px-1.5 py-1 hover:bg-accent" title={status} aria-label={status}
          onClick={() => onChange(panel === 'logs' ? null : 'logs')}>
          {ok ? <CircleCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" /> : <FileWarning className="size-4 shrink-0 text-destructive" />}
          <span className="truncate">{status}</span>
        </button>
        <span className="hidden shrink-0 text-muted-foreground @[31rem]/footer:block">{t('{seconds} s', { seconds: (result.durationMs / 1000).toFixed(1) })}</span>
        <div className="flex-1" />
        {hasFiles && <Button variant={files ? 'secondary' : 'ghost'} size="sm" aria-pressed={files} className="h-7 min-w-0 px-2 text-xs"
          onClick={() => onChange(files ? null : 'files')}><span className="truncate">{t('Build files')}</span></Button>}
        {result.outputFiles.includes(OUTPUT.log) && (
          <Button variant="ghost" size="sm" className="h-7 px-1.5 text-xs" asChild>
            <a href={api.buildUrl(projectId, result.buildId, OUTPUT.log)} aria-label={t('Raw log')} title={t('Raw log')} target="_blank" rel="noreferrer">
              <span className="hidden @[29rem]/footer:inline">{t('Raw log')}</span><ExternalLink />
            </a>
          </Button>
        )}
        {panel && <>
          <Button size="icon-sm" variant="ghost" aria-label={expanded ? t('Collapse') : t('Expand')} onClick={() => setExpanded(v => !v)}>
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={t('Close')} onClick={() => onChange(null)}><X /></Button>
        </>}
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
    const counts = { error: 0, warning: 0, typesetting: 0 }
    for (const d of items) counts[d.level]++
    return { items, counts }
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
  const targets = shown.filter(d => destinations.has(d))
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
      <div className="flex shrink-0 flex-wrap items-center gap-1 bg-card px-2 py-1">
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
      <div ref={list} className="min-h-0 flex-1 space-y-2 overflow-auto p-3">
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
            <motion.div
              data-diagnostic={i} aria-current={selected === d || undefined}
              key={`${d.level}-${d.file}-${d.line}-${i}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i, 12) * 0.025 }}
              className={`rounded-lg border border-l-4 bg-card p-3 shadow-xs wrap-anywhere aria-current:ring-2 aria-current:ring-primary/50 ${L.accent}`}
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
            </motion.div>
          )
        })}
      </div>
    </div>
  )
}
