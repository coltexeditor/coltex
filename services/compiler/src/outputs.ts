import { constants, createWriteStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { OUTPUT } from '@coltex/shared'

const recorder = 'output.fls'
const names = Object.values(OUTPUT)

/** Take this after syncing sources but before latexmk starts. */
export async function outputTimes(dir: string) {
  const times = new Map<string, bigint>()
  await Promise.all([...names, recorder].map(async name => {
    const stat = await fs.lstat(path.join(dir, name), { bigint: true }).catch(() => undefined)
    if (stat?.isFile()) times.set(name, stat.mtimeNs)
  }))
  return times
}

// The worker can read more than the project's user. Never follow a link out
// of the work directory or wait for a writer on a named pipe.
export async function openOutput(file: string) {
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.nlink !== 1) throw new Error('Not a regular output file')
    return handle
  } catch (error) {
    await handle.close()
    throw error
  }
}

/** TeX records inputs (including a reused .bbl) and outputs of the final pass.
 * These names are evidence of use, never paths to open. */
async function recordedFiles(dir: string) {
  const files = new Set<string>()
  const handle = await openOutput(path.join(dir, recorder)).catch(() => undefined)
  if (!handle) return undefined
  try {
    if ((await handle.stat()).size > 16 * 1024 * 1024) return undefined
    const paths = new Map([...names, 'output.bcf'].map(name => [path.resolve(dir, name), name]))
    for (const match of (await handle.readFile('utf8')).matchAll(/^(?:INPUT|OUTPUT) (.+)$/gm)) {
      const name = paths.get(path.resolve(dir, match[1]!))
      if (name) files.add(name)
    }
  } finally {
    await handle.close()
  }
  // BibTeX/Biber and MakeIndex write their own logs outside the TeX pass.
  if (files.has(OUTPUT.bbl) || files.has('output.bcf')) files.add(OUTPUT.blg)
  if (files.has(OUTPUT.ind) || files.has(OUTPUT.idx)) files.add(OUTPUT.ilg)
  return files
}

/** Snapshot only the outputs of this build, not leftovers from earlier documents. */
export async function collectOutputs(dir: string, dest: string, before: Map<string, bigint>, success: boolean) {
  const after = await outputTimes(dir)
  const changed = (name: string) => after.get(name) !== before.get(name)
  // A successful no-op reuses the previous pass, including its recorder. An
  // aborted run must not inherit its predecessor's bibliography or PDF.
  const recorded = after.has(recorder) && (changed(recorder) || (success && !changed(OUTPUT.log)))
    ? await recordedFiles(dir)
    : undefined
  const copied: string[] = []
  for (const name of names) {
    if (!after.has(name)) continue
    const src = path.join(dir, name)
    const primary = name === OUTPUT.pdf || name === OUTPUT.log || name === OUTPUT.synctex
    // With -g, latexmk may rerun BibTeX or MakeIndex on stale inputs before
    // TeX even reads the new document. A new timestamp alone is not enough.
    if (!success && !changed(name)) continue
    if (!primary && !(recorded ? recorded.has(name) : changed(name))) continue
    const handle = await openOutput(src).catch(() => undefined)
    if (!handle) continue
    const target = path.join(dest, name)
    try {
      await pipeline(handle.createReadStream(), createWriteStream(target, { flags: 'wx' }))
      copied.push(name)
    } finally {
      await handle.close()
    }
  }
  return copied
}
