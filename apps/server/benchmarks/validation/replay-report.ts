// Produce a shareable summary. Never copy state, request bodies or raw logs.
import assert from 'node:assert/strict'
import { createReadStream, readFileSync } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { serverHours, verifyServerHours } from './soak-evidence.ts'

type Frame = { id: number; children?: number[]; callFrame: { functionName: string } }
type Profile = { nodes: Frame[]; timeDeltas: number[]; samples: number[]; cpu: { user: number; system: number }; endTime: number; startTime: number }
const round = (n: number) => Math.round(n * 100) / 100

// V8 can report thousands of back-to-back samples microseconds apart.
// Weight by elapsed time, capping long gaps at the requested interval so
// scheduler stalls do not dominate. This estimates relative hotspots only.
// Use process.cpuUsage for cores and stage timers for wall time.
export function cpuProfile(profile: Profile) {
  const names = new Map(profile.nodes.map(n => [n.id, n.callFrame.functionName]))
  const parents = new Map<number, number>()
  for (const node of profile.nodes) for (const child of node.children ?? []) parents.set(child, node.id)
  const buckets: Record<string, number> = {}
  const hits: Record<string, number> = {}
  const families = ['(garbage collector)', 'readSyncStep1', 'checkSuggestionUpdate', 'prepareDecision',
    'separateUntracked', 'get delta', 'projectReview', 'commit', 'encodeStateAsUpdate', 'applyUpdate',
    'positions', 'createAbsolutePositionFromRelativePosition', 'spawn', 'stat']
  const deleteSetByFamily: Record<string, number> = {}
  assert.equal(profile.samples.length, profile.timeDeltas.length)
  let active = 0
  for (const [index, sample] of profile.samples.entries()) {
    const weight = Math.min(2500, Math.max(0, profile.timeDeltas[index]!))
    if (names.get(sample) === '(idle)') continue
    active += weight
    const chain: string[] = []
    for (let i: number | undefined = sample; i !== undefined; i = parents.get(i)) chain.push(names.get(i) ?? '')
    const bucket = families.find(name => chain.includes(name)) ?? 'other'
    buckets[bucket] = (buckets[bucket] ?? 0) + weight
    if (chain.includes('createDeleteSetFromStructStore')) {
      deleteSetByFamily[bucket] = (deleteSetByFamily[bucket] ?? 0) + weight
    }
    const stack = chain.slice(0, 6).join('/')
    hits[stack] = (hits[stack] ?? 0) + weight
  }
  assert(active && profile.endTime > profile.startTime)
  return {
    cores: round((profile.cpu.user + profile.cpu.system) / (profile.endTime - profile.startTime)),
    // The deletion scan is a subset of the instrumented families.
    deleteSetPercent: round(100 * Object.values(deleteSetByFamily).reduce((n, k) => n + k, 0) / active),
    weightedActiveUs: active, samples: profile.samples.length,
    under100us: profile.timeDeltas.filter(t => t < 100).length,
    over10ms: profile.timeDeltas.filter(t => t > 10000).length,
    percent: Object.fromEntries(Object.entries(buckets).map(([k, n]) => [k, round(100 * n / active)])),
    stacksUs: Object.entries(hits).sort((a, b) => b[1] - a[1]).slice(0, 25),
  }
}

type Metrics = Record<string, number>
type Sample = {
  client?: { clientErrors: string[] }
  phase: string; elapsedMs: number; generator: { cpuCores: number }; workerStats: { cpuCores: number }[]
  containers?: { process: { soak?: Metrics } }
}
export function stages(samples: Sample[]) {
  const windows = samples.filter(s => s.phase === 'soak')
  const measured = windows.map(s => s.containers?.process.soak).filter((m): m is Metrics => !!m)
  assert(measured.length, 'No measured load intervals')
  const sum = (key: string) => measured.reduce((n, data) => n + (data[key] ?? 0), 0)
  const keys = new Set(measured.flatMap(m => Object.keys(m).filter(k => k.endsWith('Count')).map(k => k.slice(0, -5))))
  return {
    intervals: windows.length, missing: windows.length - measured.length,
    missingByPhase: samples.reduce<Record<string, number>>((counts, sample) => {
      if (!sample.containers?.process.soak) counts[sample.phase] = (counts[sample.phase] ?? 0) + 1
      return counts
    }, {}),
    generatorCores: round(windows.reduce((n, s) => n + s.generator.cpuCores +
      s.workerStats.reduce((a, w) => a + w.cpuCores, 0), 0) / windows.length),
    utilization: sum('utilization') / measured.length,
    maxDelayMs: round(Math.max(...measured.map(m => m.delayMaxMs!))),
    gcMs: round(sum('gcMs')), gcEvents: sum('gcEvents'),
    validationHit: sum('validationHit'), validationMiss: sum('validationMiss'),
    replicaHit: sum('replicaHit'), replicaMiss: sum('replicaMiss'),
    stages: Object.fromEntries([...keys].sort().map(key => {
      const count = sum(key + 'Count'), total = sum(key + 'Ms')
      return [key, { count, totalMs: round(total), meanMs: count ? round(total / count) : null,
        maxMs: round(Math.max(...measured.map(m => m[key + 'MaxMs'] ?? 0))) }]
    })),
  }
}

