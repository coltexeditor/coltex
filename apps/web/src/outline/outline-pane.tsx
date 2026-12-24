// Ported from Overleaf (https://github.com/overleaf/overleaf), AGPL-3.0.
// Upstream: services/web/frontend/js/features/outline/components/{outline-pane,outline-root,outline-list,outline-item,
// outline-toggle-button,outline-item-toggle-button}.tsx, outline/hooks/use-nested-outline.ts,
// outline/util/get-children-lines.ts and ide-react/context/outline-context.tsx (closestSectionLineNumber)
// @ e039ad26c5bf5422eb57b89fc7e57c75055e631d. See NOTICE at the repository root.
//
// ColTex: one file; the editor state comes from CodeEditorHandle.subscribe
// instead of Overleaf's outline context and window events, the current line is
// the cursor's or the middle of the view after scrolling, and the drawing is
// ColTex's (Tailwind, lucide chevrons).

import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { documentOutline, expandTextMacros, nestOutline, ProjectionStatus, textMacrosIn, type Outline } from '@coltex/latex-language'
import type { CodeEditorHandle } from '../components/CodeEditor.tsx'
import { t } from '../lib/i18n.ts'
import { cn } from '../lib/utils.ts'

type FlatItem = { level: number; title: string; line: number }

export const OUTLINE_OPEN_KEY = 'coltex:outline-open'
const HEIGHT_KEY = 'coltex:outline-height'

export function readOutlineOpen() {
  try {
    return localStorage.getItem(OUTLINE_OPEN_KEY) !== 'false'
  } catch {
    return true
  }
}

function savedHeight() {
  try {
    const h = Number(localStorage.getItem(HEIGHT_KEY))
    if (Number.isFinite(h) && h >= 76) return h
  } catch {}
  return undefined
}

const macroCache = new WeakMap<object, Map<string, string>>()

export function getChildrenLines(children?: Outline[]): number[] {
  return (children || []).map(child => getChildrenLines(child.children).concat(child.line)).flat()
}

const closestSectionLineNumber = (outline: { line: number }[] | undefined, lineNumber: number): number => {
  if (!outline) {
    return -1
  }
  let highestLine = -1
  for (const section of outline) {
    if (section.line > lineNumber) {
      return highestLine
    }
    highestLine = section.line
  }
  return highestLine
}

const sameOutline = (a: FlatItem[], b: FlatItem[]) =>
  a.length === b.length && a.every((x, i) => x.level === b[i]!.level && x.line === b[i]!.line && x.title === b[i]!.title)

/**
 * High-frequency scroll/cursor line state shared by the breadcrumbs and the
 * outline pane. It notifies subscribers only when the highlighted section
 * changes, so scrolling inside one section does not re-render EditorPage (or
 * either consumer) at all.
 */
type OutlineHighlightStore = {
  subscribe(listener: () => void): () => void
  getSnapshot(): number
  /** Update section positions and cursor line together; notify at most once. */
  update(items: FlatItem[], line: number): void
  /** Update only the scroll/cursor line against the current section positions. */
  setLine(line: number): void
  getLine(): number
}

function createOutlineHighlightStore(): OutlineHighlightStore {
  let items: FlatItem[] = []
  let line = -1
  let highlighted = -1
  const listeners = new Set<() => void>()
  const publish = () => {
    const next = closestSectionLineNumber(items, line)
    if (next === highlighted) return
    highlighted = next
    for (const listener of listeners) listener()
  }
  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => highlighted,
    update(nextItems, nextLine) {
      items = nextItems
      line = nextLine
      publish()
    },
    setLine(next) {
      line = next
      publish()
    },
    getLine: () => line,
  }
}

