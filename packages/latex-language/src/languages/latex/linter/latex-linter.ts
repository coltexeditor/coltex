// Ported from Overleaf (https://github.com/overleaf/overleaf), AGPL-3.0.
// Upstream: services/web/frontend/js/features/source-editor/languages/latex/linter/latex-linter.ts @ e039ad26c5bf5422eb57b89fc7e57c75055e631d
// See NOTICE at the repository root.

import type { EditorView } from '@codemirror/view'
import type { Diagnostic } from '@codemirror/lint'
import type { Text } from '@codemirror/state'
import { errorsToDiagnostics, type LintError } from './errors-to-diagnostics'
import { mergeCompatibleOverlappingDiagnostics } from './merge-overlapping-diagnostics'

type LintWorkerLike = {
  addEventListener(type: 'message', listener: (event: { data?: { errors?: LintError[] } }) => void): void
  postMessage(message: { text: string }): void
}

type Request = { doc: Text; text: string }
type Cache = { doc: Text; text: string; errors: LintError[] }

export type LatexLinterOptions = {
  /** Tests inject a fake worker; the editor uses the module Worker. */
  createWorker?: () => LintWorkerLike
}

/**
 * Main-thread side of the LaTeX linter. The worker caches its parse of the
 * text; here a document identity cache answers selection-only refreshes (and
 * returns to an unchanged text) locally, re-running the cheap cursor-dependent
 * diagnostic filtering without another Worker round trip.
 */
export function createLatexLinter(options: LatexLinterOptions = {}) {
  let worker: LintWorkerLike | null = null
  let currentView: EditorView | null = null
  let linterPromise: Promise<Diagnostic[]> | null = null
  let queuedRequest: { promise: Promise<Diagnostic[]>; resolve: (value: Diagnostic[]) => void } | null = null
  let currentResolver: ((value: Diagnostic[]) => void) | null = null
  let request: Request | null = null
  let cache: Cache | null = null

  const lintWorker = () => {
    if (!worker) {
      worker = options.createWorker
        ? options.createWorker()
        : (new Worker(new URL('./latex-linter.worker.ts', import.meta.url), { type: 'module' }) as unknown as LintWorkerLike)
      worker.addEventListener('message', onMessage)
    }
    return worker
  }

  const diagnosticsFor = (view: EditorView, errors: LintError[]) => {
    const editorState = view.state
    const cursorPosition = editorState.selection.main.head
    const diagnostics = errorsToDiagnostics(errors, cursorPosition, editorState.doc.length)
    return mergeCompatibleOverlappingDiagnostics(diagnostics)
  }

  const reportLint = (errors: LintError[]) => {
    if (typeof window === 'undefined') return
    const hasLintingError = errors.some(e => e.type !== 'info')
    window.dispatchEvent(new CustomEvent('editor:lint', { detail: { hasLintingError } }))
  }

  function onMessage(event: { data?: { errors?: LintError[] } }) {
    if (!event.data?.errors || !currentView) return
    const errors = event.data.errors
    if (request) {
      cache = { doc: request.doc, text: request.text, errors }
      request = null
    }
    const resolve = currentResolver
    currentResolver = null
    resolve?.(diagnosticsFor(currentView, errors))
    reportLint(errors)
  }

  const runLinter = (view: EditorView, text: string): Promise<Diagnostic[]> => {
    request = { doc: view.state.doc, text }
    lintWorker().postMessage({ text })
    return new Promise<Diagnostic[]>(resolve => {
      currentResolver = resolve
    })
  }

  const start = (view: EditorView): Promise<Diagnostic[]> => {
    const doc = view.state.doc
    const text = doc.toString()
    if (cache && cache.text === text) {
      // Undo/redo or no-op replacements can produce a new Text object with the
      // same text the worker already parsed.
      cache = { doc, text, errors: cache.errors }
      return Promise.resolve(diagnosticsFor(view, cache.errors))
    }
    return runLinter(view, text)
  }

  const processQueue = () => {
    if (!queuedRequest) return
    const deferred = queuedRequest
    queuedRequest = null
    const view = currentView
    if (!view) {
      deferred.resolve([])
      return
    }
    if (cache && cache.doc === view.state.doc) {
      // The response cached the document; only the selection moved while the
      // request was in flight, so cursor-dependent diagnostics can be computed locally.
      deferred.resolve(diagnosticsFor(view, cache.errors))
      return
    }
    linterPromise = start(view).then(result => {
      linterPromise = null
      deferred.resolve(result)
      processQueue()
      return result
    })
  }

  const lint = (view: EditorView): Diagnostic[] | Promise<Diagnostic[]> => {
    currentView = view
    if (cache && cache.doc === view.state.doc) {
      // Selection-only refresh: same Text object, no toString and no Worker call.
      return diagnosticsFor(view, cache.errors)
    }
    if (!linterPromise) {
      linterPromise = start(view).then(result => {
        linterPromise = null
        processQueue()
        return result
      })
      return linterPromise
    }
    if (!queuedRequest) {
      let resolve!: (value: Diagnostic[]) => void
      const promise = new Promise<Diagnostic[]>(r => {
        resolve = r
      })
      queuedRequest = { promise, resolve }
    }
    return queuedRequest.promise
  }

  return { lint }
}

const linter = createLatexLinter()

export const latexLinter = (view: EditorView) => linter.lint(view)
