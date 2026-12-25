import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api } from '../lib/api.ts'
import { searchFiles, type SearchOptions, type SearchResult, type SearchWorkerRequest, type SearchWorkerResponse } from './project-search.ts'

type Corpus = {
  projectId: string
  version?: string
  skippedEncoding?: string[]
  files: { path: string; content: string }[]
  revisions: Map<string, string | undefined>
}

type WorkerState = {
  worker: Worker
  /** The corpus currently loaded inside the worker, or undefined until a load message is sent. */
  corpus?: Corpus
  /** Rejects the active request when the worker crashes; idle workers are simply dropped. */
  fail?: (error: Error) => void
}

function dropWorker(workers: { current: WorkerState | undefined }, state: WorkerState) {
  state.worker.terminate()
  if (workers.current === state) workers.current = undefined
}

/** Reuse an idle worker; terminate it immediately while it is matching a superseded search. */
function searchInWorker(
  corpus: Corpus,
  options: SearchOptions,
  signal: AbortSignal,
  workers: { current: WorkerState | undefined },
  requestId: number,
): Promise<SearchResult> {
  if (signal.aborted) return Promise.reject(new Error('Search cancelled'))
  const fallback = () => new Promise<SearchResult>((resolve, reject) => {
    queueMicrotask(() => {
      if (signal.aborted) reject(new Error('Search cancelled'))
      else {
        try {
          resolve(searchFiles(corpus.files, options))
        } catch (err) {
          reject(err)
        }
      }
    })
  })
  if (typeof Worker === 'undefined') return fallback()
  let state = workers.current
  if (!state) {
    try {
      const worker = new Worker(new URL('./search.worker.ts', import.meta.url), { type: 'module' })
      const created: WorkerState = { worker }
      worker.onerror = event => {
        const fail = created.fail
        created.fail = undefined
        dropWorker(workers, created)
        fail?.(new Error(event.message || 'Search failed'))
      }
      state = created
      workers.current = state
    } catch {
      return fallback()
    }
  }
  const active = state
  return new Promise((resolve, reject) => {
    let settled = false
    const cleanup = () => {
      signal.removeEventListener('abort', onAbort)
      active.worker.onmessage = null
      active.fail = undefined
    }
    const finish = (action: () => void, keep: boolean) => {
      if (settled) return
      settled = true
      cleanup()
      if (!keep) dropWorker(workers, active)
      action()
    }
    const onAbort = () => finish(() => reject(new Error('Search cancelled')), false)
    active.fail = error => finish(() => reject(error), false)
    signal.addEventListener('abort', onAbort, { once: true })
    active.worker.onmessage = (event: MessageEvent<SearchWorkerResponse>) => {
      const data = event.data
      if (data.id !== requestId) return
      if ('error' in data) finish(() => reject(new Error(data.error)), true)
      else finish(() => resolve(data.result), true)
    }
    try {
      const request: SearchWorkerRequest = { id: requestId, options, limit: 2000 }
      // Only send the project's text when this worker does not have the newest corpus.
      if (active.corpus !== corpus) {
        request.files = corpus.files
        active.corpus = corpus
      }
      active.worker.postMessage(request)
    } catch (err) {
      finish(() => reject(err), false)
    }
  })
}

/** A search owns its timer, response and any pending replacement confirmation.
 * Changing an option invalidates all three before the next user interaction. */
export function useProjectSearch(projectId: string, options: SearchOptions) {
  const [result, setResult] = useState<SearchResult & { revisions: Corpus['revisions']; skippedEncoding?: string[] }>()
  const [error, setError] = useState<string>()
  const [replacing, setReplacing] = useState(false)
  const [loading, setLoading] = useState(false)
  const timer = useRef<number>(undefined)
  const current = useRef<AbortController | undefined>(undefined)
  const worker = useRef<WorkerState | undefined>(undefined)
  const requestId = useRef(0)
  /** The last corpus fetched for this panel, with the server's metadata version. */
  const cache = useRef<Corpus | undefined>(undefined)

  const cancel = useCallback(() => {
    window.clearTimeout(timer.current)
    current.current?.abort()
    current.current = undefined
  }, [])

  const run = useCallback(async (force = false) => {
    if (!options.query || replacing) return
    cancel()
    const controller = new AbortController()
    current.current = controller
    const { signal } = controller
    const id = ++requestId.current
    setLoading(true)
    setError(undefined)
    setResult(undefined)
    try {
      const cached = !force && cache.current?.projectId === projectId ? cache.current : undefined
      const response = await api.projectSources(projectId, 'text', signal, cached?.version)
      if (signal.aborted) return
      let corpus = cached
      if (!corpus || !response.notModified || response.version !== corpus.version) {
        // Reuse revisions with their text, without cloning them into each worker message.
        const revisions = new Map(response.files.map(f => [f.path, f.revision]))
        const files = response.files.map(({ path, content }) => ({ path, content }))
        corpus = { projectId, version: response.version, skippedEncoding: response.skippedEncoding, files, revisions }
        cache.current = corpus
      }
      const matched = await searchInWorker(corpus, options, signal, worker, id)
      if (!signal.aborted) setResult({ ...matched, revisions: corpus.revisions, skippedEncoding: corpus.skippedEncoding })
    } catch (e) {
      if (!signal.aborted) setError((e as Error).message)
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }, [projectId, options, replacing, cancel])

  useLayoutEffect(() => {
    setResult(undefined)
    setError(undefined)
    setLoading(false)
    if (options.query && !replacing) timer.current = window.setTimeout(run, 300)
    return () => {
      window.clearTimeout(timer.current)
      current.current?.abort()
      current.current = undefined
    }
  }, [run, replacing])

  // The cached corpus and worker belong to one project and are released when switching or closing search.
  useEffect(() => {
    cache.current = undefined
    return () => {
      cache.current = undefined
      worker.current?.worker.terminate()
      worker.current = undefined
      requestId.current++
    }
  }, [projectId])

  return { result, error, run, replacing, setReplacing, loading, signal: current.current?.signal }
}
