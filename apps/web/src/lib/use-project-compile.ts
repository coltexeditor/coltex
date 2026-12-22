import { useCallback, useEffect, useRef, useState } from 'react'
import { OUTPUT, type CompileResult } from '@coltex/shared'
import { api } from './api.ts'
import { useCompileSettings } from './compile-settings.ts'

/** Auto compile: build this long after the last edit… */
const AUTO_COMPILE_DELAY_MS = 2000
/** …but no later than this after the first one, while typing goes on. */
const AUTO_COMPILE_MAX_WAIT_MS = 8000

export function useProjectCompile(
  projectId: string, setError: (message?: string) => void, setBuildPanel: (panel: 'logs') => void,
) {
  const [stale, setStale] = useState(false)
  const revision = useRef(0)
  const resolveTarget = useRef<() => string | undefined>(() => undefined)
  const [compiling, setCompiling] = useState(false)
  const [result, setResult] = useState<CompileResult>()
  /** The latest build that produced a PDF: a failed build (e.g. stopped at the first error) keeps the last PDF on screen. */
  const [pdfBuild, setPdfBuild] = useState<CompileResult>()
  const [compileSettings, setCompileSettings] = useCompileSettings(projectId)
  const compileSettingsRef = useRef(compileSettings)
  compileSettingsRef.current = compileSettings

  const showBuild = (r: CompileResult, at = revision.current) => {
    setResult(r)
    if (r.outputFiles.includes(OUTPUT.pdf)) {
      setPdfBuild(r)
      setStale(at !== revision.current)
    } else setStale(true)
  }

  const compilingRef = useRef(false)
  /** Auto compile asked for a build while one was running: build again when it ends. */
  const autoPending = useRef(false)
  // A settings change must take effect even during a build with auto compile off.
  const pendingRoot = useRef<string>(undefined)
  const autoTimer = useRef<number>(undefined)
  const autoSince = useRef(0)

  /**
   * Builds when typing pauses, or at least every AUTO_COMPILE_MAX_WAIT_MS while
   * it goes on. The server folds concurrent requests into one build per project.
   */
  const scheduleAutoCompile = useCallback(() => {
    if (!compileSettingsRef.current.autoCompile) return
    const now = Date.now()
    if (!autoSince.current) autoSince.current = now
    window.clearTimeout(autoTimer.current)
    const delay = Math.max(0, Math.min(AUTO_COMPILE_DELAY_MS, autoSince.current + AUTO_COMPILE_MAX_WAIT_MS - now))
    autoTimer.current = window.setTimeout(() => {
      autoSince.current = 0
      void compileRef.current({ auto: true })
    }, delay)
  }, [])
  const sourceChanged = useCallback(() => {
    revision.current++
    setStale(true)
    scheduleAutoCompile()
  }, [scheduleAutoCompile])

  const cancelScheduled = useCallback(() => {
    window.clearTimeout(autoTimer.current)
    autoSince.current = 0
    autoPending.current = false
  }, [])
  useEffect(() => {
    if (!compileSettings.autoCompile) cancelScheduled()
    return cancelScheduled
  }, [compileSettings.autoCompile, cancelScheduled])

  /** `auto` builds (auto compile, opening the project) don't pull the logs over the PDF. */
  const compile = useCallback(
    async ({ clean = false, auto = false, rootFile }: { clean?: boolean; auto?: boolean; rootFile?: string } = {}): Promise<CompileResult | undefined> => {
      if (compilingRef.current) {
        if (rootFile) pendingRoot.current = rootFile
        else if (auto) autoPending.current = true
        return
      }
      const target = rootFile ?? resolveTarget.current()
      if (!target) {
        if (!auto) setError('No main document found.')
        return
      }
      const at = revision.current
      // A manual compile already includes the edit waiting for its debounce.
      cancelScheduled()
      compilingRef.current = true
      setCompiling(true)
      if (!auto) setError(undefined)
      try {
        const { draft, stopOnFirstError } = compileSettingsRef.current
        const r = await api.compile(projectId, { clean, draft, stopOnFirstError, rootFile: target })
        showBuild(r, at)
        if (r.status !== 'success' && !auto) setBuildPanel('logs')
        return r
      } catch (e) {
        setError((e as Error).message)
      } finally {
        compilingRef.current = false
        setCompiling(false)
        if (pendingRoot.current) {
          const next = pendingRoot.current
          pendingRoot.current = undefined
          void compileRef.current({ rootFile: next, auto: true })
        } else if (autoPending.current) {
          autoPending.current = false
          scheduleAutoCompile()
        }
      }
    },
    [projectId, scheduleAutoCompile, setError, setBuildPanel, cancelScheduled],
  )
  const compileRef = useRef(compile)
  compileRef.current = compile

  return { stale, resolveTarget, sourceChanged, compiling, result, pdfBuild, compileSettings, setCompileSettings, showBuild, compile, scheduleAutoCompile }
}
