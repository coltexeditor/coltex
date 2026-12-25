import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { CodeEditorHandle } from '../components/CodeEditor.tsx'
import { toast } from 'sonner'
import { t } from './i18n.ts'
import { api } from './api.ts'
import { useCollabDoc, type CollabUser } from './collab.ts'
import { activeTab, closeTab, emptyTabs, moveBinaries, reconcile, reorder, visit, type FileTab } from './file-tabs.ts'

type Target = { file: FileTab; line?: number; range?: { from: number; to: number } } | { close: string }
type Position = { anchor: number; head: number; top: number; left: number }

export function useFileTabs(projectId: string, socket: Parameters<typeof useCollabDoc>[0], me: CollabUser, editor: RefObject<CodeEditorHandle | null>) {
  const [tabs, setTabs] = useState(emptyTabs)
  // Reconcile keeps these IDs current on moves and drops deleted documents.
  const openTabs = useRef(tabs.open)
  openTabs.current = tabs.open
  const active = activeTab(tabs)
  const doc = active?.docId ? { path: active.path, docId: active.docId } : undefined
  const binaryPath = doc ? undefined : active?.path
  const { doc: shared, unsynced, saveError, failed, copy, dismissCopy } = useCollabDoc(socket, projectId, doc, me)
  const positions = useRef(new Map<string, Position>())
  const sequence = useRef(0)
  const [target, setTarget] = useState<Target>()
  const jump = useRef<Extract<Target, { file: FileTab }>>(undefined)

  const open = useCallback(async (path: string, line?: number, binary = false, range?: { from: number; to: number }) => {
    const request = ++sequence.current
    setTarget(undefined)
    const docId = binary ? undefined : openTabs.current.find(tab => tab.path === path)?.docId ?? (await api.resolveDoc(projectId, path)).docId
    // A slow resolve must not undo a later click or jump.
    if (request === sequence.current) setTarget({ file: { path, docId }, line, range })
  }, [projectId])

  const close = (path: string) => {
    ++sequence.current
    setTarget({ close: path })
  }

  useEffect(() => {
    if (!target) return
    const leaving = 'close' in target ? target.close === active?.path : target.file.path !== active?.path
    // Keep the provider attached until the server persists the last keystroke.
    const warn = () => toast.warning(t('Save this file or download a copy before leaving. The current tab is still open.'), { id: 'tab-save' })
    if (leaving && shared && (saveError || failed)) {
      shared.cancelFlush()
      setTarget(undefined)
      warn()
      return
    }
    if (leaving && shared?.flush()) {
      const cancel = () => {
        shared.cancelFlush()
        setTarget(prev => prev === target ? undefined : prev)
      }
      const edited = (_: Uint8Array, origin: unknown) => { if (origin !== shared.provider) cancel() }
      shared.ydoc.on('update', edited)
      const timer = setTimeout(() => { cancel(); warn() }, 10_000)
      return () => {
        clearTimeout(timer)
        shared.ydoc.off('update', edited)
        shared.cancelFlush()
      }
    }
    const view = editor.current?.getView()
    if (leaving && doc && view) {
      const { anchor, head } = view.state.selection.main
      positions.current.set(doc.docId, { anchor, head, top: view.scrollDOM.scrollTop, left: view.scrollDOM.scrollLeft })
    }
    if ('close' in target) {
      setTabs(prev => closeTab(prev, target.close))
    } else if (!leaving && shared && editor.current) {
      if (target.line) editor.current.goToLine(target.line)
      if (target.range) editor.current.selectRange(target.range.from, target.range.to)
    } else {
      jump.current = target
      setTabs(prev => visit(prev, target.file))
    }
    setTarget(undefined)
  }, [target, shared, unsynced, saveError, failed, active, doc?.docId, editor])

  useEffect(() => {
    if (!shared || !doc || !editor.current) return
    // Wait until CodeMirror has mounted and measured the new scroller (including a StrictMode remount).
    const frame = requestAnimationFrame(() => {
      const pending = jump.current
      jump.current = undefined
      if (pending?.file.docId === doc.docId) {
        if (pending.line) return editor.current?.goToLine(pending.line)
        if (pending.range) return editor.current?.selectRange(pending.range.from, pending.range.to)
      }
      const view = editor.current?.getView()
      const pos = positions.current.get(doc.docId)
      if (!view || !pos) return
      const length = view.state.doc.length
      view.dispatch({ selection: { anchor: Math.min(pos.anchor, length), head: Math.min(pos.head, length) } })
      view.scrollDOM.scrollTo(pos.left, pos.top)
    })
    return () => cancelAnimationFrame(frame)
  }, [shared, doc?.docId, editor])

  const syncTree = useCallback((data: Awaited<ReturnType<typeof api.getProject>>) => {
    setTabs(prev => reconcile(prev, data.files, data.docs))
  }, [])
  const move = useCallback((from: string, to: string) => setTabs(prev => moveBinaries(prev, from, to)), [])
  return {
    tabs, doc, binaryPath, shared, unsynced, saveError, failed, copy, dismissCopy, open, close, syncTree,
    openRange: (path: string, from: number, to: number) => open(path, undefined, false, { from, to }),
    move,
    reorder: (from: string, to: string) => setTabs(prev => reorder(prev, from, to)),
  }
}
