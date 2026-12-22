import { useMemo, type ReactNode } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { wordChanges, type Hunk } from '../lib/hunks.ts'
import { t } from '../lib/i18n.ts'
import { Button } from './ui/button.tsx'

/** Shared by the draft, history and tracked changes. No selection starts at the first or last entry. */
export function ReviewNavigator({ index, count, onMove, compact }: { compact?: boolean; index: number; count: number; onMove: (index: number) => void }) {
  if (count < 2) return null
  return (
    <div className="flex shrink-0 items-center gap-0.5 text-xs tabular-nums text-muted-foreground">
      <Button variant="ghost" size="icon-xs" title={t('Previous item')} aria-label={t('Previous item')}
        onClick={() => onMove(index <= 0 ? count - 1 : index - 1)}><ChevronUp /></Button>
      <span className={compact ? 'hidden @[25rem]/panel:inline' : undefined}>{index < 0 ? '–' : index + 1}/{count}</span>
      <Button variant="ghost" size="icon-xs" title={t('Next item')} aria-label={t('Next item')}
        onClick={() => onMove((index + 1) % count)}><ChevronDown /></Button>
    </div>
  )
}

export function HunkLines({ hunk }: { hunk: Hunk }) {
  const spans = useMemo(() => wordChanges(hunk.lines), [hunk])
  return (
    <div className="font-mono text-sm leading-5">
      {hunk.lines.map((line, i) => {
        const added = line.type === 'add'
        const removed = line.type === 'del'
        return (
          <div key={i} className={`flex gap-1.5 pr-2 ${added
            ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-200'
            : removed ? 'bg-red-50 text-red-900 dark:bg-red-500/15 dark:text-red-200' : 'text-muted-foreground'}`}>
            <span className="min-w-10 shrink-0 select-none text-right text-xs leading-5 text-muted-foreground">
              {line.oldLine ?? line.newLine}
            </span>
            <span className="select-none">{added ? '+' : removed ? '−' : ' '}</span>
            <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
              {spans.get(line)?.map((part, j) => part.changed
                ? <span key={j} className={added ? 'bg-emerald-500/25' : 'bg-red-500/20 line-through'}>{part.text}</span>
                : part.text) ?? (line.text || ' ')}
            </span>
          </div>
        )
      })}
    </div>
  )
}

export function HunkList({ hunks, header, dimmed }: {
  hunks: Hunk[]
  header?: (hunk: Hunk) => ReactNode
  dimmed?: (hunk: Hunk) => boolean
}) {
  return (
    <>
      {hunks.map(h => (
        <div key={h.id} data-hunk={h.id} className="border-b border-border last:border-b-0">
          {header ? header(h) : <div className="bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground">{t('Line {line}', { line: h.oldStart })}</div>}
          <div className={dimmed?.(h) ? 'opacity-50' : undefined}><HunkLines hunk={h} /></div>
        </div>
      ))}
    </>
  )
}
