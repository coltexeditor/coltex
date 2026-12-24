/**
 * Bounded cache of whether an exact persisted Yjs state contains review data.
 * Keys include project, document and a cryptographic hash of the state bytes,
 * so any state change misses; only a boolean is remembered, never review data
 * or authorization results. Concurrent identical checks share one promise.
 */
type Owner = {
  kind: 'owner'
  promise: Promise<boolean>
  settle(value: boolean): void
  fail(error: unknown): void
}
type Lookup = { kind: 'value'; value: boolean } | { kind: 'wait'; promise: Promise<boolean> } | Owner

export class ReviewPresenceCache {
  private readonly values = new Map<string, boolean>()
  private readonly pending = new Map<string, Promise<boolean>>()
  private readonly limit: number

  constructor(limit = 4096) {
    this.limit = limit
  }

  lookup(key: string): Lookup {
    const value = this.values.get(key)
    if (value !== undefined) {
      // Refresh LRU order.
      this.values.delete(key)
      this.values.set(key, value)
      return { kind: 'value', value }
    }
    const waiting = this.pending.get(key)
    if (waiting) return { kind: 'wait', promise: waiting }
    let resolve!: (value: boolean) => void
    let reject!: (error: unknown) => void
    const promise = new Promise<boolean>((ok, fail) => {
      resolve = ok
      reject = fail
    })
    // Owners settle through settle/fail; keep the shared promise handled even
    // if there are no waiters while an owner reports an error.
    void promise.catch(() => {})
    this.pending.set(key, promise)
    let settled = false
    return {
      kind: 'owner',
      promise,
      settle: value => {
        if (settled) return
        settled = true
        this.pending.delete(key)
        // The owner may have read a live document or a different digest.
        // Only the caller knows which bytes (if any) were actually decoded.
        resolve(value)
      },
      fail: error => {
        if (settled) return
        settled = true
        this.pending.delete(key)
        reject(error)
      },
    }
  }

  /** Record a result for a key after validating the actual state hash. */
  remember(key: string, value: boolean): void {
    this.values.delete(key)
    this.values.set(key, value)
    if (this.values.size > this.limit) {
      const oldest = this.values.keys().next().value
      if (oldest !== undefined) this.values.delete(oldest)
    }
  }
}
