import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { File, FileText, Search, X, type LucideIcon } from 'lucide-react'
import { defaultFilter } from 'cmdk'
import { formatKeys } from '../lib/platform.ts'
import { quickOpenQuery } from '../lib/quick-open.ts'
import type { FileEntry } from '@coltex/shared'
import type { Tabs } from '../lib/file-tabs.ts'
import { t } from '../lib/i18n.ts'
import { cn } from '../lib/utils.ts'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from './ui/command.tsx'
import { Dialog, DialogContent, DialogTitle } from './ui/dialog.tsx'

const tabType = 'application/x-coltex-tab'
const PAGE_SIZE = 60
const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1)

export type EditorCommand = {
  label: string
  icon: LucideIcon
  shortcut?: string
  run: () => void
}

type Props = {
  commands: EditorCommand[]
  historyOpen: boolean
  tabs: Tabs
  active?: string
  files: FileEntry[]
  visible: boolean
  onOpen: (path: string, binary: boolean, line?: number) => void
  onClose: (path: string) => void
  onMove: (from: string, to: string) => void
}

export function FileTabs({ tabs, active, files, visible, onOpen, onClose, onMove, commands, historyOpen }: Props) {
  const [picker, setPicker] = useState<'' | '>'>()
  const chosen = useRef(false)
  const field = useRef<HTMLInputElement>(null)
  const selected = useRef<HTMLButtonElement>(null)
  const [drop, setDrop] = useState<string>()
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active, visible, tabs.open])
  useEffect(() => {
    if (historyOpen) return
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return
      const key = e.key.toLowerCase()
      if ((key !== 'p' && key !== 'k') || document.querySelector('[role="dialog"],[role="alertdialog"]')) return
      e.preventDefault()
      setPicker(key === 'k' ? '>' : '')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [historyOpen])
  const names = new Set<string>()
  const duplicates = new Set<string>()
  for (const tab of tabs.open) {
    const name = basename(tab.path)
    if (names.has(name)) duplicates.add(name)
    names.add(name)
  }
  const choose = (action: () => void) => {
    chosen.current = true
    setPicker(undefined)
    action()
  }
  return (
    <div className="flex h-panel-tabs shrink-0 items-stretch border-b bg-sidebar text-xs">
      <div className="flex min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]" onWheel={e => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY
      }}>
        {tabs.open.map(({ path, docId }) => (
          <div key={docId ?? path} draggable onDragStart={e => {
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData(tabType, path)
          }} onDragOver={e => {
            if (!e.dataTransfer.types.includes(tabType)) return
            e.preventDefault()
            setDrop(path)
          }} onDragEnd={() => setDrop(undefined)} onDrop={e => {
            if (!e.dataTransfer.types.includes(tabType)) return
            e.preventDefault()
            onMove(e.dataTransfer.getData(tabType), path)
            setDrop(undefined)
          }} onAuxClick={e => { if (e.button === 1) onClose(path) }}
            className={cn('group flex max-w-[min(22rem,100%)] shrink-0 items-center gap-1 border-r border-border/60 px-2 text-muted-foreground hover:bg-accent',
              path === active && 'bg-card font-semibold text-accent-foreground shadow-[inset_0_-2px_var(--primary)]', drop === path && 'bg-accent ring-1 ring-inset ring-primary')}>
            <button type="button" ref={path === active ? selected : undefined} className="h-full truncate px-1" title={path} aria-pressed={path === active}
              onClick={() => onOpen(path, !docId)}>{duplicates.has(basename(path)) ? path : basename(path)}</button>
            <button type="button" className={cn('rounded p-1 hover:bg-muted-foreground/15', path !== active && 'pointer-fine:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100')}
              aria-label={`${t('Close')} ${path}`} onClick={() => onClose(path)}><X className="size-3.5" /></button>
          </div>
        ))}
      </div>
      <button type="button" className="grid w-8 shrink-0 place-items-center border-l text-muted-foreground hover:bg-accent" aria-label={t('Open file')}
        title={`${t('Open file')} (${formatKeys('Mod-p')})`} onClick={() => setPicker('')}><Search className="size-4" /></button>
      <Dialog open={picker !== undefined} onOpenChange={open => { if (!open) setPicker(undefined) }}>
        <DialogContent className="overflow-hidden p-0 sm:max-w-lg" aria-describedby={undefined} showCloseButton={false}
          onOpenAutoFocus={event => {
            // Preserve the command prefix when typing the first letter.
            event.preventDefault()
            field.current?.focus()
            const end = field.current?.value.length ?? 0
            field.current?.setSelectionRange(end, end)
          }}
          onCloseAutoFocus={event => {
            // Do not pull focus away from the destination after a jump or a command.
            if (chosen.current) event.preventDefault()
            chosen.current = false
          }}>
          <QuickOpen initial={picker ?? ''} field={field} files={files} tabs={tabs} active={active}
            commands={commands} onOpen={onOpen} choose={choose} />
        </DialogContent>
      </Dialog>
    </div>
  )
}

