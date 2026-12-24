import { eachLimit } from '@coltex/shared'
import { NotFoundError } from '../errors.ts'
import type { ProjectStore } from './types.ts'

export type StorageTotalsValue = { bytes: number; files: number }
type CachedTotals = StorageTotalsValue & { at: number }

export type StorageTotalsOptions = {
  listProjects: () => Promise<{ id: string }[]>
  store: Pick<ProjectStore, 'listTree'>
  /** How long a successful scan serves the overview without rescanning. */
  ttlMs?: number
  /** Project trees inspected at the same time. */
  concurrency?: number
  now?: () => number
}

const DEFAULT_TTL_MS = 60_000
const DEFAULT_CONCURRENCY = 4

/**
 * Counts files and bytes across projects for the admin overview. Concurrent
 * callers share one scan; an expired snapshot is refreshed in the background
 * while still serving the last successful result. A failed or incomplete scan
 * never replaces that snapshot and is retried on the next request.
 */
export class StorageTotals {
  private readonly listProjects: StorageTotalsOptions['listProjects']
  private readonly store: StorageTotalsOptions['store']
  private readonly ttlMs: number
  private readonly concurrency: number
  private readonly now: () => number
  private cached?: CachedTotals
  private pending?: Promise<StorageTotalsValue>

  constructor(opts: StorageTotalsOptions) {
    this.listProjects = opts.listProjects
    this.store = opts.store
    this.ttlMs = opts.ttlMs ?? DEFAULT_TTL_MS
    this.concurrency = opts.concurrency ?? DEFAULT_CONCURRENCY
    this.now = opts.now ?? Date.now
  }

  /** Latest totals. An expired cached value is returned immediately while a refresh runs. */
  get(): Promise<StorageTotalsValue> {
    const now = this.now()
    if (this.cached && now - this.cached.at < this.ttlMs) {
      return Promise.resolve({ bytes: this.cached.bytes, files: this.cached.files })
    }
    if (this.cached) {
      void this.refresh().catch(() => {})
      return Promise.resolve({ bytes: this.cached.bytes, files: this.cached.files })
    }
    return this.refresh()
  }

  /** Start (or join) a scan now; resolves with the scan's totals even when it was incomplete. */
  refresh(): Promise<StorageTotalsValue> {
    if (this.pending) return this.pending
    const task = this.scan()
      .then(result => {
        const value = { bytes: result.bytes, files: result.files }
        if (result.complete) this.cached = { at: this.now(), ...value }
        return value
      })
      .finally(() => {
        if (this.pending === task) this.pending = undefined
      })
    this.pending = task
    return task
  }

  private async scan(): Promise<StorageTotalsValue & { complete: boolean }> {
    const rows = await this.listProjects()
    let bytes = 0
    let files = 0
    let complete = true
    await eachLimit(rows, this.concurrency, async ({ id }) => {
      try {
        // A single file can disappear between readdir and stat. Retry that
        // project once; only the next project listing can confirm deletion.
        const tree = await this.store.listTree(id).catch(err => {
          if (err instanceof NotFoundError) return this.store.listTree(id)
          throw err
        })
        for (const f of tree.files) {
          bytes += f.size
          files++
        }
      } catch {
        complete = false
      }
    })
    return { bytes, files, complete }
  }
}
