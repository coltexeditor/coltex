import type { CollabClient } from './lib.ts'

// Keep route cardinality bounded. No cookies, query strings, free-form paths,
// request/response bodies or raw exception messages belong in the samples.
function route(path: string) {
  const value = path.split('?')[0]!
    .replace(/^\/projects\/[^/]+/, '/projects/:project')
    .replace(/\/builds\/[^/]+\//, '/builds/:build/')
    .replace(/\/threads\/[^/]+$/, '/threads/:thread')
    .replace(/\/files\/.+$/, '/files/:file')
  if (/^\/admin\/(?:stats|backup(?:\/run)?)$/.test(value)) return value
  if (/^\/projects\/:project(?:\/(?:files\/:file|compile|history(?:\/commit)?|builds\/:build\/output\.(?:log|blg|bbl|pdf)|review(?:\/threads(?:\/:thread)?|\/changes\/(?:accept|reject))?))?$/.test(value)) return value
  return '/other'
}

type Kind = 'network' | 'body' | '4xx' | '5xx' | 'unexpected'
type Failure = { at: number; method: string; path: string; requestId: string; status: number; kind: Kind; elapsedMs: number }
type Totals = { httpRequests: number; httpErrors: number; http5xx: number }
type Counts = { total: number; ok: number; errors: number; statuses: Record<string, number> }

export class SoakHttp {
  readonly routes: Record<string, Counts> = {}
  readonly failures: Failure[] = []
  readonly errors: Record<Kind, number> = { network: 0, body: 0, '4xx': 0, '5xx': 0, unexpected: 0 }
  private next = 0
  private readonly counters: Totals
  constructor(counters: Totals) { this.counters = counters }

  // Read once from the network here, so a truncated response cannot count as
  // a successful request even when a caller only checks its status.
  measure = async (method: string, path: string, send: () => Promise<Response>) => {
    const at = Date.now(), start = performance.now()
    const key = route(path)
    const stats = this.routes[method + ' ' + key] ??= { total: 0, ok: 0, errors: 0, statuses: {} } as Counts
    let requestId = 'local-' + ++this.next
    let status = 0
    let error: Kind | undefined
    try {
      const res = await send()
      status = res.status
      const id = res.headers.get('x-request-id')
      if (id && /^req-[a-z0-9]{1,32}$/i.test(id)) requestId = id
      if (status >= 500) error = '5xx'
      else if (status >= 400) error = '4xx'
      else if (!res.ok || (method === 'POST' && key.endsWith('/threads') && status !== 201)) error = 'unexpected'
      const data = res.body ? await res.arrayBuffer() : null
      return new Response(data, { status, headers: res.headers })
    } catch (cause) {
      error = status ? 'body' : 'network'
      throw cause
    } finally {
      this.counters.httpRequests++
      stats.total++
      stats.statuses[status] = (stats.statuses[status] ?? 0) + 1
      if (status >= 500) this.counters.http5xx++
      if (error) {
        stats.errors++
        this.errors[error]++
        this.counters.httpErrors++
        const failure = { at, method, path: key, requestId, status, kind: error, elapsedMs: Math.round(performance.now() - start) }
        if (this.failures.length === 50) this.failures.shift()
        this.failures.push(failure)
      } else stats.ok++
    }
  }

  snapshot(limit = 50) {
    return { routes: this.routes, errors: this.errors, failures: this.failures.slice(-limit) }
  }
}


type TimeoutReason = 'ack timeout' | 'receipt timeout'
type LateReceipt = 'saved' | 'failed' | 'closed' | 'watch-error' | 'unconfirmed'
type LateObserver = {
  timeout: (reason: TimeoutReason) => void
  finish: (result: LateReceipt, elapsedMs: number) => void
  graceMs?: number
}

// Keep the original failure at the deadline. An optional observer keeps
// listening for that one revision, without flushing or overlapping watches.
export function watchReceipt(provider: CollabClient['provider'], id: number, start: number, deadlineMs = 15_000, late?: LateObserver) {
  return new Promise<{ ackMs: number; savedMs: number }>((resolve, reject) => {
    let ackMs: number | undefined
    let timeout: TimeoutReason | undefined
    let timer: ReturnType<typeof setTimeout>
    const limit = deadlineMs + (late?.graceMs ?? 10_000)
    const expired = () => {
      if (timeout) return
      timeout = ackMs === undefined ? 'ack timeout' : 'receipt timeout'
      late?.timeout(timeout)
    }
    const finish = (result: LateReceipt, failure?: string) => {
      clearTimeout(timer)
      provider.off('stateless', received)
      provider.off('unsyncedChanges', ack)
      provider.off('close', closed)
      const savedMs = performance.now() - start
      if (savedMs > deadlineMs) expired()
      if (timeout) {
        late?.finish(savedMs > limit ? 'unconfirmed' : result, savedMs)
        reject(new Error(timeout))
      } else if (failure || ackMs === undefined) reject(new Error(failure ?? 'receipt timeout'))
      else resolve({ ackMs, savedMs })
    }
    const closed = () => finish('closed', 'connection closed before receipt')
    const received = ({ payload }: { payload: string }) => {
      if (ackMs === undefined) return
      if (['failed', 'storage-full', 'storage-readonly'].some(code => payload === 'coltex/' + code + ':' + id)) finish('failed', 'failed receipt')
      else if (payload === 'coltex/saved:' + id) finish('saved')
    }
    const ack = () => {
      if (ackMs !== undefined || provider.hasUnsyncedChanges) return
      const elapsed = performance.now() - start
      if (elapsed > deadlineMs) expired()
      if (timeout && (!late || elapsed > limit)) return finish('unconfirmed')
      ackMs = elapsed
      try { provider.sendStateless('coltex/watch:' + id) } catch { finish('watch-error', 'watch failed') }
    }
    timer = setTimeout(() => {
      expired()
      if (!late) return finish('unconfirmed')
      timer = setTimeout(() => finish('unconfirmed'), Math.max(0, limit - (performance.now() - start)))
    }, Math.max(0, deadlineMs - (performance.now() - start)))
    provider.on('stateless', received)
    provider.on('unsyncedChanges', ack)
    provider.on('close', closed)
    ack()
  })
}
