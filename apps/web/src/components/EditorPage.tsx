import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ChevronDown,
  CircleAlert,
  Code2,
  Columns2,
  CloudCheck,
  CloudOff,
  LocateFixed,
  Download,
  Eraser,
  ExternalLink,
  FileImage,
  FileText,
  FolderTree,
  PanelRightOpen,
  Keyboard,
  Library,
  Search,
  History as HistoryIcon, // i18n-ignore
  Settings2,
  MessageSquareText,
  MessagesSquare,
  Play,
  ScrollText,
  Bot,
  UserPlus,
  WholeWord,
  X,
  type LucideIcon,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import {
  OUTPUT,
  type Diagnostic,
  type FileEntry,
  type LinkedFile,
  type ProjectMember,
  type ProjectMeta,
  type ProjectRole,
} from '@coltex/shared'
import type { Text } from '@codemirror/state'
import { relPos, type ResolvedReview } from '@coltex/review'
import { ADD_COMMENT_EVENT, type Annotation, type VisualOptions } from '@coltex/latex-language'
import { loadPdfFigure } from '../lib/pdf-figures.ts'
import type { AiQuote, ReviewState } from '@coltex/shared'
import { aiPick, quotesFit, useAiSession, useAiSessionSelector, useAiStatus } from '../lib/ai.ts'
import { api } from '../lib/api.ts'
import type { SessionUser } from '../lib/auth.ts'
import { collabUser, useCollabSocket, useProjectPresence, userColor, type Peer } from '../lib/collab.ts'
import { useFileTabs } from '../lib/use-file-tabs.ts'
import { FileTabs, type EditorCommand } from './file-tabs.tsx'
import { bindingsFor } from '../lib/shortcuts.ts'
import { formatKeys } from '../lib/platform.ts'
import type { ReviewFocus } from '../lib/review-extension.ts'
import { useChat } from '../lib/chat.ts'
import { useProjectCompile } from '../lib/use-project-compile.ts'
import { setOnScreen } from '../lib/notifications.ts'
import { useProjectMetadata } from '../lib/use-project-metadata.ts'
import { textDigest } from '../lib/text-source.ts'
import { usePdfWindow } from '../lib/use-pdf-window.ts'
import { AiPanel } from './AiPanel.tsx'
import { useDraftReview } from './AiReview.tsx'
import { ChatPanel } from './ChatPanel.tsx'
import { EditorToolbar } from './EditorToolbar.tsx'
import { SymbolPalette } from './SymbolPalette.tsx'
import { CodeEditor, languageFor, type CodeEditorHandle, type EditorReview } from './CodeEditor.tsx'
import { FileTree } from './FileTree.tsx'
import { FigureModal } from '../figure-modal/figure-modal.tsx'
import { OutlinePane, OUTLINE_OPEN_KEY, readOutlineOpen, useEditorOutline } from '../outline/outline-pane.tsx'
import { Breadcrumbs } from '../outline/breadcrumbs.tsx'
import { EditorContextMenu } from './EditorContextMenu.tsx'
import { LinkedFileDialog } from './LinkedFileDialog.tsx'
import { useEditorSettings } from '../lib/editor-settings.ts'
import { NARROW_QUERY, useMediaQuery } from '../lib/use-media-query.ts'
import { SearchPanel } from '../search/search-panel.tsx'
import { ReferencesPanel } from '../references/references-panel.tsx'
import { ShortcutsDialog } from './ShortcutsDialog.tsx'
import { HistoryView } from './HistoryView.tsx'
import { AI_START_KEY, openConvert } from './ConvertDialog.tsx'
import { decideChanges } from '../lib/review-decision.ts'
import { ReviewPanel, type CommentDraft } from './ReviewPanel.tsx'
import { ShareDialog } from './ShareDialog.tsx'
import { WordCountDialog } from './WordCountDialog.tsx'
import { ProjectName } from './project-name.tsx'
import { openCopyProject } from './shell/project-dialogs.tsx'
import { spellLanguageOptions, useHunspell, useLearnedWords } from '../spelling/index.ts'
import { LogPanel, type BuildPanel } from './LogPanel.tsx'
import { ProjectSettingsDialog } from './ProjectSettingsDialog.tsx'
import { PdfViewer, type PdfViewerHandle } from './PdfViewer.tsx'
import { LogoMark } from './brand.tsx'
import { confirmDialog } from './confirm.tsx'
import { Badge } from './ui/badge.tsx'
import { Button } from './ui/button.tsx'
import { ButtonGroup } from './ui/button-group.tsx'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from './ui/dropdown-menu.tsx'
import { EditorWorkspace, PANE_MIN_WIDTH, SPLIT_MIN_WIDTH, useEditorPanels } from './editor-workspace.tsx'
import { useGroupRef } from 'react-resizable-panels'
import { toast } from 'sonner'
import { useRouteGuard } from '../lib/router.ts'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from './ui/resizable.tsx'
import { Spinner } from './ui/spinner.tsx'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip.tsx'
import { UserAvatar } from './user-avatar.tsx'
import { cn } from '../lib/utils.ts'
import { t, tk, translateServerMessage } from '../lib/i18n.ts'

const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp)$/i
const EDITOR_MODE_KEY = 'coltex:editor-mode'
function readEditorMode(): boolean {
  try {
    return localStorage.getItem(EDITOR_MODE_KEY) === 'visual'
  } catch {
    return false
  }
}
/** Editor and PDF side by side, or one of them (Overleaf's layout menu); remembered in this browser. */
type PdfLayout = 'split' | 'editor' | 'pdf'
const PDF_LAYOUT_KEY = 'coltex:pdf-layout'
function readPdfLayout(): PdfLayout {
  try {
    const v = localStorage.getItem(PDF_LAYOUT_KEY)
    return v === 'editor' || v === 'pdf' ? v : 'split'
  } catch {
    return 'split'
  }
}
/** Graphics files the visual editor previews, tried in this order when \includegraphics omits the extension. */
const FIGURE_EXTENSIONS = ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp']

/** Notifications open the editor at `#/project/<id>?chat` or `?thread=<id>`. */
type LinkTarget = { chat: true } | { thread: string } | null
function readLinkTarget(projectId: string): LinkTarget {
  const [path, query] = window.location.hash.slice(1).split('?')
  if (path !== `/project/${projectId}` || !query) return null
  const params = new URLSearchParams(query)
  const thread = params.get('thread')
  if (thread) return { thread }
  return params.has('chat') ? { chat: true } : null
}

const joinPath = (dir: string, name: string) => (dir ? `${dir}/${name}` : name)

