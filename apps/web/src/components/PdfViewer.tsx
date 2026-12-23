import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import * as pdfjs from 'pdfjs-dist'
import { EventBus, LinkTarget, PDFFindController, PDFLinkService, PDFViewer, SpreadMode } from 'pdfjs-dist/web/pdf_viewer.mjs'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import 'pdfjs-dist/web/pdf_viewer.css'
import { ScrollArea } from 'radix-ui'
import { FileText, FileWarning, Bot } from 'lucide-react'
import type { AiPdfSelection, PdfPosition } from '@coltex/shared'
import { t } from '../lib/i18n.ts'
import { PdfControls } from './pdf-controls.tsx'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const HIGHLIGHT_MS = 2500

/**
 * The parts of pdf.js's PDFPageView we rely on. `PDFViewer.getPageView` is
 * typed `any` upstream; naming the shape here surfaces API drift at typecheck.
 */
type PageView = {
  div: HTMLDivElement
  pdfPage?: { view: number[] }
  viewport: pdfjs.PageViewport
}

function pageViewOf(viewer: PDFViewer, pageNumber: number): PageView | undefined {
  return viewer.getPageView(pageNumber - 1) as PageView | undefined
}

export type PdfViewerHandle = {
  /** Scroll to and briefly highlight SyncTeX boxes. */
  showPositions: (positions: PdfPosition[]) => void
}

type Props = {
  url?: string
  onAskAi?: (selection: AiPdfSelection) => void
  /** A compile is running: show progress over the current PDF. */
  compiling?: boolean
  /** Double-click on the PDF: page (1-based) and point in big points from the page's top-left. */
  onSyncToCode?: (pos: { page: number; h: number; v: number }) => void
}

