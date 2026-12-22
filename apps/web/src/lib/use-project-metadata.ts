import { useCallback, useEffect, useRef, useState } from 'react'
import { eachLimit, METADATA_BATCH_BYTES, METADATA_BATCH_FILES, METADATA_SOURCE, type FileEntry } from '@coltex/shared'
import { METADATA_OUTDATED_EVENT, MetadataCache, buildProjectMetadata, loadPackageCommands, type Metadata, type PackageCommands } from '@coltex/latex-language'
import { CompileTargets } from './compile-target.ts'
import { api } from './api.ts'

const REBUILD_DELAY_MS = 300
type Source = { path: string; size: number; sig: string; before: string | undefined }

function groupSources(files: Source[]) {
  const batches: Source[][] = []
  let bytes = 0
  for (const file of files) {
    if (!batches.length || batches.at(-1)!.length >= METADATA_BATCH_FILES || bytes + file.size > METADATA_BATCH_BYTES) {
      batches.push([])
      bytes = 0
    }
    batches.at(-1)!.push(file)
    bytes += file.size
  }
  return batches
}

/**
 * Project-wide completion metadata, built on the client from the project's
 * sources. Contents are fetched once per file and kept current with the open
 * document; the metadata is rebuilt when files change or an edit touches
 * \label, \usepackage, … (signalled by the editor's metadata extension).
 */
export function useProjectMetadata(projectId: string, files: FileEntry[]) {
  const [targets] = useState(() => new CompileTargets())
  const [targetRevision, setTargetRevision] = useState(0)
  const [indexed, setIndexed] = useState<FileEntry[]>()
  const targetTimer = useRef<number>(undefined)
  const contents = useRef(new Map<string, string>())
  const [metadata, setMetadata] = useState<Metadata>()
  const [cache] = useState(() => new MetadataCache())
  const [bibSources, setBibSources] = useState<{ path: string; content: string }[]>([])
  const timer = useRef<number>(undefined)
  const filesRef = useRef(files)
  filesRef.current = files
  /** Commands of the packages the project uses (Overleaf's package mapping, loaded once). */
  const packageCommands = useRef<PackageCommands>(undefined)

  const rebuild = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      setMetadata(buildProjectMetadata(filesRef.current, contents.current, packageCommands.current, cache))
      // Editing a label should not reparse an unchanged reference library.
      const sources = [...contents.current].filter(([path]) => /\.bib$/i.test(path)).map(([path, content]) => ({ path, content }))
      setBibSources(prev => prev.length === sources.length && prev.every((s, i) =>
        s.path === sources[i]!.path && s.content === sources[i]!.content) ? prev : sources)
    }, REBUILD_DELAY_MS)
  }, [cache])

  /** Size and modification time of each file as last read, to notice changes made elsewhere. */
  const signatures = useRef(new Map<string, string>())

  // Fetch new and changed files (e.g. a .bib a DOI was added to) and forget deleted ones.
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const wanted = new Map(
      files.filter(f => !f.binary && METADATA_SOURCE.test(f.path)).map(f =>
        [f.path, { size: f.size, sig: `${f.size}:${f.modifiedAt ?? ''}:${f.version ?? ''}` }]),
    )
    for (const path of contents.current.keys()) {
      if (!wanted.has(path)) {
        contents.current.delete(path)
        targets.remove(path)
        signatures.current.delete(path)
      }
    }
    const stale = [...wanted].filter(([path, { sig }]) => !contents.current.has(path) || signatures.current.get(path) !== sig)
      .map(([path, data]) => ({ path, ...data, before: contents.current.get(path) }))

    // Two requests, at most three storage reads each. Never overwrite an open
    // document if it changed while the batch was queued or in flight.
    void eachLimit(groupSources(stale), 2, async batch => {
      if (signal.aborted) return
      const received = new Map<string, string>()
      if (batch.length > 1) {
        try {
          const { files } = await api.readSources(projectId, batch.map(f => f.path), signal)
          for (const file of files) received.set(file.path, file.content)
        } catch {
          // Fall back to individual reads when connected to an older server.
        }
      }
      for (const { path, sig, before } of batch) {
        if (signal.aborted) return
        try {
          const text = received.get(path) ?? await api.readText(projectId, path, signal)
          if (signal.aborted) return
          if (contents.current.get(path) === before) {
            contents.current.set(path, text)
            targets.update(path, text)
          }
          signatures.current.set(path, sig)
        } catch {
          // Unreadable files are retried on the next tree update.
        }
      }
    }).then(() => {
      if (!signal.aborted) {
        rebuild()
        setIndexed(files)
        setTargetRevision(n => n + 1)
      }
    })
    return () => controller.abort()
  }, [projectId, files, rebuild, targets])

  useEffect(() => {
    let cancelled = false
    loadPackageCommands().then(
      mapping => {
        if (cancelled) return
        packageCommands.current = mapping
        rebuild()
      },
      () => {
        // Completions still work without package commands.
      },
    )
    return () => {
      cancelled = true
    }
  }, [rebuild])

  useEffect(() => {
    window.addEventListener(METADATA_OUTDATED_EVENT, rebuild)
    return () => {
      window.clearTimeout(timer.current)
      window.clearTimeout(targetTimer.current)
      window.removeEventListener(METADATA_OUTDATED_EVENT, rebuild)
    }
  }, [rebuild])

  /** Report the open document's latest text (no rebuild unless metadata-relevant lines changed). */
  const updateContent = useCallback((path: string, text: string) => {
    if (!METADATA_SOURCE.test(path) || text === contents.current.get(path)) return
    contents.current.set(path, text)
    if (/\.(tex|ltx)$/i.test(path)) {
      targets.update(path, text)
      window.clearTimeout(targetTimer.current)
      targetTimer.current = window.setTimeout(() => setTargetRevision(n => n + 1), REBUILD_DELAY_MS)
    }
    // The LaTeX metadata extension doesn't run in a BibTeX editor.
    if (/\.bib$/i.test(path)) rebuild()
  }, [rebuild, targets])

  /** The file and 1-based line of \label{label}, from the contents read for completions. */
  const findLabel = useCallback((label: string): { path: string; line: number } | undefined => {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`^[^%\\n]*?\\\\label\\s*\\{\\s*${escaped}\\s*\\}`, 'm')
    for (const [path, text] of contents.current) {
      if (!/\.(tex|ltx)$/i.test(path)) continue
      const m = re.exec(text)
      if (m) return { path, line: text.slice(0, m.index + m[0].length).split('\n').length }
    }
    return undefined
  }, [])

  return { targets, targetRevision, targetsReady: indexed === files, metadata, updateContent, findLabel, bibSources }
}
