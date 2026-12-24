// History snapshot memory/throughput benchmark (local and in-memory S3).
// Run with --expose-gc for clean baselines:
//   node --expose-gc --env-file-if-exists=../../.env benchmarks/snapshot-memory.ts \
//     --out /tmp/snapshot-memory.json [--only 100,1000,20m,100m,200m] [--storage local|s3|both]
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { LocalProjectStore } from '../src/storage/local.ts'
import { S3ProjectStore } from '../src/storage/s3.ts'
import { S3Client } from '../src/storage/s3-client.ts'
import { SnapshotService } from '../src/history/snapshots.ts'
import { startFakeS3 } from '../test/fake-s3.ts'

const execFileAsync = promisify(execFile)
const args = process.argv.slice(2)
const flag = (name: string, fallback?: string) => {
  const prefix = `--${name}=`
  const inline = args.find(a => a.startsWith(prefix))
  if (inline !== undefined) return inline.slice(prefix.length)
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : fallback
}
const outFile = flag('out')
const storageMode = flag('storage', 'both')!
const only = (flag('only') ?? '100,1000,20m,100m,200m').split(',').map(s => s.trim()).filter(Boolean)
const round = (n: number) => Math.round(n * 100) / 100
const MB = 1024 * 1024
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const gc = (globalThis as { gc?: () => void }).gc

type Mem = { heapUsedMB: number; heapTotalMB: number; externalMB: number; arrayBuffersMB: number; rssMB: number }
function mem(): Mem {
  const m = process.memoryUsage()
  return {
    heapUsedMB: round(m.heapUsed / MB), heapTotalMB: round(m.heapTotal / MB),
    externalMB: round(m.external / MB), arrayBuffersMB: round(m.arrayBuffers / MB), rssMB: round(m.rss / MB),
  }
}
function sampler(intervalMs = 5) {
  const peak = mem()
  let samples = 0
  const tick = () => {
    samples++
    const cur = mem()
    peak.heapUsedMB = Math.max(peak.heapUsedMB, cur.heapUsedMB)
    peak.heapTotalMB = Math.max(peak.heapTotalMB, cur.heapTotalMB)
    peak.externalMB = Math.max(peak.externalMB, cur.externalMB)
    peak.arrayBuffersMB = Math.max(peak.arrayBuffersMB, cur.arrayBuffersMB)
    peak.rssMB = Math.max(peak.rssMB, cur.rssMB)
  }
  const timer = setInterval(tick, intervalMs)
  return () => { clearInterval(timer); tick(); return { ...peak, samples } }
}
function eventLoopSampler() {
  const delay = monitorEventLoopDelay({ resolution: 5 })
  delay.enable()
  const start = performance.now()
  let last = start
  let maxLag = 0
  const timer = setInterval(() => {
    const now = performance.now()
    const expected = last + 10
    if (now > expected) maxLag = Math.max(maxLag, now - expected)
    last = now
  }, 10)
  return () => {
    clearInterval(timer)
    delay.disable()
    return { heartbeatMaxLagMs: round(maxLag), delayMaxMs: round(delay.max / 1e6), delayP95Ms: round(delay.percentile(95) / 1e6) }
  }
}
async function gitRssPeak(repo: string) {
  let peakMB = 0
  let seen = false
  let running = true
  const loop = (async () => {
    while (running) {
      try {
        const { stdout } = await execFileAsync('ps', ['-ww', '-axo', 'pid=,rss=,command='], { maxBuffer: 4 * MB })
        let sumKb = 0
        for (const line of stdout.split('\n')) {
          if (!line.includes(repo) || !line.includes('fast-import')) continue
          const parts = line.trim().split(/\s+/)
          sumKb += Number(parts[1]) || 0
        }
        if (sumKb > 0) { seen = true; peakMB = Math.max(peakMB, sumKb / 1024) }
      } catch { /* ps unavailable */ }
      await sleep(10)
    }
  })()
  return async () => {
    running = false
    await loop
    return seen ? round(peakMB) : null
  }
}
function makeText(size: number, seed: number): Buffer {
  const line = `line ${seed} lorem ipsum dolor sit amet consectetur adipiscing elit\n`
  const buf = Buffer.allocUnsafe(size)
  let off = 0
  let i = 0
  while (off < size) {
    const piece = Buffer.from(`line ${seed}-${i++} lorem ipsum dolor sit amet consectetur adipiscing elit\n`)
    const n = Math.min(piece.length, size - off)
    piece.copy(buf, off, 0, n)
    off += n
  }
  return buf
}
function randomBinary(size: number, seed: number): Buffer {
  // Deterministic pseudo-random bytes (no crypto RNG overhead on huge fixtures).
  const buf = Buffer.allocUnsafe(size)
  let s = (0x12345678 + seed) >>> 0
  for (let i = 0; i < size; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    buf[i] = s >>> 24
  }
  return buf
}
async function cleanupGc() {
  gc?.()
  await sleep(30)
  gc?.()
  await sleep(10)
}

