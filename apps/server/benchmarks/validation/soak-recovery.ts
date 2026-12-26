// Read-only follow-up on the isolated soak stack. The original timeout
// remains a failure. Never force a save or expose the writer's token.
type Key = 'a' | 'b'
type Observation = { disk: string | null; database: string | null }
type Probe = {
  kind: 'autosave' | 'ack timeout' | 'receipt timeout'
  document: Key; slot: number; writer: number; start: number
}
type Evidence = Omit<Probe, 'start'> & {
  at: number; diskMs?: number; databaseMs?: number
  outcome: 'pending' | 'both' | 'superseded' | 'unconfirmed'
  readErrors: number; receipt?: string; receiptMs?: number
}

export class SoakRecovery {
  private readonly details: Evidence[] = []
  private readonly counts: Record<string, number> = {}
  private readonly reads = new Map<Key, { at: number; result: Promise<Observation> }>()
  private readonly read: (key: Key) => Promise<Observation>
  private readonly interval: number
  private readonly limit: number

  constructor(read: (key: Key) => Promise<Observation>, interval = 1000, limit = 25_000) {
    this.read = read
    this.interval = interval
    this.limit = limit
  }

  private count(name: string) { this.counts[name] = (this.counts[name] ?? 0) + 1 }

  // Concurrent timeouts share one pair of reads per document per interval.
  private sample(key: Key) {
    const current = this.reads.get(key)
    const at = performance.now()
    if (current && at - current.at < this.interval) return current.result
    const result = this.read(key).catch(() => ({ disk: null, database: null }))
    const entry = { at: Infinity, result }
    this.reads.set(key, entry)
    void result.then(() => {
      entry.at = performance.now()
      setTimeout(() => {
        if (this.reads.get(key) === entry) this.reads.delete(key)
      }, this.interval).unref()
    })
    return result
  }

  follow(probe: Probe, token: string, current: () => boolean) {
    const { start, ...fields } = probe
    const record: Evidence = { ...fields, at: Date.now(), outcome: 'pending', readErrors: 0 }
    if (this.details.length < 64) this.details.push(record)
    this.count(probe.kind)
    const finish = (receipt: string, elapsed: number) => {
      record.receipt = receipt
      record.receiptMs = Math.round(elapsed)
      this.count('receipt-' + receipt)
    }
    const observe = async () => {
      const matches = (value: string | null) => value?.slice(probe.slot, probe.slot + token.length) === token
      while (current() && performance.now() - start < this.limit) {
        const { disk, database } = await this.sample(probe.document)
        const elapsed = performance.now() - start
        if (!current() || elapsed > this.limit) break
        if (disk === null || database === null) { record.readErrors++; this.count('readErrors') }
        if (matches(disk)) record.diskMs ??= Math.round(elapsed)
        if (matches(database)) record.databaseMs ??= Math.round(elapsed)
        if (matches(disk) && matches(database)) {
          record.outcome = 'both'
          this.count('both')
          return
        }
        await new Promise(resolve => setTimeout(resolve, Math.min(this.interval, this.limit - elapsed)))
      }
      record.outcome = current() ? 'unconfirmed' : 'superseded'
      this.count(record.outcome)
    }
    return { done: observe(), finish }
  }

  snapshot() {
    return { counts: { ...this.counts }, details: this.details.map(d => ({ ...d })) }
  }
}
