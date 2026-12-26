import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'

// A journal can be published or retired between readdir and stat. Only a
// vanished entry is benign. Do not include project IDs or file names.
export async function journalSample(root: string) {
  let files = 0, reviewFiles = 0, oldestMs = 0
  const entry = async (file: string, review: boolean) => {
    const stat = await fs.lstat(file).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!stat) return
    assert.ok(stat.isFile())
    files++
    if (review) reviewFiles++
    oldestMs = Math.max(oldestMs, Date.now() - stat.mtimeMs)
  }
  for (const item of await fs.readdir(root, { withFileTypes: true })) {
    const file = path.join(root, item.name)
    if (item.isFile()) await entry(file, false)
    else {
      assert.ok(item.isDirectory() && /-review\.(pending|tmp)$/.test(item.name), 'Unexpected recovery directory')
      const names = await fs.readdir(file).catch(error => {
        if (error.code !== 'ENOENT') throw error
        return []
      })
      for (const name of names) await entry(path.join(file, name), true)
    }
  }
  return { files, reviewFiles, oldestMs: Math.round(oldestMs) }
}


// Fixed release workload, 15 s sampling. A short spike may clear on the
// next sample. A stalled file or three consecutive deep queues may not.
export function journalHealthy(samples: readonly { journal?: Awaited<ReturnType<typeof journalSample>> }[]) {
  let deep = 0
  for (const { journal } of samples) {
    if (!journal) return false
    const { files, reviewFiles, oldestMs } = journal
    if (![files, reviewFiles, oldestMs].every(n => Number.isSafeInteger(n) && n >= 0) ||
        reviewFiles > files || (!files && oldestMs) || oldestMs > 60_000) return false
    deep = files >= 8 ? deep + 1 : 0
    if (deep >= 3) return false
  }
  return samples.at(-1)?.journal?.files === 0
}

// Counters must be explicitly zero, even for a completely idle interval.
export function healthySoakCounters(sample: unknown) {
  if (!sample || typeof sample !== 'object') return false
  const counters = sample as Record<string, unknown>
  return counters.schema === 2 && ['saveFailure', 'saveRetry', 'reviewCleanupFailure'].every(key => counters[key] === 0)
}

const routes = [
  'GET /history', 'POST /history/commit', 'GET /review', 'POST /review/threads',
  'POST /review/changes/accept', 'POST /review/changes/reject',
]
type ClientRoute = { total: number; ok: number; errors: number }

/** Match the client's measured routes only. Keep requests finishing after
 * the deadline in their start hour. Count late starts separately for totals. */