type Dataset = { files: Map<string, Buffer>; changeText: string[]; changeBinary: string[] }
function makeDataset(kind: string): Dataset {
  const files = new Map<string, Buffer>()
  if (kind === '100') {
    for (let i = 0; i < 100; i++) files.set(`chapters/ch${i}.tex`, makeText(4096, i))
    return { files, changeText: ['chapters/ch0.tex'], changeBinary: [] }
  }
  if (kind === '1000') {
    for (let i = 0; i < 1000; i++) files.set(`chapters/ch${i}.tex`, makeText(4096, i))
    return { files, changeText: ['chapters/ch0.tex'], changeBinary: [] }
  }
  const totalMB = Number(kind.replace(/m$/, ''))
  if (!kind.endsWith('m') || ![20, 100, 200].includes(totalMB)) throw new Error(`unknown dataset ${kind}`)
  // Mixed: half text in 2 MiB chapters, half binary in 2 MiB assets.
  const count = totalMB / 4 // each pair is 4 MiB
  const textFiles: string[] = []
  const binaryFiles: string[] = []
  for (let i = 0; i < count; i++) {
    const t = `text/part${String(i).padStart(3, '0')}.tex`
    const b = `assets/blob${String(i).padStart(3, '0')}.bin`
    files.set(t, makeText(2 * MB, i))
    files.set(b, randomBinary(2 * MB, i))
    textFiles.push(t)
    binaryFiles.push(b)
  }
  return { files, changeText: [textFiles[0]!], changeBinary: binaryFiles.slice(0, Math.min(3, binaryFiles.length)) }
}

async function runCase(storage: 'local' | 's3', kind: string) {
  const out: Record<string, any> = { storage, dataset: kind }
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), `coltex-snap-bench-${storage}-${kind}-`))
  const projectsDir = path.join(dataDir, 'projects')
  const historyDir = path.join(dataDir, 'history')
  let store: LocalProjectStore | S3ProjectStore
  let fake: Awaited<ReturnType<typeof startFakeS3>> | undefined
  if (storage === 'local') {
    store = new LocalProjectStore(projectsDir)
  } else {
    fake = await startFakeS3()
    const client = new S3Client({ endpoint: fake.endpoint, region: 'us-east-1', bucket: 'test', accessKeyId: 'k', secretAccessKey: 's', pathStyle: true })
    store = new S3ProjectStore({ client, prefix: `bench-${kind}-${Date.now()}`, mirrorDir: projectsDir, manifestDir: path.join(dataDir, 'cache') })
  }
  let reads = 0
  let readBytes = 0
  const origRead = store.readFile.bind(store)
  store.readFile = async (id, file) => {
    const b = await origRead(id, file)
    reads++
    readBytes += b.length
    return b
  }
  const snapshots = new SnapshotService(historyDir, store)
  const projectId = `proj${kind.padStart(4, '0')}`
  const dataset = makeDataset(kind)
  try {
    await store.createProject(projectId, dataset.files)
    dataset.files.clear()
    await cleanupGc()
    const baseMem = mem()
    const repo = path.join(historyDir, `${projectId}.git`)

    const measure = async (name: string, fn: () => Promise<{ id: string; created: boolean }>) => {
      await cleanupGc()
      const before = mem()
      reads = 0; readBytes = 0
      const stopMem = sampler(5)
      const stopEvent = eventLoopSampler()
      const stopGit = await gitRssPeak(repo)
      const started = performance.now()
      const result = await fn()
      const wallMs = round(performance.now() - started)
      const memPeak = stopMem()
      const event = stopEvent()
      const gitPeakMB = await stopGit()
      assert.equal(result.created, name !== 'unchanged', name + ' snapshot creation')
      if (name === 'unchanged') assert.equal(reads, 0)
      if (name === 'binaryEdits') assert.equal(reads, dataset.changeBinary.length)
      await cleanupGc()
      const after = mem()
      const record = {
        name, wallMs, reads, readBytes,
        memBefore: before, memPeak, memAfter: after,
        ...event, gitPeakRssMB: gitPeakMB, result,
        bytesPerRead: reads ? Math.round(readBytes / reads) : 0,
      }
      out[name] = record
      console.error(`${storage} ${kind} ${name}: ${wallMs}ms reads=${reads} bytes=${readBytes} peakAB=${memPeak.arrayBuffersMB}MB peakRSS=${memPeak.rssMB}MB gitRSS=${gitPeakMB}MB ev=${event.heartbeatMaxLagMs}ms ${JSON.stringify(result)}`)
      return record
    }

    await measure('initial', () => snapshots.snapshot(projectId, { kind: 'initial', authors: ['u1'], message: 'Initial' }))
    await measure('unchanged', () => snapshots.snapshot(projectId, { kind: 'edit', authors: ['u1'], message: 'No change' }))

    // Single text edit.
    const textPath = dataset.changeText[0]!
    const textSize = (await origRead(projectId, textPath)).length
    await store.writeFile(projectId, textPath, makeText(textSize, 9999))
    await measure('singleTextChange', () => snapshots.snapshot(projectId, { kind: 'edit', authors: ['u1'], message: 'Text edit' }))

    // Multiple large binary edits.
    for (let i = 0; i < dataset.changeBinary.length; i++) {
      const p = dataset.changeBinary[i]!
      const size = (await origRead(projectId, p)).length
      await store.writeFile(projectId, p, randomBinary(size, 1000 + i))
    }
    if (dataset.changeBinary.length) await measure('binaryEdits', () => snapshots.snapshot(projectId, { kind: 'edit', authors: ['u1'], message: 'Binary edits' }))

    // Batch add/delete/rename.
    const added = new Map<string, Buffer>()
    for (let i = 0; i < 5; i++) added.set(`new/added${i}.tex`, makeText(2048, 500 + i))
    for (const [p, data] of added) await store.writeFile(projectId, p, data)
    // Pick up to 3 existing paths without keeping the dataset buffers.
    const tree = await store.listTree(projectId)
    const candidates = tree.files.map(f => f.path).filter(p => p.startsWith('chapters/ch') || p.startsWith('text/'))
    for (const p of candidates.slice(0, 3)) await store.deleteFile(projectId, p)
    for (let i = 0; i < 3; i++) {
      const from = candidates[3 + i]
      if (from) await store.move(projectId, from, from.replace(/\.[^.]+$/, '.renamed.tex'))
    }
    await measure('batchAddDeleteRename', () => snapshots.snapshot(projectId, { kind: 'edit', authors: ['u1'], message: 'Batch changes' }))

    out.baseMem = baseMem
    // Correctness quick checks: latest snapshot contains added/renamed files and dropped deleted ones.
    const head = await snapshots.head(projectId)
    const files = head ? await snapshots.listFiles(projectId, head) : []
    out.verify = { headExists: !!head, hasAdded: files.some(f => f.path.startsWith('new/added')), hasRenamed: files.some(f => f.path.includes('.renamed.')), fileCount: files.length }
    assert.ok(out.verify.headExists && out.verify.hasAdded && out.verify.hasRenamed)
    return out
  } finally {
    await fake?.close()
    await fs.rm(dataDir, { recursive: true, force: true })
  }
}