function downloadDraft(path: string, text: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  link.download = 'unsaved-' + path.split('/').pop()
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export function EditorPage({ projectId, user }: { projectId: string; user: SessionUser }) {
  const [project, setProject] = useState<ProjectMeta>()
  const [initialRole, setRole] = useState<ProjectRole>('viewer')
  const [sharing, setSharing] = useState(false)
  const [wordCountOpen, setWordCountOpen] = useState(false)
  const [files, setFiles] = useState<FileEntry[]>([])
  const filesRef = useRef(files)
  filesRef.current = files
  const [folders, setFolders] = useState<string[]>([])
  const [buildPanel, setBuildPanel] = useState<BuildPanel>(null)
  const [error, setError] = useState<string>()
  const { compiling, result, pdfBuild, compileSettings, setCompileSettings, showBuild, compile, sourceChanged, stale, resolveTarget } =
    useProjectCompile(projectId, setError, setBuildPanel)
  const { status: aiStatus, choose: chooseAiModel } = useAiStatus()
  const narrow = useMediaQuery(NARROW_QUERY)
  const { compact, navigation, openPanel, closeNavigation } = useEditorPanels()
  /** What Ctrl/Cmd+F hands to the Search panel: the selected text (n makes each press a new request). */
  const [searchSeed, setSearchSeed] = useState<{ text: string; n: number }>()
  const openSearch = useCallback((text = '') => {
    setSearchSeed(s => ({ text, n: (s?.n ?? 0) + 1 }))
    openPanel('search')
  }, [openPanel])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const aiOpen = navigation === 'ai'
  /** Stay subscribed to the assistant once it has been opened, so work in progress keeps streaming. */
  const agentInput = useRef('')
  const readingTurn = useRef<string>(undefined)
  const chatInput = useRef('')
  const [aiStarted, setAiStarted] = useState(false)
  const aiAvailable = !!aiStatus?.available
  // Focus is temporary. Keep the underlying split and the mounted editor/PDF.
  const [focused, setFocused] = useState(false)
  const agentOnly = focused && aiOpen && aiAvailable
  useEffect(() => {
    if (!aiOpen || !aiAvailable) setFocused(false)
  }, [aiOpen, aiAvailable])
  const [quotes, setQuotes] = useState<AiQuote[]>([])
  const [aiReviewing, setAiReviewing] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const reviewOpen = navigation === 'review'
  const chatOpen = navigation === 'chat'
  const [review, setReview] = useState<ReviewState>()
  /** Live review positions in the open file; mirrored into state only while the panel shows them. */
  const liveRef = useRef<ResolvedReview>(undefined)
  const [live, setLive] = useState<ResolvedReview>()
  const [reviewFocus, setReviewFocus] = useState<ReviewFocus>({ threadIds: [], changeIds: [] })
  const [draft, setDraft] = useState<CommentDraft | null>(null)
  const reviewOpenRef = useRef(reviewOpen)
  reviewOpenRef.current = reviewOpen

  const { targets, syncTargets, targetRevision, targetsReady, metadata, updateContent, sealContent, findLabel, bibSources } = useProjectMetadata(projectId, files)
  const learnedWords = useLearnedWords()
  const hunspell = useHunspell(project?.spellCheckLanguage, learnedWords)
  const editor = useRef<CodeEditorHandle>(null)
  /** The same handle as state, so the toolbar re-renders when the editor (re)mounts. */
  const [editorHandle, setEditorHandle] = useState<CodeEditorHandle | null>(null)
  const setEditorRef = useCallback((h: CodeEditorHandle | null) => {
    editor.current = h
    setEditorHandle(h)
  }, [])
  const [symbolsOpen, setSymbolsOpen] = useState(false)
  /** Code or visual editor, remembered in this browser (like Overleaf's editor switch). */
  const [visualMode, setVisualMode] = useState(readEditorMode)
  const visualHintShown = useRef(false)
  const changeVisualMode = useCallback((visual: boolean) => {
    if (visual && !visualHintShown.current) {
      toast.info(t('In normal text, press Enter twice to start a new paragraph in the PDF.'))
      visualHintShown.current = true
    }
    setVisualMode(visual)
    try {
      localStorage.setItem(EDITOR_MODE_KEY, visual ? 'visual' : 'code')
    } catch {}
  }, [])
  const pdf = useRef<PdfViewerHandle>(null)
  const editorPrefs = useEditorSettings()
  const [outlineOpen, setOutlineOpen] = useState(readOutlineOpen)
  const toggleOutline = useCallback(() => {
    setOutlineOpen(open => {
      const next = !open
      try {
        localStorage.setItem(OUTLINE_OPEN_KEY, String(next))
      } catch {}
      return next
    })
  }, [])

  const me = useMemo(() => collabUser(user), [user])
  const socket = useCollabSocket()
  const tabs = useFileTabs(projectId, socket, me, editor)
  const { doc, binaryPath, shared, unsynced, saveError, failed, open, openRange, syncTree, move } = tabs
  const latexDoc = !!doc && languageFor(doc.path) === 'latex'
  // One outline listener serves both the breadcrumbs and the outline pane, and
  // stays off while neither shows it (collapsed outline, no breadcrumbs).
  const outlineEnabled = latexDoc && (editorPrefs.breadcrumbs || (navigation === 'files' && outlineOpen))
  const outlineState = useEditorOutline(outlineEnabled ? editorHandle : null)
  // Keep names of opaque inputs (.inc, etc.) without fetching their contents.
  const sourcePaths = useMemo(() => files.filter(f => !f.binary || !/\.(tex|ltx)$/i.test(f.path)).map(f => f.path), [files])
  const mainDocuments = useMemo(() => {
    const roots = targets.candidates(sourcePaths)
    const pinned = project?.autoRoot === false && project.rootFile
    return pinned && /\.(tex|ltx)$/i.test(pinned) && sourcePaths.includes(pinned) && !roots.includes(pinned)
      ? [pinned, ...roots] : roots
  }, [targets, sourcePaths, targetRevision, project?.autoRoot, project?.rootFile])
  const detect = useCallback((meta = project) => meta && targets.resolve(doc?.path, meta.rootFile, sourcePaths, meta.autoRoot),
    [targets, doc?.path, project, sourcePaths])
  const target = useMemo(() => detect(), [detect, targetRevision])
  resolveTarget.current = () => {
    syncTargets()
    return detect()
  }
  const previewStale = !!pdfBuild && (stale || !target || (pdfBuild.rootFile ?? project?.rootFile) !== target)
  const { liveRole, peers, treeVersion, reviewVersion, chatVersion, connected } = useProjectPresence(socket, projectId, me, doc?.path ?? binaryPath)
  const role = liveRole ?? initialRole
  const canEdit = role === 'owner' || role === 'editor'
  const chat = useChat(projectId, chatVersion, user.id, chatOpen)

  // Local actions and presence notifications can report the same tree. An
  // empty folder or a duplicate notification should not invalidate a PDF.
  const lastFiles = useRef<FileEntry[]>(undefined)
  /** Content fingerprints of files seen before, kept instead of their full text. */
  const lastSeen = useRef(new Map<string, string>())
  const refresh = useCallback(async () => {
    const data = await api.getProject(projectId)
    setProject(data.project)
    setRole(data.role)
    const previous = lastFiles.current
    if (!previous || previous.length !== data.files.length || data.files.some((file, i) => {
      const old = previous[i]!
      return file.path !== old.path || file.size !== old.size || file.binary !== old.binary ||
        file.modifiedAt !== old.modifiedAt || file.version !== old.version
    })) {
      lastFiles.current = data.files
      setFiles(data.files)
      if (previous) sourceChanged()
    }
    setFolders(data.folders)
    const knownDocs = new Set(data.docs.map(d => d.id))
    for (const id of lastSeen.current.keys()) if (!knownDocs.has(id)) lastSeen.current.delete(id)
    syncTree(data)
    return data
  }, [projectId, syncTree, sourceChanged])

  /** Run a file-tree action, surfacing failures in the error banner. */
  const run = useCallback(async (action: () => Promise<void>) => {
    setError(undefined)
    try {
      await action()
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    refresh()
      .then(data => {
        if (cancelled) return
        const first = data.files.find(f => f.path === data.project.rootFile && !f.binary)
        if (first) return open(first.path)
      })
      .catch(e => { if (!cancelled) setError((e as Error).message) })
    return () => { cancelled = true }
  }, [refresh, open])

  // A project's stored fallback can be missing or be a fragment in an
  // imported tree. Use the same resolved target for the first PDF as later.
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || !project || !targetsReady) return
    opened.current = true
    const initial = targets.resolve(project.rootFile, project.rootFile, sourcePaths, project.autoRoot)
    if (!sourcePaths.includes(project.rootFile) && initial) void run(() => open(initial))
    if (initial) void compile({ auto: true, rootFile: initial })
  }, [project, targetsReady, targets, sourcePaths, open, run, compile])

  // Someone changed the file tree (create, rename, move, delete, upload): reload it.
  useEffect(() => {
    if (treeVersion === 0) return
    refresh().catch(e => setError((e as Error).message))
  }, [treeVersion, refresh])

  const reviewRequest = useRef(0)
  const reloadReview = useCallback(async () => {
    const request = ++reviewRequest.current
    const next = await api.review(projectId)
    if (request === reviewRequest.current) setReview(next)
  }, [projectId])

  // The members, for names and @mentions in the chat and in comments.
  const [members, setMembers] = useState<ProjectMember[]>([])
  useEffect(() => {
    if (navigation === 'chat' || navigation === 'review') api.listMembers(projectId).then(setMembers, () => {})
  }, [projectId, navigation])

  // Comments or decisions changed somewhere (the server bumps the counter): refetch.
  useEffect(() => {
    reloadReview().catch(() => {})
  }, [reloadReview, reviewVersion])

  // Resolved threads aren't highlighted: re-run the editor's decorations when that set changes.
  const resolvedKey = review?.threads.filter(t => t.resolved).map(t => t.id).join() ?? ''
  useEffect(() => {
    editor.current?.refreshReview()
  }, [resolvedKey])

  // A comment draft and live positions belong to their file.
  useEffect(() => {
    setDraft(null)
    liveRef.current = undefined
    setLive(undefined)
  }, [doc?.docId])

  // Ctrl/Cmd+Shift+F: search the project.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        openSearch(window.getSelection()?.toString() ?? '')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Local draft storage is best effort. Guard both full unloads and hash navigation.
  const copy = tabs.copy
  const confirmDiscard = useCallback(async () => !copy || confirmDialog({
    title: t('Discard draft'),
    description: t('Unconfirmed edits in {path}. Download a copy before leaving.', { path: copy.path }),
    confirmLabel: t('Discard'),
    destructive: true,
  }), [copy])
  useRouteGuard(copy ? confirmDiscard : undefined)

  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (unsynced || copy) e.preventDefault()
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [unsynced, copy])

  const onChange = useCallback((source: Text, initial: boolean) => {
    if (!doc) return
    updateContent(doc.path, source)
    if (initial) {
      // Reopening a file that changed remotely while closed still marks the preview stale.
      const previous = lastSeen.current.get(doc.docId)
      if (previous !== undefined && previous !== textDigest(source)) sourceChanged()
    } else {
      // Anyone's edit counts (remote changes arrive here too), so a viewer's PDF follows the authors.
      sourceChanged()
    }
  }, [doc?.docId, doc?.path, updateContent, sourceChanged])
  const onEditorClose = useCallback((source: Text) => {
    if (!doc) return
    lastSeen.current.set(doc.docId, textDigest(source))
    sealContent(doc.path)
  }, [doc?.docId, doc?.path, sealContent])

  /** SyncTeX: show the editor's cursor position in the PDF (here, or in the PDF window). */
  const syncToPdf = async () => {
    const cursor = editor.current?.getCursor()
    if (!pdfBuild || !doc || !cursor) return
    try {
      const { positions } = await api.synctexToPdf(projectId, pdfBuild.buildId, { file: doc.path, ...cursor })
      if (positions.length === 0) setError(`No PDF location found for ${doc.path}:${cursor.line}`)
      else if (pdfDetachedRef.current) {
        pdfWindowSend({ type: 'positions', positions })
      } else {
        setBuildPanel(null)
        if (layoutRef.current === 'editor') {
          // The PDF is hidden: show it, and scroll once it has its size again.
          setLayoutPref('pdf')
          window.setTimeout(() => pdf.current?.showPositions(positions), 200)
        } else pdf.current?.showPositions(positions)
      }
    } catch (e) {
      setError((e as Error).message)
    }
  }

  /** SyncTeX: jump from a point in the PDF to the source line. */
  const syncToCode = async (pos: { page: number; h: number; v: number }) => {
    if (!pdfBuild) return
    try {
      const { position } = await api.synctexToCode(projectId, pdfBuild.buildId, pos)
      if (position) {
        if (layoutRef.current === 'pdf') changeLayout(narrow ? 'editor' : 'split')
        await open(position.file, position.line)
      }
    } catch (e) {
      setError((e as Error).message)
    }
  }

  // ---- Linked files (from another project or a URL) ----
  const [linked, setLinked] = useState<Map<string, LinkedFile>>(new Map())
  const [linkDir, setLinkDir] = useState<string>()
  const filePaths = useMemo(() => files.map(f => f.path).join('\n'), [files])
  const loadLinked = useCallback(
    () =>
      api.listLinkedFiles(projectId).then(
        list => setLinked(new Map(list.map(l => [l.path, l]))),
        () => {},
      ),
    [projectId],
  )
  // Again whenever files come or go (renames, deletes, a new link).
  useEffect(() => void loadLinked(), [loadLinked, filePaths])
  const refreshLinked = useCallback((path: string) =>
    run(async () => {
      const id = toast.loading(t('Refreshing “{path}”…', { path }))
      try {
        let next = await api.refreshLinkedFile(projectId, path)
        if (next.sync === 'conflict') {
          toast.dismiss(id)
          setLinked(prev => new Map(prev).set(path, next))
          if (!next.revision || !await confirmDialog({
            title: t('Replace “{path}”?', { path }), description: t('Local edits will be replaced by the linked source.'),
            confirmLabel: t('Replace'), destructive: true,
          })) return
          next = await api.refreshLinkedFile(projectId, path, next.revision)
        }
        if (next.sync === 'conflict' || next.sync === 'pending') throw new Error(t('Local changes'))
        toast.success(t('Refreshed “{path}”', { path }), { id })
      } catch (e) {
        toast.dismiss(id)
        throw e
      }
      await refresh()
      await loadLinked()
    }), [run, projectId, refresh, loadLinked])

  // Poll only a visible, editable project with links. Stagger large trees and
  // never queue a second request behind a slow remote download.
  const linkedPaths = JSON.stringify([...linked.keys()])
  const linksRef = useRef(linked)
  linksRef.current = linked
  // A manual refresh by a collaborator can resolve a conflict we have
  // stopped polling. Recheck metadata only on a project notification.
  useEffect(() => {
    if (!treeVersion || ![...linksRef.current.values()].some(file => file.sync === 'conflict')) return
    let cancelled = false
    void api.listLinkedFiles(projectId).then(list => {
      if (cancelled) return
      setLinked(prev => {
        const next = new Map(prev)
        for (const file of list) {
          const local = prev.get(file.path)
          if (local?.sync === 'conflict' && local.updatedAt < file.updatedAt) next.set(file.path, file)
        }
        return next
      })
    }, () => {})
    return () => { cancelled = true }
  }, [treeVersion, projectId])
  useEffect(() => {
    if (!canEdit || linkedPaths === '[]') return
    const paths = JSON.parse(linkedPaths) as string[]
    const controller = new AbortController()
    let timer: number | undefined
    let busy = false
    let offset = 0
    const check = async () => {
      window.clearTimeout(timer)
      if (busy || document.hidden || controller.signal.aborted) return
      busy = true
      const batch = paths.slice(offset, offset + 16).filter(path => linksRef.current.get(path)?.sync !== 'conflict')
      offset = offset + 16 >= paths.length ? 0 : offset + 16
      try {
        if (!batch.length) return
        const results = await api.syncLinkedFiles(projectId, batch, controller.signal)
        if (controller.signal.aborted) return
        const changed = results.filter(l => {
          const prev = linksRef.current.get(l.path)
          return prev && (prev.sync !== l.sync || prev.updatedAt !== l.updatedAt)
        })
        if (changed.length) setLinked(prev => {
          const next = new Map(prev)
          for (const file of changed) {
            const before = prev.get(file.path)
            if (before && before.updatedAt <= file.updatedAt) next.set(file.path, { ...file, linkedBy: before.linkedBy })
          }
          return next
        })
        for (const file of changed) {
          if (file.sync === 'conflict') toast.warning(file.path + ' · ' + t('Local changes'), {
            description: t('Sync paused. Your edits have been kept.'),
            action: { label: t('Refresh linked file'), onClick: () => void refreshLinked(file.path) },
          })
          if (file.sync === 'updated') toast.success(t('Refreshed “{path}”', { path: file.path }))
        }
        if (results.some(f => f.sync === 'updated')) await refresh()
      } catch {
        if (!controller.signal.aborted) setLinked(prev => {
          const next = new Map(prev)
          for (const path of batch) {
            const file = next.get(path)
            if (file) next.set(path, { ...file, sync: 'unavailable' })
          }
          return next
        })
      } finally {
        busy = false
        if (!document.hidden && !controller.signal.aborted) timer = window.setTimeout(check, offset ? 2000 : 15_000)
      }
    }
    void check()
    document.addEventListener('visibilitychange', check)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [canEdit, linkedPaths, projectId, refresh, refreshLinked])

  // ---- The PDF in a window of its own (lib/pdf-window.ts) ----
  // The popup only needs to know which diagnostic links open real source files.
  const diagnosticSources = useMemo(() => {
    const paths = new Set(result?.diagnostics.map(d => d.file?.replace(/^\.\//, '')))
    return new Set(files.filter(f => !f.binary && paths.has(f.path)).map(f => f.path))
  }, [files, result])
  const windowState = useMemo(() => ({
    type: 'state' as const, diagnosticSources, stale: previewStale, target, name: project?.name ?? '', result, pdfBuild, compiling, error, ai: aiAvailable, canFix: canEdit,
  }), [previewStale, target, diagnosticSources, project?.name, result, pdfBuild, compiling, error, aiAvailable, canEdit])
  const { pdfDetached, pdfDetachedRef, detachPdf, attachPdf, pdfWindowSend, pdfAi } =
    usePdfWindow(projectId, windowState, { compile, syncToPdf, syncToCode, open }, setError)
  const [layoutPref, setLayoutPref] = useState<PdfLayout>(readPdfLayout)
  const changeLayout = useCallback((l: PdfLayout) => {
    setLayoutPref(l)
    try {
      localStorage.setItem(PDF_LAYOUT_KEY, l)
    } catch {
      // Private mode: the layout lasts for this page only.
    }
  }, [])
  /** What is on screen: a narrow window has room for one of the two; a PDF window takes the PDF. */
  const layout: PdfLayout = pdfDetached ? 'editor' : narrow && layoutPref === 'split' ? 'editor' : layoutPref
  const layoutRef = useRef(layout)
  layoutRef.current = layout
  const splitGroup = useGroupRef()
  const splitElement = useRef<HTMLDivElement>(null)
  const splitRatio = useRef(50)
  useLayoutEffect(() => {
    const element = splitElement.current
    if (!element) return
    // A breakpoint can change both the sidebar and the pane constraints. Apply
    // the view to the measured workspace, not the intermediate sidebar layout.
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || !entry.contentRect.width) return
      let editor = layout === 'editor' ? 100 : 0
      if (layout === 'split') {
        // Clamp only the displayed ratio. The user's choice still applies when
        // the sidebar closes or the workspace grows past its minimum again.
        const min = PANE_MIN_WIDTH * 100 / (entry.contentRect.width - 1)
        editor = Math.max(min, Math.min(100 - min, splitRatio.current))
      }
      splitGroup.current?.setLayout({ editor, preview: 100 - editor })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [layout, narrow, splitGroup])
  // Keep the tree independent of keystrokes, save acknowledgements and compilation.
  const openEntry = useCallback((path: string, binary: boolean) => {
    if (compact) openPanel(null)
    if (layout === 'pdf') changeLayout(narrow ? 'editor' : 'split')
    void run(() => open(path, undefined, binary))
  }, [compact, layout, changeLayout, narrow, run, open, openPanel])
  // Stable reference for Markdown links: a new callback on every streamed delta
  // would recreate the Markdown components and re-parse the whole history.
  const openAiFile = useCallback((path: string, line?: number) => {
    setFocused(false)
    if (compact) openPanel(null)
    if (layout === 'pdf') changeLayout(narrow ? 'editor' : 'split')
    void run(() => open(path, line, filesRef.current.find(f => f.path === path)?.binary))
  }, [compact, openPanel, layout, changeLayout, narrow, run, open])

  const createEntry = useCallback((type: 'file' | 'folder', path: string) =>
    run(async () => {
      if (type === 'folder') await api.createFolder(projectId, path)
      else await api.writeFile(projectId, path, '', { createOnly: true })
      await refresh()
      if (type === 'file') await open(path)
    }), [run, projectId, refresh, open])

  const moveEntry = useCallback((from: string, to: string) =>
    run(async () => {
      await api.move(projectId, from, to)
      // The open text document follows via its docId in refresh(); binary previews by path.
      move(from, to)
      await refresh()
    }), [run, projectId, move, refresh])

  const deleteEntry = useCallback(async (path: string, type: 'file' | 'folder') => {
    const ok = await confirmDialog({
      title: type === 'folder' ? t('Delete the folder “{path}”?', { path }) : t('Delete “{path}”?', { path }),
      description:
        type === 'folder'
          ? t('Everything in it is deleted for all collaborators. Earlier versions stay in the history.')
          : t('The file is deleted for all collaborators. Earlier versions stay in the history.'),
      confirmLabel: t('Delete'),
      destructive: true,
    })
    if (!ok) return
    return run(async () => {
      if (type === 'folder') await api.deleteFolder(projectId, path)
      else await api.deleteFile(projectId, path)
      await refresh()
    })
  }, [run, projectId, refresh])

  const uploadFiles = useCallback((dir: string, picked: File[]) =>
    run(async () => {
      const existing = new Set(files.map(f => f.path))
      for (const file of picked) {
        const target = joinPath(dir, file.name)
        if (
          existing.has(target) &&
          !(await confirmDialog({
            title: t('Replace “{path}”?', { path: target }),
            description: t('A file with this name already exists.'),
            confirmLabel: t('Replace'),
          }))
        ) {
          continue
        }
        await api.writeFile(projectId, target, file)
      }
      await refresh()
    }), [run, projectId, files, refresh])

  const update = async (patch: Partial<Pick<ProjectMeta, 'name' | 'rootFile' | 'autoRoot' | 'engine' | 'spellCheckLanguage'>>) => {
    const next = await api.updateProject(projectId, patch)
    setProject(next)
    if (patch.autoRoot !== undefined || patch.rootFile !== undefined) {
      const rootFile = detect(next)
      if (rootFile && rootFile !== target) void compile({ rootFile, auto: true })
    }
  }

  const pdfUrl = pdfBuild ? api.buildUrl(projectId, pdfBuild.buildId, OUTPUT.pdf) : undefined
  const errorCount = result?.diagnostics.filter(d => d.level === 'error').length ?? 0
  /** The last build's log entries in the open file, for its editor's gutter (as in Overleaf). */
  const annotations = useMemo<Annotation[]>(() => {
    if (!result || !doc) return []
    const level = { error: 'error', warning: 'warning', typesetting: 'info' } as const
    return result.diagnostics.flatMap((d, entryIndex) =>
      d.line && d.file?.replace(/^\.\//, '') === doc.path
        ? [
            {
              row: d.line - 1,
              type: level[d.level],
              // The message stays English (it's LaTeX's); the plain-language hint is translated.
              text: d.hint ? `${d.message}\n\n${translateServerMessage(d.hint)}` : d.message,
              ruleId: d.ruleId,
              command: d.command,
              entryIndex,
            },
          ]
        : [],
    )
  }, [result, doc?.path])
  // Figures for the visual editor: paths as \includegraphics writes them, relative to the project root.
  const visualFiles = useMemo<VisualOptions>(() => {
    const paths = new Set(files.map(f => f.path))
    return {
      previewByPath: raw => {
        const path = raw.trim().replace(/^\.\//, '')
        // As written first, then with each graphics extension (\includegraphics may omit it).
        const candidates = [path, ...FIGURE_EXTENSIONS.map(ext => `${path}.${ext}`)]
        const found = candidates.find(c => paths.has(c))
        if (!found) return null
        return { url: api.fileUrl(projectId, found), extension: found.slice(found.lastIndexOf('.') + 1) }
      },
      loadPdf: loadPdfFigure,
      // From the visual editor's \input/\include and \ref tooltips.
      commandActions: {
        openFile: raw => {
          const path = raw.replace(/^\.\//, '')
          const found = [path, `${path}.tex`].find(c => paths.has(c))
          if (found) void run(() => open(found))
          else setError(`File not found: ${path}`)
        },
        openLabel: label => {
          const target = findLabel(label)
          if (target) void run(() => open(target.path, target.line))
        },
      },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, projectId, findLabel])
  // Names follow the interface language, which remounts the app when it changes.
  // The English variants come first: most papers here are written in English.
  const spellOptions = useMemo(() => {
    const all = spellLanguageOptions()
    return [...all.filter(l => l.code.startsWith('en_')), ...all.filter(l => !l.code.startsWith('en_'))]
  }, [])
  /** Reviewers type too, but only as tracked suggestions (the server refuses anything else). */
  const canType = canEdit || role === 'reviewer'
  const tracking =
    role === 'reviewer' || (canEdit && !!review && (review.trackChanges.everyone || review.trackChanges.users.includes(user.id)))
  const trackingRef = useRef(tracking)
  trackingRef.current = tracking
  const resolvedIds = useMemo(() => new Set(review?.threads.filter(t => t.resolved).map(t => t.id)), [review])
  // Changes in the open file come live from its document; the server's list catches up on refetch.
  const reviewCount = review
    ? review.threads.filter(t => !t.resolved).length +
      review.changes.filter(c => c.docId !== doc?.docId).length +
      (live?.changes.length ?? 0)
    : 0

  const openReview = () => {
    setLive(liveRef.current)
    openPanel('review')
  }

  // Opened from a notification: show the chat, or the comment thread in its file.
  const [linkTarget, setLinkTarget] = useState(() => readLinkTarget(projectId))
  useEffect(() => {
    const onHash = () => setLinkTarget(readLinkTarget(projectId))
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [projectId])
  useEffect(() => {
    if (!linkTarget || (!('chat' in linkTarget) && !review)) return
    // Drop the query, so reloading the page doesn't jump again.
    window.history.replaceState(null, '', `#/project/${projectId}`)
    setLinkTarget(null)
    if ('chat' in linkTarget) {
      openPanel('chat')
      return
    }
    const thread = review!.threads.find(th => th.id === linkTarget.thread)
    if (!thread) {
      toast.error('That comment has been deleted')
      return
    }
    void api.notificationsSeen(projectId, thread.id).catch(() => {})
    openReview()
    setReviewFocus({ threadIds: [thread.id], changeIds: [] })
    if (thread.path) void run(() => open(thread.path, thread.line ?? undefined))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkTarget, review])

  // Opening the chat counts as reading its mentions.
  useEffect(() => {
    if (chatOpen) void api.notificationsSeen(projectId).catch(() => {})
  }, [chatOpen, projectId])

  // No toast for what is already on screen here: the open chat, or a comment in the open file with the review panel showing.
  const docPathRef = useRef(doc?.path)
  docPathRef.current = doc?.path
  const chatOpenRef = useRef(chatOpen)
  chatOpenRef.current = chatOpen
  useEffect(() => {
    setOnScreen(n => {
      if (n.project?.id !== projectId) return false
      const shown = n.source === 'chat' ? chatOpenRef.current : !!n.threadId && reviewOpenRef.current && n.path === docPathRef.current
      if (shown) void api.notificationsSeen(projectId, n.threadId ?? undefined).catch(() => {})
      return shown
    })
    return () => setOnScreen(null)
  }, [projectId])

  const editorReview: EditorReview = {
    userId: user.id,
    canComment: true,
    onAskAi: aiAvailable ? () => {
      const selected = editor.current?.getSelection()
      if (doc && selected) askWithQuote({ ...selected, path: doc.path })
    } : undefined,
    isTracking: () => trackingRef.current,
    colorOf: userColor,
    isHidden: id => resolvedIds.has(id),
    onOpenReview: focus => {
      openReview()
      setReviewFocus(focus)
    },
    onDecide: canEdit && doc ? (decision, ids) => {
      void decideChanges(projectId, decision, { docId: doc.docId, ids }, reloadReview)
    } : undefined,
    onAddComment: (from, to) => {
      if (!shared || !doc) return
      const quote = shared.ytext.toString().slice(from, Math.min(to, from + 500))
      setDraft({ docId: doc.docId, from, to, start: relPos(shared.ytext, from, 0), end: relPos(shared.ytext, to, -1), quote, input: { current: '' } })
      editor.current?.setCommentDraft({ from, to })
      openReview()
    },
    onFocus: focus => {
      if (reviewOpenRef.current) setReviewFocus(focus)
    },
    onResolved: r => {
      const before = liveRef.current
      liveRef.current = r
      // Re-render per keystroke only while the panel shows positions; otherwise just keep the count right.
      if (reviewOpenRef.current || before?.changes.length !== r.changes.length) setLive(r)
    },
  }

  // The toolbar's "Add comment" (Overleaf's command fires a window event): comment on the selection.
  const addCommentRef = useRef(editorReview.onAddComment)
  addCommentRef.current = editorReview.onAddComment
  useEffect(() => {
    const onAdd = () => {
      const range = editor.current?.getView()?.state.selection.main
      if (range && !range.empty) addCommentRef.current(range.from, range.to)
    }
    window.addEventListener(ADD_COMMENT_EVENT, onAdd)
    return () => window.removeEventListener(ADD_COMMENT_EVENT, onAdd)
  }, [])

  const closeDraft = () => {
    setDraft(null)
    editor.current?.setCommentDraft(null)
  }
  // Every member can ask the assistant; only editors can apply what it proposes.
  const ai = useAiSession(projectId, aiAvailable && aiStarted, showBuild)
  // The conversation text streams inside AiPanel; EditorPage only re-renders for
  // the fields its layout, preview, draft and build notifications need.
  const aiChanges = useAiSessionSelector(ai, s => s.state?.changes)
  const aiRunning = useAiSessionSelector(ai, s => s.state?.running ?? false)
  const aiBusy = useAiSessionSelector(ai, s => s.busy)
  const aiDraft = useDraftReview(aiChanges, aiReviewing && aiOpen && aiAvailable, doc?.path, aiBusy)

  const openAi = () => {
    setAiStarted(true)
    openPanel('ai')
  }

  // Only explicit Ask Agent and Follow up actions attach excerpts.
  const chatId = useAiSessionSelector(ai, s => s.state?.id)
  // Keep opt-in across sidebar switches only. New chats, reloads and loss
  // of search capability clear it, without changing the account permission.
  const [webChat, setWebChat] = useState<string>()
  const webSearchChatId = aiStatus?.web && webChat === chatId ? webChat : undefined
  useEffect(() => {
    if (!aiStatus?.web || webChat !== chatId) setWebChat(undefined)
  }, [aiStatus?.web, webChat, chatId])
  const previousChat = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!chatId) return
    if (previousChat.current && previousChat.current !== chatId) setQuotes([])
    previousChat.current = chatId
  }, [chatId])

  const askWithQuote = (quote: AiQuote) => {
    const next = [...quotes, quote]
    if (!quotesFit(next)) return
    setQuotes(next)
    setAiReviewing(false)
    openAi()
  }

  /** Send the same snapshots shown in the composer, even after changing files. */
  const sendToAi = (text: string, include: { errors: boolean; quotes?: AiQuote[] }, only?: Diagnostic, build = result, skill?: string) => {
    openAi()
    const cursor = editor.current?.getCursor()
    return ai.send({
      text,
      webSearchChatId,
      skill,
      compile:
        build && (include.errors || only)
          ? { buildId: build.buildId, status: build.status, diagnostics: (only ? [only] : build.diagnostics).slice(0, 200) }
          : undefined,
      openFile: doc ? { path: doc.path, line: cursor?.line } : undefined,
      quotes: include.quotes?.length ? include.quotes : undefined,
      preference: aiPick(aiStatus),
    })
  }

  // Arriving from "Open and fix with AI" after a template conversion: build, then hand the problems over.
  const aiStart = useRef(false)
  useEffect(() => {
    if (aiStart.current || !aiAvailable || !canEdit || !project) return
    let prompt: string | null = null
    try {
      prompt = sessionStorage.getItem(AI_START_KEY(projectId))
      sessionStorage.removeItem(AI_START_KEY(projectId))
    } catch {}
    if (!prompt) return
    aiStart.current = true
    // A conversion hands over its message and the skill to follow.
    let start: { text: string; skill?: string } = { text: prompt }
    try {
      const parsed = JSON.parse(prompt) as { text?: unknown; skill?: unknown }
      if (typeof parsed.text === 'string') start = { text: parsed.text, skill: typeof parsed.skill === 'string' ? parsed.skill : undefined }
    } catch {}
    void compile().then(build => sendToAi(start.text, { errors: true }, undefined, build, start.skill))
    // Runs once the project and the assistant are ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiAvailable, canEdit, project, projectId])

  // Non-editors can't apply fixes, so they ask for an explanation instead.
  // The request is written in the interface language, so the assistant answers in it too.
  const askAiAbout = (only?: Diagnostic) => {
    setAiReviewing(false)
    sendToAi(canEdit ? t('Fix the compile errors.') : t('Explain the compile errors and how to fix them.'), { errors: true }, only)
  }
  pdfAi.current = message => {
    if (!aiAvailable) return
    if (message.type === 'ask-selection') askWithQuote(message.selection)
    if (message.type === 'ask-log' && result && message.buildId === result.buildId && !aiRunning) {
      if (message.index === undefined) askAiAbout()
      else if (result.diagnostics[message.index]?.level === 'error') askAiAbout(result.diagnostics[message.index])
    }
  }
  const aiPaths = useMemo(() => new Set(files.filter(f => !f.binary).map(f => f.path)), [files])

  const shortcut = (command: 'compile' | 'search' | 'locate') => formatKeys(bindingsFor(command, editorPrefs.shortcuts)[0]!)
  const editorBody = (
    <>
      {doc && shared ? (
        <EditorContextMenu
          editor={editorHandle}
          canType={canType}
          canComment
          onAskAi={editorReview.onAskAi}
          locateShortcut={shortcut('locate')}
          onGoToPdf={pdfUrl ? () => void syncToPdf() : undefined}
          onOpenFile={path => visualFiles.commandActions?.openFile?.(path)}
          onOpenLabel={label => visualFiles.commandActions?.openLabel?.(label)}
        >
          <div className="h-full">
            <CodeEditor
              ref={setEditorRef}
              docKey={`${doc.docId}:${languageFor(doc.path)}`}
              path={doc.path}
              collab={shared}
              readOnly={!canType}
              metadata={metadata}
              onChange={onChange}
              onClose={onEditorClose}
              onSave={() => void compile()}
              onLocate={() => void syncToPdf()}
              onFind={openSearch}
              review={editorReview}
              proposal={aiDraft.preview}
              spelling={project ? { language: project.spellCheckLanguage, manager: hunspell } : undefined}
              visual={visualMode}
              visualFiles={visualFiles}
              annotations={annotations}
            />
          </div>
        </EditorContextMenu>
      ) : doc ? (
        <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
          {failed ? (
            `Cannot open: ${failed}`
          ) : (
            <>
              <Spinner /> {t('Connecting…')}
            </>
          )}
        </div>
      ) : binaryPath ? (
        <BinaryPreview url={api.fileUrl(projectId, binaryPath)} path={binaryPath} />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
          <FileText className="size-8 opacity-40" />
          {t('Select a file from the tree')}
        </div>
      )}
    </>
  )

  const recompileButton = (inEditor = false) => (
    <Button
      size={compact ? 'icon-sm' : 'sm'}
      onClick={() => void compile()}
      disabled={compiling}
      className={cn(inEditor ? 'mx-0.5 @max-[35rem]/tools:px-2' : '@max-[22rem]/preview:px-2', !compact && 'h-8 text-sm')}
      onMouseDown={e => e.preventDefault()}
      aria-label={t('Recompile')}
      title={target && `${t('Compile target')} · ${target}`}
    >
      {compiling ? <Spinner /> : <Play className="fill-current" />}
      {!compact && <span className={cn('max-w-36 truncate', inEditor ? 'hidden @[35rem]/tools:block' : 'hidden @[29rem]/preview:block')}>
        {compiling ? t('Compiling…') : t('Recompile')}
      </span>}
    </Button>
  )
  const viewSwitch = (
    <ViewSwitch layout={layout} narrow={narrow} compact={compact} agentAvailable={aiAvailable}
      onChange={next => {
        if (next === 'agent') {
          openAi()
          setFocused(true)
          return
        }
        changeLayout(next)
      }}
      onDetach={() => { setFocused(false); detachPdf() }} />
  )
  /** Beside the editor while the PDF isn't: build, and the way to the PDF. */
  const editorTrailing: ReactNode = pdfDetached ? (
    <>
      {recompileButton(true)}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('Show the PDF here')}
            onClick={attachPdf}
          >
            <PanelRightOpen />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t('Show the PDF here')}</TooltipContent>
      </Tooltip>
    </>
  ) : layout === 'editor' ? (
    <>
      {recompileButton(true)}
      {viewSwitch}
    </>
  ) : undefined
  const commands: EditorCommand[] = [
    ...(!compiling ? [
      { label: t('Recompile'), icon: Play, shortcut: shortcut('compile'), run: () => void compile() },
      { label: t('Clean and recompile'), icon: Eraser, run: () => void compile({ clean: true }) },
    ] : []),
    ...(doc && pdfUrl ? [{ label: t('Go to PDF'), icon: LocateFixed, shortcut: shortcut('locate'), run: () => void syncToPdf() }] : []),
    ...(result && !pdfDetached ? [{ label: t('Logs'), icon: ScrollText, run: () => {
      if (layout === 'editor') changeLayout(narrow ? 'pdf' : 'split')
      setBuildPanel('logs')
    } }] : []),
    ...(!compact && !pdfDetached ? [{ label: t('Open the PDF in a new window'), icon: ExternalLink, run: detachPdf }] : []),
    { label: t('Search'), icon: Search, shortcut: shortcut('search'), run: () => openSearch(editor.current?.getSelection()?.text) },
    { label: t('Files'), icon: FolderTree, run: () => openPanel('files') },
    { label: t('References'), icon: Library, run: () => openPanel('references') },
    { label: t('Word count'), icon: WholeWord, run: () => setWordCountOpen(true) },
    { label: t('History'), icon: HistoryIcon, run: () => setHistoryOpen(true) },
    { label: t('Review'), icon: MessageSquareText, run: openReview },
    { label: t('Chat'), icon: MessagesSquare, run: () => openPanel('chat') },
    ...(aiAvailable ? [{ label: t('Agent'), icon: Bot, run: openAi }] : []),
    { label: t('Settings'), icon: Settings2, run: () => setSettingsOpen(true) },
    { label: t('Keyboard shortcuts'), icon: Keyboard, run: () => setShortcutsOpen(true) },
  ]
  const editorPane = (
    <div className="flex h-full min-w-0 flex-col bg-card">
      {doc && shared && (
        <EditorToolbar
          editor={editorHandle}
          latex={latexDoc}
          editable={canType}
          visual={visualMode}
          onVisualChange={changeVisualMode}
          canComment
          symbolsOpen={symbolsOpen && latexDoc}
          onToggleSymbols={() => setSymbolsOpen(v => !v)}
          trailing={editorTrailing}
        />
      )}
      {!(doc && shared) && (
        <div className="flex h-panel-bar shrink-0 items-center gap-1 border-b bg-card px-2 text-sm text-muted-foreground">
          {binaryPath && (
            <>
              <FileImage className="size-4 shrink-0" />
              <span className="truncate font-mono" title={binaryPath}>{binaryPath}</span>
              <Button variant="ghost" size="icon-sm" asChild>
                <a href={api.fileUrl(projectId, binaryPath)} download={binaryPath.split('/').pop()} aria-label={t('Download')} title={t('Download')}>
                  <Download />
                </a>
              </Button>
            </>
          )}
          <div className="ml-auto" />{editorTrailing}
        </div>
      )}
      <FileTabs commands={commands} historyOpen={historyOpen} tabs={tabs.tabs} files={files} visible={layout !== 'pdf'} active={doc?.path ?? binaryPath}
        onOpen={(path, binary, line) => {
          if (compact) openPanel(null)
          if (layout === 'pdf') changeLayout(narrow ? 'editor' : 'split')
          void run(() => open(path, line, binary))
        }} onClose={tabs.close} onMove={tabs.reorder} />
      {doc && shared && editorPrefs.breadcrumbs && <Breadcrumbs path={doc.path} isTexFile={latexDoc} outlineState={outlineState} />}
      <div className="min-h-0 flex-1">{editorBody}</div>
      {latexDoc && canType && (
        <FigureModal
          getView={() => editor.current?.getView()}
          files={files}
          folders={folders}
          canUpload={canEdit}
          fileUrl={path => api.fileUrl(projectId, path)}
          upload={async (path, data) => {
            await api.writeFile(projectId, path, data)
            await refresh()
          }}
        />
      )}
      {symbolsOpen && latexDoc && canType && shared && (
        <div className="h-52 shrink-0">
          <SymbolPalette onClose={() => setSymbolsOpen(false)} />
        </div>
      )}
    </div>
  )

  const previewPane = (
    <section className="@container/preview flex h-full min-w-0 flex-col bg-muted/40">
      <div className="flex h-panel-bar shrink-0 items-center gap-0.5 border-b bg-card px-1 @[24rem]/preview:gap-1 @[24rem]/preview:px-2">
        <ButtonGroup className="shrink-0">
          {recompileButton()}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" aria-label={t('More compile options')} className={cn('relative border-l border-l-primary-foreground/20', !compact && 'size-8')}>
                <ChevronDown />
                {(compileSettings.draft || compileSettings.stopOnFirstError) && (
                  <span className="absolute top-1 right-1 size-1.5 rounded-full bg-amber-300" aria-hidden />
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem disabled={compiling} onSelect={() => void compile()}>
                <Play /> {t('Recompile')}
                <DropdownMenuShortcut>{shortcut('compile')}</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem disabled={compiling} onSelect={() => void compile({ clean: true })}>
                <Eraser /> {t('Clean and recompile')}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!pdfUrl || !doc} onSelect={() => void syncToPdf()}>
                <LocateFixed /> {t('Go to PDF')}
                <DropdownMenuShortcut>{shortcut('locate')}</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem
                checked={compileSettings.autoCompile}
                onCheckedChange={v => setCompileSettings({ autoCompile: v === true })}
                onSelect={e => e.preventDefault()}
              >
                {t('Auto compile')}
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-sm font-normal text-muted-foreground">{t('Compile mode')}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={compileSettings.draft ? 'draft' : 'normal'} onValueChange={v => setCompileSettings({ draft: v === 'draft' })}>
                <DropdownMenuRadioItem value="normal" onSelect={e => e.preventDefault()}>
                  {t('Normal')}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="draft" onSelect={e => e.preventDefault()}>
                  {t('Fast [draft]')}
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-sm font-normal text-muted-foreground">{t('Compile error handling')}</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={compileSettings.stopOnFirstError ? 'stop' : 'continue'}
                onValueChange={v => setCompileSettings({ stopOnFirstError: v === 'stop' })}
              >
                <DropdownMenuRadioItem value="stop" onSelect={e => e.preventDefault()}>
                  {t('Stop on first error')}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="continue" onSelect={e => e.preventDefault()}>
                  {t('Try to compile despite errors')}
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </ButtonGroup>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size={compact ? 'icon-sm' : 'sm'} className="@max-[22rem]/preview:hidden @max-[43rem]/preview:size-8 @max-[43rem]/preview:px-1" onClick={() => void syncToPdf()} disabled={!pdfUrl || !doc} aria-label={t('Go to PDF')}>
              <LocateFixed /> <span className="hidden max-w-20 truncate @[43rem]/preview:block">{t('Locate')}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('Go to PDF')} · {shortcut('locate')}</TooltipContent>
        </Tooltip>
        <div className="ml-auto" />
        {layout !== 'editor' && viewSwitch}
        {pdfUrl && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" asChild>
                <a href={pdfUrl} download={`${project?.name ?? 'output'}.pdf`} aria-label={t('Download PDF')}>
                  <Download />
                </a>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('Download PDF')}</TooltipContent>
          </Tooltip>
        )}
      </div>
      <div className="relative min-h-0 flex-1">
        <PdfViewer ref={pdf} url={pdfUrl} compiling={compiling} onSyncToCode={pos => void syncToCode(pos)} onAskAi={aiAvailable ? askWithQuote : undefined} />
      </div>
      {result && (
        <LogPanel compiling={compiling} stale={previewStale} diagnosticSources={diagnosticSources} panel={buildPanel} onChange={setBuildPanel} result={result} projectId={projectId}
          onJump={(file, line) => {
            if (layout === 'pdf') changeLayout(narrow ? 'editor' : 'split')
            void run(() => open(file, line))
          }} onAskAi={aiAvailable && !aiRunning ? askAiAbout : undefined} canFix={canEdit} />
      )}
    </section>
  )

  const collaboration: RailItem[] = [
    { id: 'review', icon: MessageSquareText, label: t('Review'), active: reviewOpen, count: reviewCount, onClick: () => reviewOpen ? closeNavigation() : openReview() },
    { id: 'chat', icon: MessagesSquare, label: t('Chat'), active: chatOpen, count: chat.unread, onClick: () => chatOpen ? closeNavigation() : openPanel('chat') },
  ]

  const panel = navigation === 'files' ? (
    <div className="flex h-full flex-col bg-sidebar">
      {/* A flex column, so the tree scrolls inside its share instead of running under the outline. */}
      <div className="flex min-h-0 flex-1 flex-col">
        <FileTree
          projectId={projectId}
          downloadUrl={api.downloadUrl(projectId)}
          files={files}
          folders={folders}
          activePath={doc?.path ?? binaryPath}
          peers={peers}
          canEdit={canEdit}
          onOpen={openEntry}
          onCreate={createEntry}
          onMove={moveEntry}
          onDelete={deleteEntry}
          onUpload={uploadFiles}
          linked={linked}
          onAddLinked={setLinkDir}
          onRefreshLinked={refreshLinked}
        />
      </div>
      <OutlinePane isTexFile={!!doc && doc.path.endsWith('.tex')} outlineState={outlineState} expanded={outlineOpen} onToggle={toggleOutline} />
    </div>
  ) : navigation === 'references' ? (
    <ReferencesPanel
      projectId={projectId}
      canEdit={canEdit}
      canType={canType && !!doc && !/\.bib$/i.test(doc.path)}
      bibPaths={files.filter(f => /\.bib$/i.test(f.path)).map(f => f.path)}
      bibSources={bibSources}
      getView={() => editor.current?.getView()}
      onJump={(file, line) => {
        if (compact) openPanel(null)
        if (layout === 'pdf') changeLayout(narrow ? 'editor' : 'split')
        void run(() => open(file, line))
      }}
    />
  ) : navigation === 'search' ? (
    <SearchPanel
      projectId={projectId}
      canReplace={canEdit}
      seed={searchSeed}
      currentPath={doc?.path}
      onOpenMatch={(path, from, to) => {
        if (compact) openPanel(null)
        void run(() => openRange(path, from, to))
      }}
      onClose={closeNavigation}
    />
  ) : aiAvailable && aiOpen ? (
    <AiPanel
      session={ai}
      focus={agentOnly ? {
        project: project?.name ?? '',
        back: () => {
          setFocused(false)
          if (compact) closeNavigation()
          if (layout === 'pdf') changeLayout(narrow ? 'editor' : 'split')
        },
      } : undefined}
      webSearch={!!webSearchChatId}
      onWebSearch={on => setWebChat(on ? chatId : undefined)}
      inputDraft={agentInput}
      readingTurn={readingTurn}
      status={aiStatus!}
      onChoose={chooseAiModel}
      paths={aiPaths}
      quotes={quotes}
      onQuote={askWithQuote}
      onRemoveQuote={index => setQuotes(items => items.filter((_, i) => i !== index))}
      errors={errorCount}
      onSend={async (text, errors, skill) => {
        const sent = await sendToAi(text, { errors, quotes }, undefined, result, skill)
        if (!sent) return false
        setQuotes(items => items.filter(q => !quotes.includes(q)))
        return true
      }}
      onApplied={res => {
        if (res?.compile) {
          showBuild(res.compile)
          if (res.compile.status !== 'success') setBuildPanel('logs')
        }
      }}
      onUndone={res => res && showBuild(res.compile)}
      onOpenFile={openAiFile}
      canEdit={canEdit}
      draft={aiDraft}
      reviewing={aiReviewing}
      setReviewing={setAiReviewing}
    />
  ) : chatOpen ? (
    <ChatPanel
      inputDraft={chatInput}
      projectId={projectId}
      userId={user.id}
      members={members}
      messages={chat.messages}
      hasMore={chat.hasMore}
      error={chat.error}
      onLoadOlder={chat.loadOlder}
      onChanged={() => void chat.refresh()}
    />
  ) : reviewOpen ? (
    <ReviewPanel
      projectId={projectId}
      userId={user.id}
      canEdit={canEdit}
      state={review}
      members={members}
      reload={reloadReview}
      doc={doc}
      live={live}
      lineOf={pos => editor.current?.lineAt(pos) ?? 1}
      focus={reviewFocus}
      draft={draft}
      onDraftDone={closeDraft}
      tracking={tracking}
      reviewer={role === 'reviewer'}
      onSelect={(from, to, id) => {
        if (layout === 'pdf') changeLayout(narrow ? 'editor' : 'split')
        if (compact) openPanel(null)
        editor.current?.selectRange(from, to)
        editor.current?.setActiveReview(id)
      }}
      onOpenFile={(path, line) => {
        if (compact) openPanel(null)
        if (layout === 'pdf') changeLayout(narrow ? 'editor' : 'split')
        void run(() => open(path, line))
      }}
      onHover={id => editor.current?.setActiveReview(id)}
      onClose={() => {
        closeDraft()
        closeNavigation()
      }}
    />
  ) : null

  return (
    <div className="flex h-full flex-col bg-background">
      <header hidden={agentOnly} className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b bg-card px-2 sm:h-14 sm:px-4">
        <Tooltip>
          <TooltipTrigger asChild>
            <a href="#/" aria-label={t('Back to workspace')} className="flex items-center gap-2 justify-self-start rounded-md pr-1">
              <LogoMark className="size-8" />
              <span className="text-lg font-semibold tracking-tight max-sm:hidden">ColTex</span>
            </a>
          </TooltipTrigger>
          <TooltipContent>{t('Back to workspace')}</TooltipContent>
        </Tooltip>

        <div className="flex min-w-0 max-w-[45vw] items-center justify-center gap-1 sm:gap-2">
          <ProjectName name={project?.name} canEdit={canEdit} onRename={name => run(() => update({ name }))} />
          {role === 'viewer' && <Badge variant="secondary" className="shrink-0">{t('Read only')}</Badge>}
          {role === 'reviewer' && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="secondary" className="shrink-0">{t('Reviewing')}</Badge>
              </TooltipTrigger>
              <TooltipContent>{t('You can comment and suggest edits; editors accept or reject them.')}</TooltipContent>
            </Tooltip>
          )}
          {tracking && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="outline" className="hidden shrink-0 gap-1.5 border-emerald-300 md:inline-flex bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <span className="size-1.5 rounded-full bg-emerald-500" /> {t('Tracking changes')}
                </Badge>
              </TooltipTrigger>
              <TooltipContent>
                {role === 'reviewer'
                  ? t('Your edits are recorded as suggestions for the editors.')
                  : t('Your edits are recorded as suggestions. Open Review to switch this.')}
              </TooltipContent>
            </Tooltip>
          )}
          {!failed && <SyncStatus connected={connected} unsynced={unsynced} saveError={!!saveError} hasDoc={!!shared && canType} />}
        </div>

        <div className="flex items-center gap-1.5 justify-self-end">
          <div className="hidden sm:contents">
            <PresenceAvatars peers={peers} />
          </div>
          <Button
            variant="ghost"
            onClick={() => setHistoryOpen(v => !v)}
            aria-pressed={historyOpen}
            aria-label={t('History')}
            className={historyOpen ? 'bg-accent text-accent-foreground hover:bg-accent' : ''}
          >
            <HistoryIcon /> <span className="hidden sm:inline">{t('History')}</span>
          </Button>
          <Button onClick={() => setSharing(true)} aria-label={t('Share')}>
            <UserPlus /> <span className="hidden sm:inline">{t('Share')}</span>
          </Button>
        </div>
      </header>

      {saveError && shared && doc && canType && !failed && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-amber-500/10 px-3 py-2 text-sm">
          <CircleAlert className="size-4 shrink-0" />
          <div className="min-w-36 flex-1 break-words">
            <span role="status">{saveError === 'full' ? t('Server storage is full.') : saveError === 'readonly'
              ? t('Server storage is read-only.') : t('Changes have not been saved.')}</span>
            <details className="text-xs">
              <summary className="cursor-pointer underline underline-offset-2">{t('How to protect your work')}</summary>
              <p className="mt-1 max-w-prose">{t('Download the current text before leaving. The copy excludes comments and revision history. Ask your administrator to check free space and write access.')}</p>
            </details>
          </div>
          <Button variant="outline" size="sm" onClick={() => downloadDraft(doc.path, shared.ytext.toString())}>
            <Download />{t('Download copy')}
          </Button>
          <Button variant="outline" size="sm" disabled={!connected} onClick={shared.retrySave}>{t('Try again')}</Button>
        </div>
      )}
      {tabs.copy && (
        <div role="alert" className="flex flex-wrap items-center gap-2 border-b bg-amber-500/10 px-3 py-2 text-sm">
          <CircleAlert className="size-4 shrink-0" />
          <span className="min-w-36 flex-1 break-words">{t('Unconfirmed edits in {path}. Download a copy before leaving.', { path: tabs.copy.path })}</span>
          <Button variant="outline" size="sm" onClick={() => {
            if (!tabs.copy) return
            downloadDraft(tabs.copy.path, tabs.copy.text)
          }}><Download />{t('Download copy')}</Button>
          <Button variant="ghost" size="icon-xs" onClick={async () => {
            if (await confirmDiscard()) tabs.dismissCopy()
          }} aria-label={t('Discard draft')}><X /></Button>
        </div>
      )}
      <AnimatePresence>
        {error && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="flex items-center gap-2 border-b border-destructive/20 bg-destructive/10 px-3 py-1.5 text-sm text-destructive">
              <CircleAlert className="size-4 shrink-0" />
              <span className="flex-1">{error}</span>
              <Button variant="ghost" size="icon-xs" onClick={() => setError(undefined)} aria-label={t('Dismiss')}>
                <X />
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {historyOpen && (
        <HistoryView
          projectId={projectId}
          canEdit={canEdit}
          onClose={() => setHistoryOpen(false)}
          onRestored={async () => {
            await refresh()
          }}
        />
      )}

      <div className={`min-h-0 flex-1 ${historyOpen ? 'hidden' : 'flex'}`}>
        {!agentOnly && <EditorRail
          items={[
            { id: 'files', icon: FolderTree, label: t('Files'), active: navigation === 'files', onClick: () => navigation === 'files' ? closeNavigation() : openPanel('files') },
            { id: 'search', icon: Search, label: t('Search'), active: navigation === 'search', onClick: () => navigation === 'search' ? closeNavigation() : openPanel('search') },
            {
              id: 'references',
              icon: Library,
              label: t('References'),
              active: navigation === 'references',
              onClick: () => navigation === 'references' ? closeNavigation() : openPanel('references'),
            },
            ...collaboration,
            ...(aiAvailable
              ? [{ id: 'ai', icon: Bot, label: t('Agent'), active: aiOpen, onClick: () => aiOpen ? closeNavigation() : openAi() }]
              : []),
          ]}
          bottom={[
            { id: 'shortcuts', icon: Keyboard, label: t('Shortcuts'), active: shortcutsOpen, onClick: () => setShortcutsOpen(true) },
            { id: 'settings', icon: Settings2, label: t('Settings'), active: settingsOpen, onClick: () => setSettingsOpen(true) },
          ]}
        />}
        <EditorWorkspace agentOnly={agentOnly} compact={compact} tool={navigation} panel={panel}>
          {/* The outer group can shrink before the narrow layout commits. Keep the desktop
              constraints measurable so both collapsible panes never snap to zero together. */}
          <ResizablePanelGroup orientation="horizontal" groupRef={splitGroup} elementRef={splitElement}
            style={{ minWidth: narrow ? 0 : SPLIT_MIN_WIDTH }}
            onLayoutChanged={(sizes, { isUserInteraction }) => {
              // A dock, breakpoint or separate PDF window must not change the saved layout.
              if (!isUserInteraction || narrow || pdfDetached) return
              const next = !sizes.editor ? 'pdf' : !sizes.preview ? 'editor' : 'split'
              if (next === 'split') splitRatio.current = sizes.editor!
              if (next !== layout) changeLayout(next)
            }}>
            <ResizablePanel id="editor" minSize={narrow ? 0 : PANE_MIN_WIDTH} collapsible collapsedSize={0}>
              {/* A collapsed pane stays mounted (state kept) but out of reach of keyboard and screen readers. */}
              <div className="h-full" inert={layout === 'pdf'}>
                {editorPane}
              </div>
            </ResizablePanel>
            {/* Preserve the PDF viewer across layout changes and detaching. */}
            <ResizableHandle withHandle disabled={narrow || pdfDetached} className={narrow || pdfDetached ? 'hidden' : undefined} />
            <ResizablePanel id="preview" minSize={narrow ? 0 : PANE_MIN_WIDTH} collapsible collapsedSize={0}>
              <div className="h-full" inert={layout === 'editor'}>
                {previewPane}
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </EditorWorkspace>
      </div>
      <LinkedFileDialog
        projectId={projectId}
        dir={linkDir}
        existing={new Set(files.map(f => f.path))}
        onClose={() => setLinkDir(undefined)}
        onAdded={path =>
          void run(async () => {
            const tree = await refresh()
            await loadLinked()
            await open(path, undefined, tree.files.find(f => f.path === path)?.binary)
          })
        }
      />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} canComment />
      <ProjectSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        project={project}
        canEdit={canEdit}
        isOwner={role === 'owner'}
        mainDocuments={mainDocuments}
        spellOptions={spellOptions}
        onUpdate={patch => void run(() => update(patch))}
        onWordCount={() => setWordCountOpen(true)}
        onCopy={() => project && openCopyProject(projectId, project.name)}
        onConvert={() => project && openConvert(projectId, project.name)}
      />
      <WordCountDialog
        projectId={projectId}
        rootFile={target}
        openPath={doc?.path}
        language={project?.spellCheckLanguage}
        open={wordCountOpen}
        onOpenChange={setWordCountOpen}
      />
      <ShareDialog
        projectId={projectId}
        projectName={project?.name}
        userId={user.id}
        canManage={role === 'owner'}
        open={sharing}
        onOpenChange={setSharing}
        onChanged={() => void refresh()}
      />
    </div>
  )
}