type PickerProps = Pick<Props, 'files' | 'tabs' | 'active' | 'commands' | 'onOpen'> & {
  initial: string
  field: RefObject<HTMLInputElement | null>
  choose: (action: () => void) => void
}

function QuickOpen({ initial, field, files, tabs, active, commands, onOpen, choose }: PickerProps) {
  const [input, setInput] = useState(initial)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const search = (text: string) => {
    setInput(text)
    setLimit(PAGE_SIZE)
  }
  const paths = useMemo(() => new Set(files.map(file => file.path)), [files])
  const query = quickOpenQuery(input, paths)
  const palette = query.mode === 'commands'
  const line = palette ? undefined : query.line
  // cmdk normally mounts every option before filtering. Rank large projects
  // first so a match beyond the mounted page is still found on the first key.
  const candidates = useMemo(() => {
    if (palette) return []
    const allowed = !line ? files : files.filter(f => !f.binary && (query.search || f.path === active))
    if (allowed.length <= PAGE_SIZE || !query.search) return allowed
    return allowed.map(file => ({ file, score: defaultFilter(file.path, query.search) }))
      .filter(item => item.score > 0).sort((a, b) => b.score - a.score).map(item => item.file)
  }, [files, active, palette, line, query.search])
  const recent = tabs.recent.slice(0, 10).map(t => t.path)
  const visible = candidates.slice(0, limit)
  const more = limit < candidates.length
  const title = palette ? t('Command palette') : t('Open file')
  const setMode = (prefix: string) => {
    search(prefix)
    field.current?.focus()
  }
  const item = (file: FileEntry) => {
    return (
      <CommandItem key={file.path} value={file.path} onSelect={() => choose(() => onOpen(file.path, file.binary, line))}>
        {file.binary ? <File /> : <FileText />}
        <span className="truncate">{file.path}</span>
        {line && <CommandShortcut>{t('Line {line}', { line })}</CommandShortcut>}
      </CommandItem>
    )
  }
  return (
    <>
      <DialogTitle className="sr-only">{title}</DialogTitle>
      <Command label={title} onKeyDownCapture={e => {
        if (e.nativeEvent.isComposing || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return
        const key = e.key.toLowerCase()
        if (key !== 'k' && key !== 'p') return
        e.preventDefault()
        e.stopPropagation()
        setMode(key === 'k' ? '>' : '')
      }} filter={(value, raw) => {
        const { search } = quickOpenQuery(raw, paths)
        return search ? defaultFilter(value, search) : 1
      }}>
        <CommandInput ref={field} value={input} onValueChange={search} placeholder={t('Search files')} />
        <CommandList className="max-h-[min(22rem,48dvh)]" onScroll={event => {
          const el = event.currentTarget
          if (more && el.scrollHeight - el.scrollTop - el.clientHeight < 120) setLimit(limit + PAGE_SIZE)
        }}>
          <CommandEmpty>
            {input === ':' ? <span className="font-mono">{active}:42</span> : palette ? t('No results') : t('No files found.')}
          </CommandEmpty>
          {palette ? (
            <CommandGroup heading={title}>
              {commands.map(({ label, icon: Icon, shortcut, run }) => (
                <CommandItem key={label} value={label} onSelect={() => choose(run)}>
                  <Icon /><span className="truncate">{label}</span>
                  {shortcut && <CommandShortcut>{shortcut}</CommandShortcut>}
                </CommandItem>
              ))}
            </CommandGroup>
          ) : (
            <>
              <CommandGroup heading={t('Recent')}>{recent.map(path => candidates.find(f => f.path === path)).map(file => file && item(file))}</CommandGroup>
              <CommandGroup heading={t('Files')}>{visible.filter(f => !recent.includes(f.path)).map(item)}</CommandGroup>
            </>
          )}
        </CommandList>
        <div className="flex flex-wrap gap-1 border-t px-1 pt-1 text-xs text-muted-foreground">
          <button type="button" className="rounded px-2 py-1 hover:bg-muted" onClick={() => setMode(palette ? '' : '>')}>
            {palette ? t('Open file') : t('Command palette')} <kbd className="ml-1">{formatKeys(palette ? 'Mod-p' : 'Mod-k')}</kbd>
          </button>
          {active && files.some(f => f.path === active && !f.binary) && (
            <button type="button" className="rounded px-2 py-1 hover:bg-muted" onClick={() => setMode(':')}>
              {t('Go to line')} <kbd className="ml-1">:42</kbd>
            </button>
          )}
        </div>
      </Command>
    </>
  )
}