export async function serverHours(lines: AsyncIterable<string> | string[], start: number, seconds: number) {
  const pending = new Map<string, { hour: number; route: string }>()
  const samples = new Map<string, number[]>()
  const tail: Record<string, number> = {}
  let storeErrors = 0, rejected = 0, incomplete = 0, count = 0
  for await (const line of lines) {
    if (/Review (journal durability unconfirmed|journal draft cleanup failed|connection cleanup failed|notification failed)/.test(line) ||
        line.includes('Document save failed, retrying') || line.includes('Caught error during storeDocumentHooks')) storeErrors++
    let event
    try { event = JSON.parse(line) } catch { continue }
    const { reqId, req, res, responseTime, time } = event ?? {}
    if (!reqId) continue
    if (req?.url && req.method) {
      const path = req.url.split('?')[0].replace(/^\/api\/projects\/[^/]+\//, '/')
      const route = req.method + ' ' + path
      if (!routes.includes(route) || time < start) continue
      if (!Number.isFinite(time) || pending.has(reqId)) { incomplete++; continue }
      pending.set(reqId, { route, hour: time >= start + seconds * 1000 ? 0 : Math.floor((time - start) / 3600000) + 1 })
    } else if (res && pending.has(reqId)) {
      const { route, hour } = pending.get(reqId)!
      pending.delete(reqId)
      if (!Number.isFinite(responseTime) || responseTime < 0 || !Number.isInteger(res.statusCode)) { incomplete++; continue }
      if (res.statusCode < 200 || res.statusCode >= 300) rejected++
      if (!hour) { tail[route] = (tail[route] ?? 0) + 1; continue }
      const key = hour + ' ' + route
      const values = samples.get(key) ?? []
      values.push(responseTime)
      samples.set(key, values)
      count++
    }
  }
  const rows = Array.from(samples, ([key, values]) => {
    values.sort((a, b) => a - b)
    const p = (q: number) => Math.round(100 * values[Math.ceil(q * values.length) - 1]!) / 100
    return { hour: Number(key.split(' ')[0]), route: key.slice(key.indexOf(' ') + 1), n: values.length,
      p50: p(.50), p95: p(.95), p99: p(.99), max: p(1) }
  })
  const pendingRoutes: Record<string, number> = {}
  for (const { route } of pending.values()) pendingRoutes[route] = (pendingRoutes[route] ?? 0) + 1
  return { start, seconds, count, storeErrors, rejected, incomplete, pending: pending.size, pendingRoutes, rows, tail }
}

export function verifyServerHours(report: Awaited<ReturnType<typeof serverHours>>, start: number, seconds: number,
  client: Record<string, ClientRoute>) {
  assert.equal(report.start, start)
  assert.equal(report.seconds, seconds)
  for (const field of ['storeErrors', 'rejected', 'incomplete', 'pending'] as const) assert.equal(report[field], 0, field)
  const hours = Math.ceil(seconds / 3600)
  assert.equal(report.rows.length, hours * routes.length)
  assert.equal(report.count, report.rows.reduce((sum, row) => sum + row.n, 0))
  for (const route of routes) {
    const key = route.replace(' /', ' /projects/:project/')
    const stats = client[key]
    assert(stats && stats.ok === stats.total && stats.errors === 0, 'Missing or failed client route ' + key)
    let total = report.tail[route] ?? 0
    assert(Number.isSafeInteger(total) && total >= 0)
    for (let hour = 1; hour <= hours; hour++) {
      const row = report.rows.find(r => r.route === route && r.hour === hour)
      // Even the slowest scheduled job (45 seconds) has ample margin.
      const minimum = Math.min(30, Math.max(1, Math.floor((seconds - (hour - 1) * 3600) / 120)))
      assert(row && Number.isSafeInteger(row.n) && row.n >= minimum, 'Missing or sparse ' + route + ' hour ' + hour)
      assert([row.p50, row.p95, row.p99, row.max].every((n, i, a) => Number.isFinite(n) && n >= (i ? a[i - 1]! : 0)))
      total += row.n
    }
    assert.equal(total, stats.total, 'Client/server count mismatch for ' + route)
  }
}

// Preserve stage evidence even if a long run fails before final verification.
// Peaks in a time bucket can come from different requests. Never add them.
const stages = ['permission', 'resolve', 'lockWait', 'encode', 'commit', 'saveDatabase',
  'reviewLockWait', 'reviewLockHeld', 'reviewFlush', 'reviewAccess', 'reviewReplica',
  'reviewDecision', 'reviewEncode', 'reviewStage', 'reviewRecheck', 'reviewApply', 'reviewDisconnect',
  'historyCheckpoint', 'historyList', 'historyFlush', 'snapshot', 'backupAcquire', 'backupDump', 'backupCapture']

export function reviewHours(samples: { phase: string; elapsedMs: number; containers?: {
  process?: { soak?: Record<string, number> } } }[], seconds: number) {
  const hours = Array.from({ length: Math.ceil(seconds / 3600) }, (_, index) => ({
    hour: index + 1, samples: 0, delayMaxMs: 0, stages: {} as Record<string, { count: number; totalMs: number; maxMs: number }>,
  }))
  for (const sample of samples) {
    const metrics = sample.containers?.process?.soak
    if (!metrics || sample.phase !== 'soak') continue
    const hour = hours[Math.floor(Math.max(0, sample.elapsedMs - 1) / 3600000)]
    if (!hour) continue
    hour.samples++
    hour.delayMaxMs = Math.max(hour.delayMaxMs, metrics.delayMaxMs ?? 0)
    for (const stage of stages) {
      const count = metrics[stage + 'Count']
      if (!count) continue
      const data = hour.stages[stage] ??= { count: 0, totalMs: 0, maxMs: 0 }
      data.count += count
      data.totalMs += metrics[stage + 'Ms']!
      data.maxMs = Math.max(data.maxMs, metrics[stage + 'MaxMs']!)
    }
  }
  return hours
}