type RailItem = { id: string; icon: LucideIcon; label: string; active: boolean; count?: number; onClick: () => void }

/** Each tool has a visible label as well as a tooltip for long translations. */
function EditorRail({ items, bottom }: { items: RailItem[]; bottom: RailItem[] }) {
  const button = (item: RailItem) => (
    <Tooltip key={item.id}>
      <TooltipTrigger asChild>
        <button type="button" onClick={item.onClick} aria-pressed={item.active} aria-label={item.label}
          className="relative flex min-h-11 w-full shrink-0 flex-col items-center justify-center gap-1 rounded-lg py-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
          <item.icon className="size-5" strokeWidth={item.active ? 2 : 1.75} />
          <span className="w-full text-center text-[0.625rem] leading-tight font-medium wrap-anywhere sm:text-[0.6875rem]">{item.label}</span>
          {!!item.count && (
            <span className="absolute top-0 right-0 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-primary px-1 text-[0.6875rem] leading-none font-medium text-primary-foreground tabular-nums">
              {item.count}
            </span>
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  )
  return (
    <nav className="editor-rail flex w-16 shrink-0 flex-col gap-1 overflow-y-auto border-r px-0.5 py-2 sm:w-[4.75rem] sm:px-1" aria-label={t('Panels')}>
      {items.map(button)}
      <div className="mt-auto" />
      {bottom.map(button)}
    </nav>
  )
}

const VIEWS = [
  { id: 'editor', icon: Code2, label: tk('Editor only') },
  { id: 'split', icon: Columns2, label: tk('Editor & PDF') },
  { id: 'pdf', icon: FileText, label: tk('PDF only') },
  { id: 'agent', icon: Bot, label: tk('Agent only') },
] as const

/**
 * The editor and PDF layouts, temporary Agent focus, and a separate PDF window.
 */
function ViewSwitch({
  layout,
  narrow,
  compact,
  agentAvailable,
  onChange,
  onDetach,
}: {
  layout: PdfLayout
  agentAvailable: boolean
  narrow: boolean
  compact: boolean
  onChange: (layout: PdfLayout | 'agent') => void
  onDetach: () => void
}) {
  const Icon = VIEWS.find(v => v.id === layout)!.icon
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="ghost" aria-label={t('View')} title={t('View')} className="gap-1 px-2 @max-[22rem]/preview:px-1 @max-[25rem]/tools:px-1">
          <Icon /><ChevronDown className="size-3 @max-[22rem]/preview:hidden @max-[25rem]/tools:hidden" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" collisionPadding={12} className="w-max min-w-64 max-w-[calc(100vw-1.5rem)]">
        <DropdownMenuRadioGroup value={layout} onValueChange={value => onChange(value as PdfLayout | 'agent')}>
          {VIEWS.filter(v => (v.id !== 'split' || !narrow) && (v.id !== 'agent' || agentAvailable)).map(v => (
            <DropdownMenuRadioItem key={v.id} value={v.id}><v.icon />{t(v.label)}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {!compact && <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onDetach}><ExternalLink />{t('Open the PDF in a new window')}</DropdownMenuItem>
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function BinaryPreview({ url, path }: { url: string; path: string }) {
  return (
    <div className="flex h-full flex-col">
      {path.toLowerCase().endsWith('.pdf') ? (
        // The same view as the build's PDF, filling the pane.
        <div className="relative min-h-0 flex-1">
          <PdfViewer url={url} />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-muted p-6">
          {IMAGE_EXT.test(path) ? (
            // On white, as on the page: figures are drawn for paper, and a transparent one
            // would vanish on a dark theme.
            <motion.img
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              src={url}
              alt={path}
              className="max-h-full max-w-full bg-white object-contain shadow-md"
            />
          ) : (
            <p className="text-sm text-muted-foreground">{t('No preview for this file type')}</p>
          )}
        </div>
      )}
    </div>
  )
}

function SyncStatus({ connected, unsynced, saveError, hasDoc }: { connected: boolean; unsynced: boolean; saveError: boolean; hasDoc: boolean }) {
  if (!connected) {
    return (
      <Badge variant="outline" className="shrink-0 gap-1 border-amber-300 text-amber-700 dark:border-amber-500/40 dark:text-amber-300">
        <CloudOff /> <span className="hidden sm:inline">{t('Offline · reconnecting')}</span>
      </Badge>
    )
  }
  if (!hasDoc) return null
  if (saveError) return <Badge role="alert" variant="outline" className="text-destructive"><CloudOff />{t('Save failed · retrying')}</Badge>
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground">
      {unsynced ? <Spinner className="size-3" /> : <CloudCheck className="size-4 text-emerald-700 dark:text-emerald-400" />}
      <span className="hidden sm:inline">{unsynced ? t('Saving…') : t('Saved')}</span>
    </span>
  )
}

/** Everyone else in the project, with the file they have open. */
function PresenceAvatars({ peers }: { peers: Peer[] }) {
  // One avatar per person even if they have several tabs open.
  const people = [...new Map(peers.map(p => [p.user.id, p])).values()]
  if (people.length === 0) return null
  return (
    <div className="mr-1 flex -space-x-1.5" aria-label={t('People in this project')}>
      <AnimatePresence initial={false}>
        {people.slice(0, 5).map(p => (
          <Tooltip key={p.user.id}>
            <TooltipTrigger asChild>
              <motion.span
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0, opacity: 0 }}
                className="flex size-7 items-center justify-center rounded-full text-sm font-semibold text-white ring-2 ring-card"
                style={{ background: p.user.color }}
              >
                <UserAvatar id={p.user.id} name={p.user.name} className="size-7" />
              </motion.span>
            </TooltipTrigger>
            <TooltipContent>
              {p.user.name}
              {p.path ? ` · ${p.path}` : ''}
            </TooltipContent>
          </Tooltip>
        ))}
      </AnimatePresence>
      {people.length > 5 && (
        <span className="flex size-7 items-center justify-center rounded-full bg-muted text-sm ring-2 ring-card">+{people.length - 5}</span>
      )}
    </div>
  )
}