/** The open file's sections and a shared subscription for the current line. */
export function useEditorOutline(editor: CodeEditorHandle | null, enabled = true) {
  const [flat, setFlat] = useState<{ items: FlatItem[]; partial: boolean }>({ items: [], partial: false })
  const highlightRef = useRef<OutlineHighlightStore>(undefined)
  highlightRef.current ??= createOutlineHighlightStore()
  const highlight = highlightRef.current
  /** The document whose section positions are in `highlight`. */
  const syncedDoc = useRef<object | null>(null)
  const pendingScroll = useRef<{ doc: object; line: number } | null>(null)

  const jumpToLine = useCallback((line: number) => {
    // A click can arrive between an edit and the next outline read, before
    // the buttons have been disabled or the new heading positions rendered.
    const state = editor?.getView()?.state
    if (state && state.doc === syncedDoc.current && state.field(documentOutline, false)?.status === ProjectionStatus.Complete) {
      editor?.goToLine(line)
    }
  }, [editor])

  useEffect(() => {
    if (!editor || !enabled) {
      // Nothing is showing this outline (for example a collapsed outline
      // without breadcrumbs); drop the result and stop listening.
      syncedDoc.current = null
      pendingScroll.current = null
      highlight.update([], -1)
      setFlat(prev => (prev.items.length || prev.partial ? { items: [], partial: false } : prev))
      return
    }
    let timer: number | undefined
    let lastSelection: unknown
    const read = () => {
      timer = undefined
      const view = editor.getView()
      // Showing or hiding the breadcrumb row mid-drag moves text under the pointer.
      if (view?.contentDOM.matches(':active')) {
        schedule()
        return
      }
      const result = view?.state.field(documentOutline, false)
      if (!view || !result) return
      if (result.status !== ProjectionStatus.Complete) {
        // Pending/Partial items may still be the previous document's headings
        // (getUpdatedProjection returns previousResult.items on timeout). Keep
        // the last valid sections, highlight and pending scroll until parsing
        // finishes, then retry actively instead of waiting for another edit.
        setFlat(prev => prev.partial || (!prev.items.length && result.status === ProjectionStatus.Pending)
          ? prev
          : { ...prev, partial: true })
        schedule()
        return
      }
      // ColTex: \newcommand{\method}{…} shows its text in titles, as in the visual editor.
      let macros = macroCache.get(view.state.doc)
      if (!macros) macroCache.set(view.state.doc, (macros = textMacrosIn(view.state.doc.toString())))
      const items = result.items.map(item => ({ level: item.level, title: expandTextMacros(item.title, macros), line: item.line }))
      setFlat(prev =>
        sameOutline(prev.items, items) && !prev.partial
          ? prev
          : { items, partial: false },
      )
      // Sections and the cursor/scroll line must update in one store update.
      // A scroll event that arrived while the document was ahead of the
      // outline (for example the editor auto-scrolling after a multi-line
      // paste) is held by the next span check; apply it only if it still
      // belongs to this document. Otherwise a stale line over old heading
      // positions flashed the wrong section and its scrollIntoView pulled a
      // manually scrolled outline back to the current section.
      const nextDoc = view.state.doc
      const docChanged = nextDoc !== syncedDoc.current
      const pending = pendingScroll.current
      pendingScroll.current = null
      const scrollLine = pending?.doc === nextDoc ? pending.line : null
      const selectionChanged = view.state.selection !== lastSelection
      if (selectionChanged) lastSelection = view.state.selection
      const line = selectionChanged || (docChanged && scrollLine === null)
        ? nextDoc.lineAt(view.state.selection.main.head).number
        : scrollLine ?? highlight.getLine()
      syncedDoc.current = nextDoc
      highlight.update(items, line)
    }
    // The initial read, editor notifications and parse retries share one
    // cancellable timer. Incomplete projections schedule their own next read.
    const schedule = () => {
      if (timer === undefined) timer = window.setTimeout(read, 100)
    }
    const unsubscribe = editor.subscribe(schedule)
    // Scrolling: the line in the middle of the view (as Overleaf does).
    const view = editor.getView()
    const onScroll = () => {
      const v = editor.getView()
      if (!v || v.contentDOM.matches(':active')) return
      const middle = v.lineBlockAtHeight(v.scrollDOM.scrollTop + v.scrollDOM.clientHeight / 2)
      const line = v.state.doc.lineAt(middle.from).number
      if (syncedDoc.current !== v.state.doc) {
        // The headings still belong to the previous document; publishing this
        // line now would compare new positions against old section lines.
        pendingScroll.current = { doc: v.state.doc, line }
        schedule()
        return
      }
      highlight.setLine(line)
    }
    view?.scrollDOM.addEventListener('scroll', onScroll, { passive: true })
    schedule()
    return () => {
      unsubscribe()
      view?.scrollDOM.removeEventListener('scroll', onScroll)
      window.clearTimeout(timer)
    }
  }, [editor, enabled, highlight])

  const nested = useMemo(() => nestOutline(flat.items), [flat.items])
  return { outline: nested, partial: flat.partial, highlight, jumpToLine: enabled && editor && !flat.partial ? jumpToLine : undefined }
}

