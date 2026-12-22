import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { api } from '../lib/api.ts'
import { searchFiles, type SearchOptions } from './project-search.ts'

/** A search owns its timer, response and any pending replacement confirmation.
 * Changing an option invalidates all three before the next user interaction. */
export function useProjectSearch(projectId: string, options: SearchOptions) {
  const [result, setResult] = useState<ReturnType<typeof searchFiles>>()
  const [error, setError] = useState<string>()
  const [replacing, setReplacing] = useState(false)
  const [loading, setLoading] = useState(false)
  const timer = useRef<number>(undefined)
  const current = useRef<AbortController | undefined>(undefined)

  const run = useCallback(async () => {
    if (!options.query || replacing) return
    window.clearTimeout(timer.current)
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    const { signal } = controller
    setLoading(true)
    setError(undefined)
    setResult(undefined)
    try {
      const { files } = await api.projectSources(projectId, 'text', signal)
      if (!signal.aborted) setResult(searchFiles(files, options))
    } catch (e) {
      if (!signal.aborted) setError((e as Error).message)
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }, [projectId, options, replacing])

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
  }, [run])

  return { result, error, run, replacing, setReplacing, loading, signal: current.current?.signal }
}
