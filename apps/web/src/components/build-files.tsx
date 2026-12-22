import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronUp, Copy, Download, FileArchive, FileOutput, Search, X } from 'lucide-react'
import { EditorState } from '@codemirror/state'
import { drawSelection, EditorView, lineNumbers } from '@codemirror/view'
import { toast } from 'sonner'
import { BUILD_FILES_ZIP, TEXT_OUTPUT, type CompileResult } from '@coltex/shared'
import { api } from '../lib/api.ts'
import { BuildText, findBuildText, PREVIEW_CHUNK } from '../lib/build-text.ts'
import { copyText } from '../lib/clipboard.ts'
import { formatBytes } from '../lib/format.ts'
import { t } from '../lib/i18n.ts'
import { Button } from './ui/button.tsx'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from './ui/dialog.tsx'
import { Input } from './ui/input.tsx'

/** Open the current build's bibliography without leaving the citation picker. */
export function BibliographyOutput({ projectId, buildId }: { projectId: string; buildId: string }) {
  const url = api.buildUrl(projectId, buildId, TEXT_OUTPUT.bbl)
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-7 font-mono text-xs"><FileOutput />{TEXT_OUTPUT.bbl}</Button>
      </DialogTrigger>
      <DialogContent className="flex h-[min(75dvh,40rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl" aria-describedby={undefined}
        onEscapeKeyDown={event => {
          if (event.target instanceof HTMLInputElement && event.target.type === 'search') event.preventDefault()
        }}>
        <DialogTitle className="border-b p-4 text-sm">{t('Build files')}</DialogTitle>
        <Preview key={url} name={TEXT_OUTPUT.bbl} url={url} />
      </DialogContent>
    </Dialog>
  )
}

function bibliographyHint(text: string) {
  const command = '\\bibliography{…}'
  if (/^%[ \t]*\$[ \t]*biblatex auxiliary file|^[ \t]*\\refsection\{/m.test(text)) {
    return t('This is biblatex data. Do not paste it in place of {command}.', { command })
  }
  if (/^[ \t]*\\begin\{thebibliography\}/m.test(text) && /^[ \t]*\\end\{thebibliography\}/m.test(text)) {
    return t('In a copy of your manuscript, replace {command} with this bibliography.', { command })
  }
}

export function BuildFiles({ result, projectId, target }: {
  result: CompileResult; projectId: string; target?: { name: string; line: number }
}) {
  const files = Object.values(TEXT_OUTPUT).filter(name => result.outputFiles.includes(name))
  const [selected, setSelected] = useState(target?.name)
  const name = files.find(file => file === selected) ?? files[0]
  if (!name) return null
  const url = api.buildUrl(projectId, result.buildId, name)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b bg-muted/40 p-1">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:thin]" onWheel={e => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY
        }}>
          {files.map(file => (
            <Button key={file} size="sm" variant={file === name ? 'secondary' : 'ghost'} aria-pressed={file === name}
              className="h-7 shrink-0 px-2 font-mono text-xs" title={file} aria-label={file}
              onClick={e => {
                setSelected(file)
                e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
              }}>
              {files.length > 4 ? file.slice(file.lastIndexOf('.')) : file}
            </Button>
          ))}
        </div>
        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" asChild>
          <a href={api.buildUrl(projectId, result.buildId, BUILD_FILES_ZIP)} download={BUILD_FILES_ZIP}
            title={t('Download all (.zip)')} aria-label={t('Download all (.zip)')}><FileArchive />ZIP</a>
        </Button>
      </div>
      {/* Never leave the previous file's contents on screen during a fetch or auto-compile. */}
      <Preview key={url} name={name} url={url} line={target?.name === name ? target.line : undefined} />
    </div>
  )
}

function formatProgress(offset: number, size?: number) {
  const loaded = formatBytes(offset)
  if (size === undefined) return `${loaded} / …`
  const total = formatBytes(size)
  // Rounded sizes can look complete with a few bytes still to come.
  return loaded === total ? `${Math.floor(100 * offset / size)}% · ${total}` : `${loaded} / ${total}`
}