export type EditorOutlineState = ReturnType<typeof useEditorOutline>

/** Subscribe a small component (breadcrumbs/outline content) to the highlighted section. */
export function useOutlineHighlight(state: EditorOutlineState) {
  return useSyncExternalStore(state.highlight.subscribe, state.highlight.getSnapshot)
}

export function OutlinePane({ isTexFile, outlineState, expanded, onToggle }: {
  isTexFile: boolean
  outlineState: EditorOutlineState
  expanded: boolean
  onToggle: () => void
}) {
  const { partial } = outlineState
  const isOpen = isTexFile && expanded
  const [height, setHeight] = useState(savedHeight)
  const drag = useRef<{ y: number; start: number } | null>(null)
  const pane = useRef<HTMLDivElement>(null)
  const resize = (h?: number) => {
    const next = h === undefined ? undefined : Math.max(76, Math.min(Math.round(h), (pane.current?.parentElement?.clientHeight ?? 0) - 112))
    setHeight(next)
    try {
      if (next === undefined) localStorage.removeItem(HEIGHT_KEY)
      else localStorage.setItem(HEIGHT_KEY, String(next))
    } catch {}
  }

  return (
    <div ref={pane} className={cn('relative flex shrink-0 flex-col border-t', isOpen && (height ? 'max-h-[max(40px,calc(100%-7rem))]' : 'max-h-[45%]'))}
      style={{ height: isOpen ? height : undefined }}>
      {isOpen && (
        <div role="separator" tabIndex={0} aria-label={t('File outline')} aria-orientation="horizontal"
          className="group absolute inset-x-0 -top-1.5 z-10 flex h-3 cursor-row-resize touch-none items-center justify-center outline-none before:absolute before:inset-x-0 before:h-0.5 hover:before:bg-primary/60 focus-visible:before:bg-primary"
          onPointerDown={e => {
            if (e.button !== 0 || !pane.current) return
            e.preventDefault()
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { start: pane.current.offsetHeight, y: e.clientY }
          }}
          onPointerMove={e => {
            if (drag.current && e.currentTarget.hasPointerCapture(e.pointerId)) {
              const h = drag.current.start + drag.current.y - e.clientY
              setHeight(Math.max(76, h))
            }
          }}
          onPointerUp={e => {
            if (drag.current && drag.current.y !== e.clientY) resize(drag.current.start + drag.current.y - e.clientY)
            drag.current = null
          }}
          onLostPointerCapture={() => { drag.current = null }}
          onDoubleClick={() => resize()}
          onKeyDown={e => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
            e.preventDefault()
            resize((pane.current?.offsetHeight ?? 0) + (e.key === 'ArrowUp' ? 24 : -24))
          }}>
          <span className="z-10 h-1 w-8 rounded-full bg-muted-foreground/30 group-hover:bg-primary group-focus-visible:bg-primary" />
        </div>
      )}
      <button
        type="button"
        className="flex h-10 shrink-0 items-center gap-1.5 px-3 text-sm font-semibold whitespace-nowrap text-sidebar-foreground disabled:opacity-50"
        disabled={!isTexFile}
        onClick={onToggle}
        aria-label={expanded ? t('Hide file outline') : t('Show file outline')}
      >
        {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        {t('File outline')}
        {partial && isOpen && (
          <span className="ml-auto text-xs font-normal text-amber-600 dark:text-amber-400" title={t('The outline may be incomplete while the file is still being read.')}>
            {t('Partial')}
          </span>
        )}
      </button>
      {isOpen && <OutlineContent outlineState={outlineState} />}
    </div>
  )
}

/** Only mounted while the outline is open, so collapsed scrolling adds no subscriber. */
function OutlineContent({ outlineState }: { outlineState: EditorOutlineState }) {
  const { outline, jumpToLine } = outlineState
  const highlightedLine = useOutlineHighlight(outlineState)
  return (
    <div className="quiet-scrollbar min-h-0 overflow-y-auto overscroll-contain px-1.5 pb-1">
      {outline.length ? (
        <OutlineList
          outline={outline}
          jumpToLine={jumpToLine}
          isRoot
          highlightedLine={highlightedLine}
          containsHighlightedLine
        />
      ) : (
        <p className="px-3 py-1 text-xs text-muted-foreground">{t('No sections or subsections in this file')}</p>
      )}
    </div>
  )
}

