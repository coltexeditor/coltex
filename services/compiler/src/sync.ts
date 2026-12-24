import { randomUUID } from 'node:crypto'
import type { Stats } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { eachLimit } from '@coltex/shared'

const MANIFEST = '.coltex-manifest.json'
/** Bounded file-system concurrency: enough to hide syscall latency without exhausting descriptors. */
const DIR_CONCURRENCY = 8
const STAT_CONCURRENCY = 16
const COPY_CONCURRENCY = 8

type Manifest = Record<string, { size: number; mtimeMs: number }>

/** Run bounded work, stop starting new items after an error, and wait for in-flight operations before throwing. */
async function runLimit<T>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<void>): Promise<void> {
  if (!items.length) return
  let failed: unknown
  await eachLimit(items, limit, async (item, index) => {
    if (failed) return
    try {
      await fn(item, index)
    } catch (err) {
      failed ??= err
    }
  })
  if (failed) throw failed
}

async function walk(dir: string, base = dir): Promise<string[]> {
  const files: string[] = []
  let dirs = [dir]
  while (dirs.length) {
    const current = dirs
    dirs = []
    const foundFiles: string[][] = new Array(current.length)
    const foundDirs: string[][] = new Array(current.length)
    await runLimit(current, DIR_CONCURRENCY, async (d, index) => {
      const entries = await fs.readdir(d, { withFileTypes: true })
      const hereFiles: string[] = []
      const hereDirs: string[] = []
      for (const entry of entries) {
        // Skip files the server is still writing (atomic write via rename).
        if (entry.name.endsWith('.coltex-tmp')) continue
        const full = path.join(d, entry.name)
        if (entry.isDirectory()) hereDirs.push(full)
        else if (entry.isFile()) hereFiles.push(full)
      }
      foundFiles[index] = hereFiles
      foundDirs[index] = hereDirs
    })
    for (let i = 0; i < current.length; i++) {
      for (const file of foundFiles[i]!) files.push(path.relative(base, file))
      dirs.push(...foundDirs[i]!)
    }
  }
  return files
}

async function readManifest(workDir: string): Promise<{ manifest: Manifest; valid: boolean }> {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(workDir, MANIFEST), 'utf8')) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { manifest: {}, valid: false }
    return { manifest: raw as Manifest, valid: true }
  } catch {
    return { manifest: {}, valid: false }
  }
}

/**
 * Mirror project sources into the compile directory.
 *
 * Only source files are tracked in the manifest, so intermediate files produced
 * by previous runs (.aux, .bbl, .toc, ...) survive and speed up the next build,
 * while sources deleted from the project are removed here too.
 */
export async function syncProject(srcDir: string, workDir: string): Promise<void> {
  await fs.mkdir(workDir, { recursive: true })
  const { manifest: previous, valid: manifestValid } = await readManifest(workDir)

  const paths = await walk(srcDir)
  const stats = new Array<Stats | undefined>(paths.length)
  await runLimit(paths, STAT_CONCURRENCY, async (rel, index) => {
    stats[index] = await fs.stat(path.join(srcDir, rel))
  })

  const next: Manifest = {}
  const changed: string[] = []
  for (let i = 0; i < paths.length; i++) {
    const rel = paths[i]!
    const stat = stats[i]!
    next[rel] = { size: stat.size, mtimeMs: stat.mtimeMs }
    const prev = previous[rel]
    if (!prev || prev.size !== stat.size || prev.mtimeMs !== stat.mtimeMs) changed.push(rel)
  }

  const removed = Object.keys(previous).filter(rel => !(rel in next))
  if (manifestValid && !changed.length && !removed.length) return

  // A failed batch can still finish sibling copies. The old manifest cannot
  // clean up newly added sources if they disappear before the next attempt.
  const added: string[] = []
  const tmp = path.join(workDir, `${MANIFEST}.${randomUUID()}.coltex-tmp`)
  try {
    await runLimit(changed, COPY_CONCURRENCY, async rel => {
      const dest = path.join(workDir, rel)
      await fs.mkdir(path.dirname(dest), { recursive: true })
      await fs.copyFile(path.join(srcDir, rel), dest)
      if (!Object.hasOwn(previous, rel)) added.push(dest)
    })
    await runLimit(removed, COPY_CONCURRENCY, rel => fs.rm(path.join(workDir, rel), { force: true }))
    await fs.writeFile(tmp, JSON.stringify(next), { flag: 'wx' })
    await fs.rename(tmp, path.join(workDir, MANIFEST))
  } catch (error) {
    // runLimit has drained all in-flight operations. Only remove new sources,
    // leaving tracked files and unrelated build intermediates alone.
    const errors = [error]
    await eachLimit([...added, tmp], COPY_CONCURRENCY, async file => {
      try {
        await fs.rm(file, { force: true })
      } catch (cleanupError) {
        errors.push(cleanupError)
      }
    })
    if (errors.length > 1) throw new AggregateError(errors, 'Source sync and cleanup failed')
    throw error
  }
}
