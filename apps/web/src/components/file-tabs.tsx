import { useEffect, useRef, useState } from 'react'
import { File, FileText, Search, X } from 'lucide-react'
import type { FileEntry } from '@coltex/shared'
import type { Tabs } from '../lib/file-tabs.ts'
import { t } from '../lib/i18n.ts'
import { cn } from '../lib/utils.ts'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from './ui/command.tsx'
import { Dialog, DialogContent, DialogTitle } from './ui/dialog.tsx'

const tabType = 'application/x-coltex-tab'
const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1)

type Props = {
  tabs: Tabs
  active?: string
  files: FileEntry[]
  visible: boolean
  onOpen: (path: string, binary: boolean) => void
  onClose: (path: string) => void
  onMove: (from: string, to: string) => void
}

export function FileTabs({ tabs, active, files, visible, onOpen, onClose, onMove }: Props) {
  const [picker, setPicker] = useState(false)
  const selected = useRef<HTMLButtonElement>(null)
  const [drop, setDrop] = useState<string>()
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active, visible, tabs.open])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'p' || document.querySelector('[aria-modal="true"]')) return
      e.preventDefault()
      setPicker(true)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const recent = tabs.recent.slice(0, 10).map(t => t.path)
  const names = new Set<string>()
  const duplicates = new Set<string>()
  for (const tab of tabs.open) {
    const name = basename(tab.path)
    if (names.has(name)) duplicates.add(name)
    names.add(name)
  }
  const item = (file: FileEntry) => (
    <CommandItem key={file.path} value={file.path} onSelect={() => { setPicker(false); onOpen(file.path, file.binary) }}>
      {file.binary ? <File /> : <FileText />}<span className="truncate">{file.path}</span>
    </CommandItem>
  )
  return (
    <div className="flex h-8 shrink-0 items-stretch border-b bg-sidebar text-xs">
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
            className={cn('group flex max-w-52 shrink-0 items-center gap-1 border-r px-1.5 text-muted-foreground hover:bg-accent',
              path === active && 'bg-card text-foreground shadow-[inset_0_-2px_var(--primary)]', drop === path && 'bg-accent ring-1 ring-inset ring-primary')}>
            <button type="button" ref={path === active ? selected : undefined} className="h-full truncate px-1" title={path} aria-pressed={path === active}
              onClick={() => onOpen(path, !docId)}>{duplicates.has(basename(path)) ? path : basename(path)}</button>
            <button type="button" className={cn('rounded p-1 hover:bg-muted-foreground/15', path !== active && 'pointer-fine:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100')}
              aria-label={`${t('Close')} ${path}`} onClick={() => onClose(path)}><X className="size-3.5" /></button>
          </div>
        ))}
      </div>
      <button type="button" className="grid w-8 shrink-0 place-items-center border-l text-muted-foreground hover:bg-accent" aria-label={t('Open file')}
        title={`${t('Open file')} (Ctrl / ⌘ P)`} onClick={() => setPicker(true)}><Search className="size-4" /></button>
      <Dialog open={picker} onOpenChange={setPicker}>
        <DialogContent className="overflow-hidden p-0" aria-describedby={undefined} showCloseButton={false}>
          <DialogTitle className="sr-only">{t('Open file')}</DialogTitle>
          <Command>
            <CommandInput placeholder={t('Search files')} />
            <CommandList>
              <CommandEmpty>{t('No files found.')}</CommandEmpty>
              <CommandGroup heading={t('Recent')}>{recent.map(path => files.find(f => f.path === path)).map(file => file && item(file))}</CommandGroup>
              <CommandGroup heading={t('Files')}>{files.filter(f => !recent.includes(f.path)).map(item)}</CommandGroup>
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </div>
  )
}