const OutlineList = memo(function OutlineList({
  outline,
  jumpToLine,
  isRoot,
  highlightedLine,
  containsHighlightedLine,
}: {
  outline: Outline[]
  jumpToLine: EditorOutlineState['jumpToLine']
  isRoot?: boolean
  highlightedLine?: number | null
  containsHighlightedLine?: boolean
}) {
  return (
    <ul className={cn(!isRoot && 'ml-3 border-l border-border/70 pl-1')} role={isRoot ? 'tree' : 'group'}>
      {outline.map((outlineItem, idx) => {
        const matchesHighlightedLine = containsHighlightedLine && highlightedLine === outlineItem.line
        const itemContainsHighlightedLine =
          highlightedLine !== undefined &&
          highlightedLine !== null &&
          containsHighlightedLine &&
          getChildrenLines(outlineItem.children).includes(highlightedLine)

        // highlightedLine is only provided to the item if the item matches or
        // contains the highlighted line, so the other items can be memoized.
        return (
          <OutlineItem
            key={`${outlineItem.level}-${idx}`}
            outlineItem={outlineItem}
            jumpToLine={jumpToLine}
            highlightedLine={matchesHighlightedLine || itemContainsHighlightedLine ? highlightedLine : null}
            matchesHighlightedLine={matchesHighlightedLine}
            containsHighlightedLine={itemContainsHighlightedLine}
          />
        )
      })}
    </ul>
  )
})

const OutlineItem = memo(function OutlineItem({
  outlineItem,
  jumpToLine,
  highlightedLine,
  matchesHighlightedLine,
  containsHighlightedLine,
}: {
  outlineItem: Outline
  jumpToLine: EditorOutlineState['jumpToLine']
  highlightedLine?: number | null
  matchesHighlightedLine?: boolean
  containsHighlightedLine?: boolean
}) {
  const [expanded, setExpanded] = useState(true)
  const titleElementRef = useRef<HTMLButtonElement>(null)
  const isHighlightedRef = useRef<boolean>(false)

  const hasHighlightedChild = !expanded && containsHighlightedLine
  const isHighlighted = matchesHighlightedLine || hasHighlightedChild

  useEffect(() => {
    const wasHighlighted = isHighlightedRef.current
    isHighlightedRef.current = !!isHighlighted
    if (!wasHighlighted && isHighlighted && titleElementRef.current) {
      titleElementRef.current.scrollIntoView({ block: 'nearest' })
    }
  }, [isHighlighted])

  // don't set the aria-expanded attribute when there are no children
  const ariaExpandedValue = outlineItem.children ? expanded : undefined

  return (
    <li
      aria-expanded={ariaExpandedValue}
      role="treeitem"
      aria-current={isHighlighted}
      aria-label={outlineItem.title}
      translate="no"
    >
      <div className="flex items-center">
        {outlineItem.children ? (
          <button
            type="button"
            className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground hover:bg-sidebar-accent"
            onClick={() => setExpanded(value => !value)}
            aria-label={expanded ? t('Collapse') : t('Expand')}
          >
            {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          </button>
        ) : (
          <span className="w-5 shrink-0" />
        )}
        <button
          type="button"
          ref={titleElementRef}
          disabled={!jumpToLine}
          className={cn(
            'min-w-0 flex-1 truncate rounded-md px-2 py-1 text-left text-sm enabled:hover:bg-sidebar-accent disabled:cursor-wait',
            isHighlighted && 'bg-sidebar-accent font-medium text-sidebar-accent-foreground',
          )}
          title={outlineItem.title}
          onClick={() => jumpToLine?.(outlineItem.line)}
        >
          {outlineItem.title}
        </button>
      </div>
      {expanded && outlineItem.children ? (
        <OutlineList
          outline={outlineItem.children}
          jumpToLine={jumpToLine}
          isRoot={false}
          highlightedLine={containsHighlightedLine ? highlightedLine : null}
          containsHighlightedLine={containsHighlightedLine}
        />
      ) : null}
    </li>
  )
})