async function runConcurrent(storage: 'local' | 's3') {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), `coltex-snap-bench-concurrent-`))
  const projectsDir = path.join(dataDir, 'projects')
  const historyDir = path.join(dataDir, 'history')
  let store: LocalProjectStore | S3ProjectStore
  let fake: Awaited<ReturnType<typeof startFakeS3>> | undefined
  if (storage === 'local') store = new LocalProjectStore(projectsDir)
  else {
    fake = await startFakeS3()
    const client = new S3Client({ endpoint: fake.endpoint, region: 'us-east-1', bucket: 'test', accessKeyId: 'k', secretAccessKey: 's', pathStyle: true })
    store = new S3ProjectStore({ client, prefix: `bench-conc-${Date.now()}`, mirrorDir: projectsDir, manifestDir: path.join(dataDir, 'cache') })
  }
  const snapshots = new SnapshotService(historyDir, store)
  try {
    for (const id of ['conc00000001', 'conc00000002']) {
      const files = new Map<string, Buffer>()
      for (let i = 0; i < 5; i++) { files.set(`text/p${i}.tex`, makeText(2 * MB, i)); files.set(`assets/b${i}.bin`, randomBinary(2 * MB, i)) }
      await store.createProject(id, files)
    }
    await cleanupGc()
    const before = mem()
    const stopMem = sampler(5)
    const stopEvent = eventLoopSampler()
    const started = performance.now()
    const results = await Promise.all(['conc00000001', 'conc00000002'].map(id => snapshots.snapshot(id, { kind: 'initial', authors: ['u1'], message: 'Initial' })))
    const wallMs = round(performance.now() - started)
    const peak = stopMem()
    const event = stopEvent()
    await cleanupGc()
    return { storage, projects: 2, totalBytesMB: 40, wallMs, memBefore: before, memPeak: peak, memAfter: mem(), ...event, results }
  } finally {
    await fake?.close()
    await fs.rm(dataDir, { recursive: true, force: true })
  }
}

const results: any[] = []
try {
  const storages: Array<'local' | 's3'> = storageMode === 'both' ? ['local', 's3'] : [storageMode as 'local' | 's3']
  for (const storage of storages) {
    for (const kind of only) {
      results.push(await runCase(storage, kind))
    }
    results.push({ concurrent2x20MB: await runConcurrent(storage) })
  }
  const output = JSON.stringify({ gcAvailable: !!gc, platform: `${os.type()} ${os.arch()}`, results }, null, 2)
  if (outFile) await fs.writeFile(outFile, output)
  console.log(JSON.stringify({ gcAvailable: !!gc, cases: results.length, outFile: outFile ?? null }))
} catch (e) {
  console.error(e)
  process.exitCode = 1
}
