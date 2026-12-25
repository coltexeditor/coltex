import { eachLimit } from '@coltex/shared'
import { ConflictError } from '../errors.ts'
import type { ProjectContent } from './types.ts'
import { cleanPath } from './paths.ts'

/** Validate the whole tree before writing. Parents precede their children. */
export function projectEntries(files: ReadonlyMap<string, ProjectContent>, folders: Iterable<string>) {
  const directories = new Set<string>()
  const entries = new Map<string, ProjectContent>()
  const addDirectory = (dir: string) => {
    const missing: string[] = []
    while (dir && !directories.has(dir)) {
      missing.push(dir)
      dir = dir.slice(0, Math.max(0, dir.lastIndexOf('/')))
    }
    for (const parent of missing.reverse()) directories.add(parent)
  }
  const explicit = [...folders].map(cleanPath)
  for (const folder of explicit) addDirectory(folder)
  for (const [name, content] of files) {
    const p = cleanPath(name)
    if (entries.has(p)) throw new ConflictError(`Duplicate file: ${p}`)
    entries.set(p, content)
    if (p.includes('/')) addDirectory(p.slice(0, p.lastIndexOf('/')))
  }
  for (const p of entries.keys()) {
    if (directories.has(p)) throw new ConflictError(`${p} is both a file and a folder`)
  }
  return { directories, explicit, entries }
}

/** Stop starting writes after the first error. Drain the in-flight writes before rollback. */
export async function writeProjectEntries<T>(items: T[], write: (item: T) => Promise<void>, concurrency = 8) {
  const errors: unknown[] = []
  await eachLimit(items, concurrency, async item => {
    if (errors.length) return
    try {
      await write(item)
    } catch (err) {
      errors.push(err)
    }
  })
  if (errors.length) throw errors[0]
}
