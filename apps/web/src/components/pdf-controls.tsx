import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Minus, Plus, Search, X } from 'lucide-react'
import { FindState, SpreadMode, type PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs'
import { t } from '../lib/i18n.ts'
import { Button } from './ui/button.tsx'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu.tsx'

type Matches = { current: number; total: number }

/** Keep viewer-local actions local: in a detached window these control its own PDF.js instance. */
export function PdfControls({ viewer, documentId }: { viewer: PDFViewer; documentId: number }) {
  const [page, setPage] = useState(viewer.currentPageNumber)
  const [editing, setEditing] = useState<string>()
  const [paired, setPaired] = useState(viewer.spreadMode === SpreadMode.ODD)
  const [scale, setScale] = useState(viewer.currentScale)
  const [mode, setMode] = useState(viewer.currentScaleValue)
  const [search, setSearch] = useState(false)
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<Matches>()
  const input = useRef<HTMLInputElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const bus = viewer.eventBus

  useEffect(() => {
    const parent = viewer.container.parentElement?.parentElement
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f' || event.shiftKey || event.altKey) return
      event.preventDefault()
      setSearch(true)
      input.current?.focus()
      input.current?.select()
    }
    parent?.addEventListener('keydown', onKey)
    return () => parent?.removeEventListener('keydown', onKey)
  }, [viewer])

  useEffect(() => {
    const changePage = () => setPage(viewer.currentPageNumber)
    const changeScale = () => {
      setScale(viewer.currentScale)
      setMode(viewer.currentScaleValue)
    }
    const changeSpread = () => setPaired(viewer.spreadMode === SpreadMode.ODD)
    const count = (event: { matchesCount: Matches; state?: number }) => {
      if (event.state !== FindState.PENDING) setMatches(event.matchesCount)
    }
    changePage()
    changeScale()
    changeSpread()
    bus.on('pagechanging', changePage)
    bus.on('scalechanging', changeScale)
    bus.on('spreadmodechanged', changeSpread)
    bus.on('updatefindmatchescount', count)
    bus.on('updatefindcontrolstate', count)
    return () => {
      bus.off('pagechanging', changePage)
      bus.off('scalechanging', changeScale)
      bus.off('spreadmodechanged', changeSpread)
      bus.off('updatefindmatchescount', count)
      bus.off('updatefindcontrolstate', count)
    }
  }, [bus, viewer, documentId])

  function find(again = false, previous = false) {
    bus.dispatch('find', { source: viewer, query, type: again ? 'again' : '', highlightAll: true, findPrevious: previous })
  }
  useEffect(() => {
    setMatches(undefined)
    if (search && query) find()
    else bus.dispatch('findbarclose', { source: viewer })
  }, [search, query, documentId, bus])

  function closeSearch() {
    setSearch(false)
    toggle.current?.focus()
  }
  function go(number: number) {
    if (Number.isInteger(number) && number > 0 && number <= viewer.pagesCount) viewer.currentPageNumber = number
    setEditing(undefined)
  }
  function setPercent(percent: number) {
    viewer.currentScale = percent / 100
    // Switching from fit to an equal fixed scale need not emit scalechanging.
    setMode(viewer.currentScaleValue)
  }
  const first = paired && page % 2 === 0 ? page - 1 : page
  const step = paired ? 2 : 1
  const icon = 'size-7 shrink-0'
  const fit = mode === 'page-fit' ? t('Fit page') : mode === 'page-width' ? t('Fit width') : undefined
  return (
    <div className="@container/pdfbar shrink-0 bg-card text-xs text-muted-foreground">
      <div className="flex h-panel-tabs items-center border-b gap-0.5 px-1">
        <Button size="icon-sm" className={`${icon} hidden @[23rem]/pdfbar:flex`} variant="ghost" aria-label={t('Previous page')} title={t('Previous page')} disabled={first <= 1} onClick={() => go(first - step)}><ChevronUp /></Button>
        <Button size="icon-sm" className={`${icon} hidden @[23rem]/pdfbar:flex`} variant="ghost" aria-label={t('Next page')} title={t('Next page')} disabled={first + step > viewer.pagesCount} onClick={() => go(first + step)}><ChevronDown /></Button>
        <input className="h-6 w-10 rounded border bg-background text-center text-foreground tabular-nums" inputMode="numeric" aria-label={t('Page number')}
          value={editing ?? page} onFocus={e => e.currentTarget.select()} onChange={e => setEditing(e.target.value)} onBlur={() => setEditing(undefined)}
          onKeyDown={e => {
            if (e.key === 'Enter') go(Number(e.currentTarget.value))
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
          }} />
        <span className="ml-1 tabular-nums">/ {viewer.pagesCount}</span>
        <div className="flex-1" />
        <Button size="icon-sm" className={icon} variant="ghost" aria-label={t('Zoom out')} title={t('Zoom out')} onClick={() => viewer.decreaseScale()}><Minus /></Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-7 max-w-32 gap-1 px-1 text-xs tabular-nums" title={fit}>
              <span className="truncate">{Math.round(scale * 100)}%</span><ChevronDown className="size-3" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => { viewer.currentScaleValue = 'page-width' }}>{t('Fit width')}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => { viewer.currentScaleValue = 'page-fit' }}>{t('Fit page')}</DropdownMenuItem>
            {viewer.pagesCount > 1 && (
              <DropdownMenuCheckboxItem checked={paired} onCheckedChange={checked => {
                // Fit both pages even if the previous view used a fixed percentage.
                if (viewer.currentScaleValue !== 'page-fit') viewer.currentScaleValue = 'page-width'
                viewer.spreadMode = checked ? SpreadMode.ODD : SpreadMode.NONE
              }}>{t('Two pages side by side')}</DropdownMenuCheckboxItem>
            )}
            <DropdownMenuSeparator />
            {[50, 75, 100, 125, 150, 200].map(percent => (
              <DropdownMenuItem key={percent} onSelect={() => setPercent(percent)}>{percent}%</DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button size="icon-sm" className={icon} variant="ghost" aria-label={t('Zoom in')} title={t('Zoom in')} onClick={() => viewer.increaseScale()}><Plus /></Button>
        <Button ref={toggle} size="icon-sm" className={icon} variant="ghost" aria-label={t('Find in PDF')} title={t('Find in PDF')} aria-pressed={search}
          onClick={() => setSearch(v => !v)}><Search /></Button>
      </div>
      {search && (
        <div className="flex h-9 items-center gap-1 border-b px-1.5" onKeyDown={e => { if (e.key === 'Escape') closeSearch() }}>
          <input ref={input} autoFocus type="text" className="min-w-0 flex-1 rounded border bg-background px-2 py-1 text-foreground" aria-label={t('Find in PDF')}
            placeholder={t('Find in PDF')} value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => {
              if (e.key === 'Enter' && query && !e.nativeEvent.isComposing) find(true, e.shiftKey)
            }} />
          <span role="status" className="max-w-20 truncate tabular-nums">{matches && query ? matches.total ? `${matches.current}/${matches.total}` : t('No results') : ''}</span>
          <Button size="icon-sm" className={icon} variant="ghost" aria-label={t('Previous match')} disabled={!query} onClick={() => find(true, true)}><ChevronUp /></Button>
          <Button size="icon-sm" className={icon} variant="ghost" aria-label={t('Next match')} disabled={!query} onClick={() => find(true)}><ChevronDown /></Button>
          <Button size="icon-sm" className={icon} variant="ghost" aria-label={t('Close')} onClick={closeSearch}><X /></Button>
        </div>
      )}
    </div>
  )
}