export const PdfViewer = forwardRef<PdfViewerHandle, Props>(function PdfViewer({ url, compiling, onSyncToCode, onAskAi }, ref) {
  const container = useRef<HTMLDivElement>(null)
  const pages = useRef<HTMLDivElement>(null)
  const viewer = useRef<PDFViewer>(null)
  const links = useRef<PDFLinkService>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [documentId, setDocumentId] = useState(0)
  const [quote, setQuote] = useState<AiPdfSelection>()
  const enabled = !!onAskAi
  useEffect(() => {
    setQuote(undefined)
    if (!enabled) return
    const page = (node: Node) => {
      const element = node instanceof Element ? node : node.parentElement
      return Number(element?.closest<HTMLElement>('.page[data-page-number]')?.dataset.pageNumber)
    }
    const read = () => {
      const selection = window.getSelection()
      if (!selection?.rangeCount || selection.isCollapsed) return setQuote(undefined)
      const range = selection.getRangeAt(0)
      if (!container.current?.contains(range.commonAncestorContainer)) return setQuote(undefined)
      const fromPage = page(range.startContainer)
      const toPage = page(range.endContainer)
      const text = selection.toString().trim()
      setQuote(fromPage && toPage && text ? { fromPage, toPage, text } : undefined)
    }
    document.addEventListener('selectionchange', read)
    return () => document.removeEventListener('selectionchange', read)
  }, [enabled, documentId, url])
  const scale = useRef('page-width')
  const spread = useRef<number>(SpreadMode.NONE)
  const loadingTask = useRef<pdfjs.PDFDocumentLoadingTask>(null)
  const onSync = useRef(onSyncToCode)
  onSync.current = onSyncToCode

  useEffect(() => {
    const eventBus = new EventBus()
    // Links in the PDF: hyperref's citations, \ref and the contents jump within it; web addresses open in a new tab.
    const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK, externalLinkRel: 'noopener noreferrer nofollow' })
    const v = new PDFViewer({
      container: container.current!,
      viewer: pages.current!,
      eventBus,
      linkService,
      findController: new PDFFindController({ eventBus, linkService }),
    })
    linkService.setViewer(v)
    links.current = linkService
    eventBus.on('pagesinit', () => {
      if (v.pagesCount > 1) v.spreadMode = spread.current
      v.currentScaleValue = scale.current
      setDocumentId(id => id + 1)
    })
    viewer.current = v
    // Fit the width whenever the pane changes size (window or panel resize).
    const resizeObserver = new ResizeObserver(([entry]) => {
      if (!entry?.contentRect.width || !entry.contentRect.height || !v.pagesCount) return
      const mode = v.currentScaleValue
      if (mode === 'page-width' || mode === 'page-fit') v.currentScaleValue = mode
    })
    resizeObserver.observe(container.current!)

    const onDoubleClick = (e: MouseEvent) => {
      const pageEl = (e.target as HTMLElement).closest<HTMLElement>('.page')
      const pageNumber = Number(pageEl?.dataset.pageNumber)
      if (!pageEl || !pageNumber) return
      const pageView = pageViewOf(v, pageNumber)
      if (!pageView?.pdfPage) return
      // Position inside the page's content box (the page has a border).
      const rect = pageEl.getBoundingClientRect()
      const x = e.clientX - rect.left - pageEl.clientLeft
      const y = e.clientY - rect.top - pageEl.clientTop
      const [pdfX, pdfY] = pageView.viewport.convertToPdfPoint(x, y) as number[]
      const pageHeight = pageView.pdfPage.view[3]!
      onSync.current?.({ page: pageNumber, h: pdfX!, v: pageHeight - pdfY! })
    }
    container.current!.addEventListener('dblclick', onDoubleClick)
    const el = container.current!
    return () => {
      resizeObserver.disconnect()
      el.removeEventListener('dblclick', onDoubleClick)
      v.setDocument(null)
      void loadingTask.current?.destroy()
    }
  }, [])

  useEffect(() => {
    const v = viewer.current
    setFailed(null)
    if (!v || !url) return
    let cancelled = false
    const task = pdfjs.getDocument({
      url,
      // Needed for CJK and other non-embedded encodings; served by the Vite plugin / server.
      cMapUrl: '/pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: '/pdfjs/standard_fonts/',
      wasmUrl: '/pdfjs/wasm/',
      iccUrl: '/pdfjs/iccs/',
    })
    task.promise.then(
      doc => {
        if (cancelled) return
        const previous = loadingTask.current
        // Read as late as possible: the author may still be scrolling while the PDF loads.
        const scroller = container.current!
        const { scrollTop, scrollLeft } = scroller
        const page = v.currentPageNumber
        if (v.currentScaleValue) scale.current = v.currentScaleValue
        if (v.pagesCount > 1) spread.current = v.spreadMode
        loadingTask.current = task
        v.setDocument(doc)
        links.current?.setDocument(doc, null)
        v.eventBus.on(
          'pagesloaded',
          () => {
            if (cancelled || v.pdfDocument !== doc) return
            // The offset alone cannot identify a page when several fit in the pane.
            if (page > 1) v.currentPageNumber = Math.min(page, v.pagesCount)
            scroller.scrollTo(scrollLeft, scrollTop)
          },
          { once: true },
        )
        void previous?.destroy()
      },
      // Not a PDF pdf.js can read (a broken or misnamed file): say so instead of a blank pane.
      err => {
        if (cancelled) return
        console.error('Failed to load PDF', err)
        setFailed((err as Error).message || String(err))
      },
    )
    return () => {
      cancelled = true
      if (loadingTask.current !== task) void task.destroy()
    }
  }, [url])

  useImperativeHandle(ref, () => ({
    showPositions(positions) {
      const v = viewer.current
      const scroller = container.current
      if (!v || !scroller || positions.length === 0) return
      let first: HTMLElement | undefined
      for (const p of positions) {
        const pageView = pageViewOf(v, p.page)
        if (!pageView?.pdfPage) continue
        const pageHeight = pageView.pdfPage.view[3]!
        // SyncTeX boxes extend `height` above the baseline at v; PDF space has its origin bottom-left.
        const [x1, y1] = pageView.viewport.convertToViewportPoint(p.h, pageHeight - p.v + p.height) as number[]
        const [x2, y2] = pageView.viewport.convertToViewportPoint(p.h + p.width, pageHeight - p.v) as number[]
        const box = document.createElement('div')
        box.className = 'coltex-synctex-highlight'
        Object.assign(box.style, {
          left: `${Math.min(x1!, x2!)}px`,
          top: `${Math.min(y1!, y2!)}px`,
          width: `${Math.abs(x2! - x1!)}px`,
          height: `${Math.abs(y2! - y1!)}px`,
        })
        pageView.div.appendChild(box)
        setTimeout(() => box.remove(), HIGHLIGHT_MS)
        first ??= box
      }
      if (first) {
        // A zoomed spread may put the target on the other side of the viewport.
        const box = first.getBoundingClientRect()
        const pane = scroller.getBoundingClientRect()
        const top = scroller.scrollTop + box.top - pane.top - scroller.clientHeight / 3
        const left = box.left < pane.left || box.left >= pane.right
          ? scroller.scrollLeft + box.left - pane.left - scroller.clientWidth / 4 : scroller.scrollLeft
        scroller.scrollTo({ top, left, behavior: 'smooth' })
      }
    },
  }))

  return (
    <div className="absolute inset-0 flex flex-col">
      {url && !failed && documentId > 0 && viewer.current && <PdfControls viewer={viewer.current} documentId={documentId} />}
      <ScrollArea.Root type="auto" className="relative min-h-0 flex-1">
        <ScrollArea.Viewport ref={container} className="absolute inset-0 bg-muted">
          <div ref={pages} className="pdfViewer" />
        </ScrollArea.Viewport>
        {(['horizontal', 'vertical'] as const).map(orientation => (
          <ScrollArea.Scrollbar key={orientation} orientation={orientation}
            className="group z-10 flex touch-none p-1 select-none data-[orientation=horizontal]:h-3.5 data-[orientation=horizontal]:flex-col data-[orientation=vertical]:w-3.5">
            <ScrollArea.Thumb className="flex-1 cursor-grab rounded-full bg-muted-foreground/35 transition-colors group-hover:bg-muted-foreground/60 active:cursor-grabbing active:bg-muted-foreground/80" />
          </ScrollArea.Scrollbar>
        ))}
        <ScrollArea.Corner />
        {quote && onAskAi && (
          <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => {
            onAskAi(quote)
            window.getSelection()?.removeAllRanges()
          }} className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border bg-popover px-3 py-1.5 text-xs text-popover-foreground shadow-md hover:bg-accent">
            <Bot className="size-4" /> {t('Ask Agent')}
          </button>
        )}
        {(!url || failed) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-muted p-6 text-center text-sm text-muted-foreground">
            {failed ? <FileWarning className="size-8 text-amber-600 dark:text-amber-400" /> : <FileText className="size-8 text-primary/60" />}
            {failed ? `Can't display this PDF: ${failed}` : compiling ? t('Compiling…') : t('Compile to see the PDF')}
          </div>
        )}
        {compiling && (
          <div className="pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-primary/15">
            <div className="h-full w-1/3 animate-[coltex-progress_1.1s_ease-in-out_infinite] rounded-full bg-primary" />
          </div>
        )}
      </ScrollArea.Root>
    </div>
  )
})
