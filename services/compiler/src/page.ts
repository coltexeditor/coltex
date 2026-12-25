import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { OUTPUT, type PageJob } from '@coltex/shared'
import { childEnv, outputReader, runAs, type User } from './sandbox.ts'

const TIMEOUT_MS = 20_000
/** A page image larger than this isn't sent (a model takes a few megabytes at most). */
const MAX_PNG = 6 * 1024 * 1024

/** Read published files with the project group and a separate process UID. Failures yield nothing. */
function run(cmd: string, args: string[], cwd: string, user: User): Promise<Buffer | undefined> {
  return new Promise(resolve => {
    execFile(cmd, args, { cwd, timeout: TIMEOUT_MS, encoding: 'buffer', maxBuffer: MAX_PNG, env: childEnv({ HOME: cwd }), ...runAs(user) }, (err, stdout) =>
      resolve(err ? undefined : stdout),
    )
  })
}

// A published build is immutable. Share pdfinfo across concurrent requests
// for its pages, keeping only counts (never the images) for recent builds.
const counts = new Map<string, Promise<number>>()
const MAX_BUILDS = 32

async function pageCount(pdf: string, dir: string, user: User): Promise<number> {
  // A build may have been pruned since the previous request.
  if (!(await fs.lstat(pdf).catch(() => undefined))?.isFile()) {
    counts.delete(pdf)
    return 0
  }
  const cached = counts.get(pdf)
  if (cached) return cached
  const count = run('pdfinfo', [pdf], dir, user).then(info => {
    const text = info?.toString('utf8') ?? ''
    return Number(/^Pages:\s+(\d+)/m.exec(text)?.[1] ?? 0)
  })
  if (counts.size >= MAX_BUILDS) counts.delete(counts.keys().next().value!)
  counts.set(pdf, count)
  const pages = await count
  if (!pages && counts.get(pdf) === count) counts.delete(pdf)
  return pages
}

/** One page of a build's PDF as a PNG (pdftoppm), with the page count. */
export async function renderPage(job: PageJob, dirs: { outputsDir: string }): Promise<{ pages: number; png: Buffer | null }> {
  const dir = path.join(dirs.outputsDir, job.projectId, job.buildId)
  const pdf = path.join(dir, OUTPUT.pdf)
  const user = outputReader(job.projectId)
  const pages = await pageCount(pdf, dir, user)
  if (!pages || job.page > pages) return { pages, png: null }
  const page = String(job.page)
  // Without an output name pdftoppm writes the image to stdout.
  const png = await run('pdftoppm', ['-png', '-singlefile', '-f', page, '-l', page, '-r', String(job.dpi), pdf], dir, user)
  return { pages, png: png?.length ? png : null }
}