export function Preview({ name, url, line }: { name: string; url: string; line?: number }) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const reader = useRef<BuildText | null>(null)
  const request = useRef<AbortController | null>(null)
  const [progress, setProgress] = useState<{ offset: number; size?: number }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [hint, setHint] = useState<string>()
  const [copied, setCopied] = useState(false)
  const [finding, setFinding] = useState(false)
  const [missing, setMissing] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const partial = progress && progress.offset !== progress.size

  const load = useCallback(async (mode: 'next' | 'full' | 'copy' | 'jump') => {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    const file = reader.current!
    setBusy(true)
    setError(undefined)
    try {
      // A log link may point beyond the first chunk. Stop at the requested
      // line and leave the rest of the file behind the usual explicit controls.
      do {
        for await (const part of file.read(url, mode === 'full' || mode === 'copy', signal)) {
          if (signal.aborted) return
          const editor = view.current!
          editor.dispatch({ changes: { from: editor.state.doc.length, insert: part } })
          setProgress({ offset: file.offset, size: file.size })
          setMissing(false)
          if (file.complete && name === TEXT_OUTPUT.bbl) setHint(bibliographyHint(file.text))
        }
        if (signal.aborted || mode !== 'jump' || !line) break
        const editor = view.current!
        if (editor.state.doc.lines > line || file.complete) {
          if (editor.state.doc.lines >= line) {
            const { from, to } = editor.state.doc.line(line)
            editor.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from, { y: 'center' }) })
          }
          break
        }
      } while (!file.complete)
      if (mode === 'copy' && !signal.aborted) {
        const ok = await copyText(file.text)
        if (signal.aborted) return
        if (ok) setCopied(true)
        else toast.error('Could not copy the file')
      }
    } catch (err) {
      if (!signal.aborted) setError((err as Error).message)
    } finally {
      if (request.current === controller) {
        request.current = null
        setBusy(false)
      }
    }
  }, [url, name, line])

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      extensions: [
        EditorState.readOnly.of(true), EditorView.editable.of(false),
        EditorView.contentAttributes.of({ tabindex: '0', 'aria-label': name, 'aria-readonly': 'true' }),
        lineNumbers(), EditorView.lineWrapping, drawSelection(),
        EditorView.theme({
          '&': { fontSize: '12px', height: '100%' },
          '.cm-gutters': { background: 'var(--muted)', color: 'var(--muted-foreground)', borderRightColor: 'var(--border)' },
          '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: 'color-mix(in oklab, var(--primary) 28%, transparent)' },
          '.cm-line': { padding: '0 8px' },
        }),
      ],
    })
    view.current = editor
    reader.current = new BuildText()
    void load(line ? 'jump' : 'next')
    return () => {
      request.current?.abort()
      request.current = null
      editor.destroy()
      view.current = null
    }
  }, [name, load, line])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1600)
    return () => window.clearTimeout(timer)
  }, [copied])

  function openFind() {
    setFinding(true)
    input.current?.focus()
    input.current?.select()
  }
  function closeFind() {
    setFinding(false)
    setMissing(false)
    view.current?.focus()
  }
  function find(previous: boolean) {
    const editor = view.current
    const value = input.current?.value
    if (!editor || !value) return
    const match = findBuildText(editor.state, value, previous)
    setMissing(!match)
    if (match) editor.dispatch({ selection: match, scrollIntoView: true })
  }
  const copyLabel = copied ? t('Copied') : partial ? t('Copy all') : t('Copy')
  const findLabel = partial ? t('Find in loaded text') : t('Find')
  return (
    <div className="@container/build flex min-h-0 min-w-0 flex-1 flex-col" onKeyDown={e => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        e.stopPropagation()
        openFind()
      }
      if (finding && e.key === 'Escape' && !e.nativeEvent.isComposing) {
        e.stopPropagation()
        closeFind()
      }
    }}>
      <div className="flex h-10 shrink-0 items-center gap-1 border-b px-2">
        {finding ? (
          <>
            <Input ref={input} autoFocus type="search" className="h-7 flex-1 text-xs md:text-xs" aria-label={findLabel}
              placeholder={findLabel} onChange={() => setMissing(false)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); find(e.shiftKey) }
              }} />
            {missing && <span role="status" className="max-w-24 truncate text-xs text-muted-foreground">{t('No results')}</span>}
            <Button variant="ghost" size="icon-sm" aria-label={t('Previous match')} title={t('Previous match')} onClick={() => find(true)}><ChevronUp /></Button>
            <Button variant="ghost" size="icon-sm" aria-label={t('Next match')} title={t('Next match')} onClick={() => find(false)}><ChevronDown /></Button>
            <Button variant="ghost" size="icon-sm" aria-label={t('Close')} onClick={closeFind}><X /></Button>
          </>
        ) : (
          <>
            <span className="mr-auto truncate font-mono text-xs">{name}</span>
            {!partial && progress?.size !== undefined && <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(progress.size)}</span>}
            <Button variant="ghost" size="icon-sm" aria-label={findLabel} title={findLabel} onClick={openFind}><Search /></Button>
            <Button variant="ghost" size="sm" className="h-7 px-1.5 text-xs" disabled={busy || !progress?.offset}
              title={copyLabel} aria-label={copyLabel} onClick={() => void load('copy')} aria-live="polite">
              {copied ? <Check /> : <Copy />}<span className="hidden @[24rem]/build:inline">{copyLabel}</span>
            </Button>
            <Button variant="outline" size="sm" className="h-7 px-2 text-xs" asChild>
              <a href={url} download={name} aria-label={t('Download')} title={t('Download')}><Download /><span className="hidden @[19rem]/build:inline">{t('Download')}</span></a>
            </Button>
          </>
        )}
      </div>
      {partial && (
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-b bg-muted/40 px-2 py-1">
          <span className="mr-auto text-xs tabular-nums text-muted-foreground">
            {formatProgress(progress.offset, progress.size)}
          </span>
          {busy ? (
            <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => request.current?.abort()}>{t('Cancel')}</Button>
          ) : (
            <>
              {(progress.size === undefined || progress.size - progress.offset > PREVIEW_CHUNK) &&
                <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => void load('next')}>{t('Load more')}</Button>}
              <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => void load('full')}>{t('Load full file')}</Button>
            </>
          )}
        </div>
      )}
      {hint && <p className="max-h-[30%] shrink-0 overflow-auto bg-muted/50 px-3 py-2 text-xs text-muted-foreground wrap-anywhere">{hint}</p>}
      {error && (
        <div role="alert" className="flex items-center justify-between gap-2 px-3 py-1 text-xs text-destructive">
          {error}<Button variant="ghost" size="sm" onClick={() => void load('next')}>{t('Try again')}</Button>
        </div>
      )}
      {busy && !progress && <div role="status" className="px-3 py-2 text-xs text-muted-foreground">{t('Loading…')}</div>}
      <div ref={host} className="min-h-0 flex-1 overflow-hidden" />
    </div>
  )
}