// The driver repeats a rolling error tail in every sample. A missing entry
// can never be counted as evidence of success or assigned a timeout cause.
export function receiptBreakdown(errors: string[], failed: number) {
  const ids = new Map<string, string>()
  for (const message of errors) {
    const match = /^receipt (\d+) document ([ab]): Error: (.*)$/.exec(message)
    if (!match) continue
    const [, id, doc, reason] = match
    const key = doc + (reason === 'ack timeout' ? 'AckTimeout' : reason === 'receipt timeout' ? 'ReceiptTimeout' : 'Other')
    assert(!ids.has(id!) || ids.get(id!) === key, 'Conflicting receipt failures')
    ids.set(id!, key)
  }
  assert(ids.size <= failed, 'More failed probes than expected')
  const counts: Record<string, number> = { unclassified: failed - ids.size }
  for (const key of ids.values()) counts[key] = (counts[key] ?? 0) + 1
  return counts
}

async function summarize(dir: string) {
  const read = (file: string) => readFileSync(path.join(dir, file), 'utf8').trim()
  const result = JSON.parse(read('result.json'))
  assert.equal(result.scope, 'local-replay')
  assert.equal(result.segments.length, 1)
  assert(result.fixture?.a?.sha256 && result.fixture?.b?.sha256)
  const samples = read('samples.jsonl').split('\n').map(line => JSON.parse(line) as Sample)
  assert.equal(samples.length, result.sampleCount)
  const start = Date.parse(result.startedAt)
  const lines = createInterface({ input: createReadStream(path.join(dir, 'server.log')), crlfDelay: Infinity })
  const server = await serverHours(lines, start, result.durationRequestedSec)
  let verified = true
  try { verifyServerHours(server, start, result.durationRequestedSec, result.http.routes) }
  catch (error) {
    if (!(error instanceof assert.AssertionError)) throw error
    verified = false
  }
  const routes = Object.fromEntries(Object.entries(result.finalSample.routes as Record<string, Metrics>)
    .map(([name, r]) => [name, { n: r.n, p50: r.p50, p95: r.p95, max: r.max }]))
  const { fixture, counters, convergence, complete, ok, durationRequestedSec } = result
  const cpus = Number(read('compose.yml').match(/server:\s+cpus: ([\d.]+)/)?.[1])
  assert(cpus > 0)
  assert.match(read('revision'), /^[0-9a-f]{40}$/)
  assert.equal(read('images').split('\n').filter(x => /^sha256:[0-9a-f]{64}$/.test(x)).length, 4)
  return { revision: read('revision'), images: read('images').split('\n'), cpus,
    fixture, counters, convergence, complete, ok, durationRequestedSec, routes, recovery: result.recovery,
    receiptFailures: receiptBreakdown(samples.flatMap(s => s.client?.clientErrors ?? []).concat(result.errors), counters.receiptFailures),
    httpFailures: Object.fromEntries(Object.entries(result.http.routes as Record<string, { errors: number }>)
      .filter(([, route]) => route.errors > 0).map(([name, route]) => [name, route.errors])),
    server, verified, ...stages(samples), profile: cpuProfile(JSON.parse(read('server.cpuprofile'))) }
}

if (import.meta.main) {
  const reports = []
  for (const dir of process.argv.slice(2)) reports.push(await summarize(dir))
  assert(reports.length, 'Supply one run or a matched pair')
  for (const report of reports.slice(1)) {
    for (const key of ['images', 'fixture', 'cpus', 'durationRequestedSec'] as const)
      assert.deepEqual(report[key], reports[0]![key], 'Unmatched ' + key)
  }
  console.log(JSON.stringify(reports, null, 2))
}
