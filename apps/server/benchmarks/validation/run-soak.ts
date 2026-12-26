// Continuous mixed load on a dedicated Linux machine or a disposable shared
// cgroup. A resumed fixture begins a new continuous measurement interval.
import fs from 'node:fs/promises'
import os from 'node:os'
import { createHash, randomBytes } from 'node:crypto'
import path from 'node:path'
import { execFile, fork } from 'node:child_process'
import { promisify } from 'node:util'
import { Queue } from 'bullmq'
import { Redis } from 'ioredis'
import * as Y from 'yjs'
import { applyTrackedEdits, changesMap, commentsMap, relPos, TEXT_KEY } from '@coltex/review'
import {
  makeZip, addMember, api, compile, verifyCompile, compose, connectCollab, containerName, inspectBudget, createProject, docker,
  inviteUser, jarCookie, json, parseFlags, putFile, readSource, resolveDoc, setupAdmin, sleep,
  openPg, storedDocText, readDiskFile, valEnv, waitFor, waitHealthy, type CookieJar, type User,
} from './lib.ts'
import { installReplay, readReplay } from './soak-replay.ts'
import { SoakHttp, watchReceipt } from './soak-probes.ts'
import { healthySoakCounters, journalHealthy, journalSample } from './soak-evidence.ts'
import { SoakRecovery } from './soak-recovery.ts'
import { SoakSeries, generatorMonitor } from './soak-windows.ts'
import { startValidationWebDav } from './fake-webdav.ts'

const execFileAsync = promisify(execFile)
const { flags } = parseFlags()
const linuxHost = flags['linux-host'] === 'true'
if (linuxHost && (process.platform !== 'linux' || process.env.DOCKER_HOST || process.env.DOCKER_CONTEXT ||
    process.env.VAL_CGROUP_PARENT || !flags.instance || !process.env.POSTGRES_PASSWORD || !process.env.VALKEY_PASSWORD)) {
  throw new Error('Linux host runs require local Docker, an explicit disposable instance and separate test passwords')
}
const durationSec = Number(flags.duration ?? 900)
const releaseSec = Number(flags['release-seconds'] ?? 0)
const sampleSec = Number(flags['sample-seconds'] ?? 15)
const switchSec = Number(flags['switch-seconds'] ?? 120)
const resume = flags.resume === 'true'
const cleanup = flags.cleanup === 'true'
const checkpoint = flags.checkpoint ?? '/tmp/coltex-soak.jsonl'
const stateFile = flags.state ?? '/tmp/coltex-soak.state.json'
const summaryFile = flags.out ?? '/tmp/coltex-soak-summary.json'
const suffix = flags.instance ?? 'validation'
if (!/^[a-z0-9-]{1,24}$/.test(suffix)) throw new Error('Invalid isolated instance name')
const instance = 'coltex-soak-' + suffix
const replayFile = flags['replay-docs']
const replay = replayFile !== undefined
if (replay && (!replayFile || !suffix.startsWith('replay-') || linuxHost || resume || durationSec > 1800 ||
    flags['webdav-container'] !== 'true' || process.env.DOCKER_HOST || process.env.DOCKER_CONTEXT ||
    !process.env.POSTGRES_PASSWORD || !process.env.VALKEY_PASSWORD)) throw new Error('Replay needs a fresh local replay-* instance and isolated credentials')
const helper = instance + '-reader'
const env = valEnv({ project: instance, dataDir: '/tmp/' + instance, httpPort: Number(flags.port ?? 3808), pgPort: Number(flags.pg ?? 5456), valkeyPort: Number(flags.redis ?? 6406) })
const slice = '/' + instance + '-budget'
if (![durationSec, sampleSec, switchSec].every(n => Number.isSafeInteger(n) && n > 0) || !Number.isSafeInteger(releaseSec) || releaseSec < 0) throw new Error('Invalid test duration')
const privateState = async (state: unknown) => {
  const tmp = stateFile + '.' + process.pid
  await fs.writeFile(tmp, JSON.stringify(state), { mode: 0o600, flag: 'wx' })
  await fs.rename(tmp, stateFile)
}
const sliceTool = path.resolve('apps/server/benchmarks/validation/cgroup-slice.sh')
const composeEnv = {
  VAL_SOAK_METRICS: '1', VAL_CGROUP_PARENT: linuxHost || replay ? '' : slice, VAL_COMPILER_CPUS: '2', VAL_COMPILER_MEMORY: '4g', VAL_COMPILE_CONCURRENCY: '1', VAL_COMPILE_TIMEOUT: '60',
}
const restoreUser = (u: any): User => {
  const jar: CookieJar = new Map(u.jar)
  return { id: u.id, email: u.email, name: u.name, password: u.password, jar, cookie: () => jarCookie(jar) }
}
const dumpUser = (u: User) => ({ id: u.id, email: u.email, name: u.name, password: u.password, jar: [...u.jar] })

async function sh(file: string, args: string[]) {
  return execFileAsync('bash', [file, ...args], { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 })
}
function article(marker: string, sections = 3): string {
  let body = ''
  for (let i = 0; i < sections; i++) body += `\\section{Section ${i + 1}}\\label{sec:${i + 1}}\nParagraph text for soak validation with $x^2+y^2=z^2$.\n\n`
  return `\\documentclass{article}\n\\begin{document}\n\\typeout{${marker}}\n${body}\\end{document}\n`
}
function biber(marker: string): Record<string, string> {
  const entries = Array.from({ length: 28 }, (_, i) => `@article{ref${i},\n  author={Author ${i}},\n  title={Soak Reference ${i}},\n  journal={Journal},\n  year={${2000 + i}},\n  publisher={Press}\n}`).join('\n\n')
  return {
    'main.tex': `\\documentclass{article}\n\\usepackage[backend=biber,style=numeric]{biblatex}\n\\addbibresource{refs.bib}\n\\begin{document}\n\\typeout{${marker}}\nA citation \\cite{ref0}, \\cite{ref1} and \\cite{ref2}.\n\\printbibliography\n\\end{document}\n`,
    'refs.bib': entries,
  }
}
function makeText(bytes: number): string {
  let out = ''
  for (let i = 0; out.length < bytes; i++) out += `Soak line ${i} with text, references, equations and 中文 ${i % 97}.\n`
  return out.slice(0, bytes)
}
// Includes Linux, Docker and the load generator. Keep host data separate from cgroup measurements.
async function readHost() {
  const [mem, vm] = await Promise.all([fs.readFile('/proc/meminfo', 'utf8'), fs.readFile('/proc/vmstat', 'utf8')])
  const field = (label: string) => {
    const line = mem.split('\n').find(l => l.startsWith(label + ':'))
    if (!line) throw new Error('Missing Linux memory counter ' + label)
    return Number(line.trim().split(/\s+/)[1]) * 1024
  }
  return {
    cores: os.cpus().length, load: os.loadavg(), memoryTotal: field('MemTotal'),
    memoryCurrent: field('MemTotal') - field('MemAvailable'),
    swapUsed: field('SwapTotal') - field('SwapFree'), generatorRss: process.memoryUsage().rss,
    oomKills: Number(/^oom_kill (\d+)$/m.exec(vm)?.[1]),
  }
}

async function readSlice() {
  const script = `for f in memory.current memory.peak memory.max memory.events cpu.max cpu.stat memory.swap.current memory.swap.max pids.current; do echo "===\$f"; cat /sys/fs/cgroup${slice}/\$f 2>/dev/null || true; done`
  const out = await docker(['exec', helper, 'sh', '-c', script], { allowFailure: true, timeout: 10000 })
  const sections: Record<string, string> = {}
  let key = ''
  for (const line of out.stdout.split('\n')) { if (line.startsWith('===')) key = line.slice(3).trim(); else if (key) sections[key] = (sections[key] ?? '') + line + '\n' }
  const events: Record<string, number> = {}
  for (const l of (sections['memory.events'] ?? '').trim().split('\n')) { const [k, v] = l.split(' '); if (k && v) events[k] = Number(v) }
  const cpu: Record<string, number> = {}
  for (const l of (sections['cpu.stat'] ?? '').trim().split('\n')) { const [k, v] = l.split(' '); if (k && v) cpu[k] = Number(v) }
  return {
    cpuMax: sections['cpu.max']?.trim(), memoryCurrent: Number(sections['memory.current']?.trim() || 0), memoryPeak: Number(sections['memory.peak']?.trim() || 0), memoryMax: sections['memory.max']?.trim() || '',
    memoryEvents: events, cpuUsec: cpu.usage_usec ?? 0, nrThrottled: cpu.nr_throttled ?? 0, throttledUsec: cpu.throttled_usec ?? 0,
    swapCurrent: Number(sections['memory.swap.current']?.trim() || 0), swapMax: sections['memory.swap.max']?.trim() || '', pids: Number(sections['pids.current']?.trim() || 0),
  }
}

async function ensureStack() {
  if (!linuxHost && !replay) {
    await docker(['rm', '-f', helper], { allowFailure: true })
    await docker(['run', '-d', '--name', helper, '--read-only', '--network=none', '--cgroupns=host', 'alpine', 'sleep', '172800'])
    await sh(sliceTool, ['create', slice, '2', String(4 * 1024 ** 3)]).catch(err => {
      // A resume may find the slice already created.
      if (!String(err).includes('File exists')) throw err
    })
  }
  await compose(env, ['up', '-d', '--no-build'], { env: composeEnv, timeout: 120_000 })
  await waitHealthy(env, 90_000)
}

type State = any
async function seed(): Promise<State> {
  const fixture = replayFile ? await readReplay(replayFile) : undefined
  if (linuxHost || replay) await fs.mkdir(env.dataDir, { mode: 0o700 })
  if (replay) {
    const existing = await docker(['ps', '-aq', '--filter', 'label=com.docker.compose.project=' + instance])
    if (existing.stdout.trim()) throw new Error('Replay instance already exists')
  } else await compose(env, ['down', '-v', '--remove-orphans'], { allowFailure: true, env: composeEnv, timeout: 90_000 })
  if (!linuxHost && !replay) await fs.rm(env.dataDir, { recursive: true, force: true })
  const dirs = [env.dataDir, path.join(env.dataDir, 'data'), path.join(env.dataDir, 'data', 'projects'), path.join(env.dataDir, 'data', 'outputs')]
  for (const p of dirs) await fs.mkdir(p, { recursive: true })
  for (const p of replay ? dirs.slice(1) : dirs) await fs.chmod(p, linuxHost ? (p === env.dataDir ? 0o700 : 0o770) : 0o777)
  if (linuxHost) {
    for (const p of dirs.slice(1)) await fs.chown(p, 1000, 1000)
  }
  if (!linuxHost && !replay) await sh(sliceTool, ['destroy', slice]).catch(() => {})
  await ensureStack()
  const admin = await setupAdmin(env)
  const runId = Date.now()
  const owner = await inviteUser(env, admin, `soak-owner+${runId}@validation.test`, 'Correct-horse-2', { name: 'Soak Owner' })
  const editors: User[] = []
  for (let i = 0; i < 3; i++) editors.push(await inviteUser(env, admin, `soak-e${i}+${runId}@validation.test`, 'Correct-horse-3', { name: `Soak Editor ${i}` }))
  const reviewers: User[] = []
  for (let i = 0; i < 2; i++) reviewers.push(await inviteUser(env, admin, `soak-r${i}+${runId}@validation.test`, 'Correct-horse-4', { name: `Soak Reviewer ${i}` }))
  const viewers: User[] = []
  for (let i = 0; i < 14; i++) viewers.push(await inviteUser(env, admin, `soak-v${i}+${runId}@validation.test`, 'Correct-horse-5', { name: `Soak Viewer ${i}` }))
  const projectA = await createProject(env, owner.jar, 'Soak A small', { 'main.tex': fixture?.a.text ?? makeText(100 * 1024), 'notes.tex': makeText(32 * 1024) })
  const projectB = await createProject(env, owner.jar, 'Soak B large', { 'main.tex': fixture?.b.text ?? makeText(1024 * 1024), 'notes.tex': makeText(64 * 1024) })
  const compileA = await createProject(env, owner.jar, 'Soak compile A', { 'main.tex': article('SOAK_INIT_A') })
  const compileB = await createProject(env, owner.jar, 'Soak compile B', biber('SOAK_INIT_B'))
  const manyZip = await makeZip([
    { name: 'main.tex', data: article('SOAK_MANY') },
    ...Array.from({ length: 1000 }, (_, i) => ({ name: `parts/f${i}.tex`, data: `Part ${i} soak.\n` })),
  ])
  const manyRes = await api(env, owner.jar, 'POST', `/projects/import?name=soak-many-${runId}`, { body: manyZip, headers: { 'content-type': 'application/zip' } })
  const manyBody = await manyRes.json() as any
  const many = manyBody.project?.id
  if (!many) throw new Error('soak many import failed')
  for (const pid of [projectA, projectB]) {
    for (const u of editors) await addMember(env, owner, pid, u, 'editor')
    for (const u of viewers) await addMember(env, owner, pid, u, 'viewer')
  }
  await addMember(env, owner, projectA, reviewers[0]!, 'reviewer')
  await addMember(env, owner, projectB, reviewers[1]!, 'reviewer')
  await addMember(env, owner, compileA, editors[0]!, 'editor')
  await addMember(env, owner, compileB, editors[1]!, 'editor')
  const docA = await resolveDoc(env, owner.jar, projectA, 'main.tex')
  const docB = await resolveDoc(env, owner.jar, projectB, 'main.tex')
  if (fixture) {
    await installReplay(env, fixture, {
      a: { project: projectA, doc: docA, reviewer: reviewers[0]!.id },
      b: { project: projectB, doc: docB, reviewer: reviewers[1]!.id },
    }, owner.id)
  } else {
    // Seed 100 comments and 100 pending tracked changes on project A.
    const ownerClient = await connectCollab(env, owner.cookie(), projectA, docA)
    await waitFor(() => (ownerClient.provider as any).unsyncedChanges === 0, 'seed owner ack', { timeoutMs: 10_000, intervalMs: 5 })
    const relStart = relPos(ownerClient.text, 0, 0)
    const relEnd = relPos(ownerClient.text, 20, -1)
    for (let i = 0; i < 100; i++) {
      await json(env, owner.jar, 'POST', `/projects/${projectA}/review/threads`, { docId: docA, start: relStart, end: relEnd, content: `seed comment ${i}` })
    }
    const seedReviewer = await connectCollab(env, reviewers[0]!.cookie(), projectA, docA)
    await waitFor(() => (seedReviewer.provider as any).unsyncedChanges === 0, 'seed reviewer ack', { timeoutMs: 10_000, intervalMs: 5 })
    // Add suggestions at spaced offsets near the end of the 100KB text.
    let cursor = 50_000
    for (let i = 0; i < 100; i++) {
      applyTrackedEdits(seedReviewer.doc, [{ fromA: cursor, toA: cursor, insert: ` RVSEED${i} ` }], reviewers[0]!.id, Date.now())
      cursor += 120
    }
    await waitFor(() => (seedReviewer.provider as any).unsyncedChanges === 0, 'seed reviewer suggestions ack', { timeoutMs: 20_000, intervalMs: 10 })
    await seedReviewer.close()
    await ownerClient.close()
    await waitFor(async () => (await readSource(env, owner.jar, projectA, 'main.tex')).includes('RVSEED99'), 'seed flush', { timeoutMs: 20_000, intervalMs: 50 })
  }
  return {
    fixture: fixture && { a: fixture.a.evidence, b: fixture.b.evidence },
    version: 1, startAt: Date.now(), endAt: Date.now() + durationSec * 1000, durationSec, seeded: true,
    admin: dumpUser(admin), owner: dumpUser(owner), editors: editors.map(dumpUser), reviewers: reviewers.map(dumpUser), viewers: viewers.map(dumpUser),
    projects: { a: projectA, b: projectB, compileA, compileB, many },
    docs: { a: docA, b: docB },
    switches: 0, segments: [] as Array<{ startedAt: number; pid: number }>,
  }
}

// Run the same fixture inside the isolated network without publishing a
// port. Use the returned container ID for cleanup, never a pre-existing name.
let davId: string | undefined
async function containerDav(password: string) {
  const name = instance + '-webdav'
  const module = path.resolve('apps/server/benchmarks/validation/fake-webdav.ts')
  const script = `
    import { startValidationWebDav } from '/dav.ts'
    import { writeFileSync, renameSync } from 'node:fs'
    const dav = await startValidationWebDav({ username: 'soak', password: process.env.DAV_PASSWORD, port: 8080 })
    let count = -1
    setInterval(() => {
      if (count === dav.files.size) return
      count = dav.files.size
      writeFileSync('/tmp/next', String(count))
      renameSync('/tmp/next', '/tmp/kept')
    }, 100)
  `
  const { stdout } = await execFileAsync('docker', [
    'run', '--rm', '-d', '--pull', 'never', '--network', instance + '_default', '--name', name,
    '--user', '1000:1000', '--read-only', '--tmpfs', '/tmp', '--cap-drop', 'ALL',
    '--mount', `type=bind,src=${module},dst=/dav.ts,readonly`, '-e', 'DAV_PASSWORD',
    '--entrypoint', 'node', process.env.VAL_SERVER_IMAGE ?? 'coltex-validation:server', '--input-type=module', '-e', script,
  ], { env: { ...process.env, DAV_PASSWORD: password }, timeout: 30_000 })
  const id = davId = stdout.trim()
  const files = { size: 0 }
  async function refresh() {
    const r = await docker(['exec', id, 'cat', '/tmp/kept'], { allowFailure: true, timeout: 5000 })
    if (r.code || !/^\d+$/.test(r.stdout.trim())) return false
    files.size = Number(r.stdout.trim())
    return true
  }
  await waitFor(refresh, 'WebDAV readiness')
  return { files, containerUrl: `http://${name}:8080`, refresh, close: async () => {
    if (!await refresh()) throw new Error('Missing WebDAV count')
    await docker(['rm', '-f', id])
    davId = undefined
  } }
}

const readers = new Set<ReturnType<typeof fork>>()
function readerGroup() {
  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'mjs'
  const child = fork(new URL('./soak-reader.' + ext, import.meta.url), [], { env: { PATH: process.env.PATH } })
  const pending = new Map<number, (value: unknown, failed: boolean) => void>()
  let seq = 0
  const fail = () => { for (const finish of pending.values()) finish(null, true) }
  readers.add(child)
  child.once('exit', () => readers.delete(child))
  child.on('exit', fail).on('error', fail)
  child.on('message', (m: any) => pending.get(m.seq)?.(m.value, !!m.error))
  return {
    call(op: string, fields = {}) {
      return new Promise<any>((resolve, reject) => {
        if (!child.connected) return reject(new Error('Reader exited'))
        const id = ++seq
        const timer = setTimeout(() => pending.get(id)?.(null, true), 35_000)
        pending.set(id, (value, failed) => {
          clearTimeout(timer)
          pending.delete(id)
          if (failed) reject(new Error('Reader failure: ' + op))
          else resolve(value)
        })
        child.send({ seq: id, op, ...fields })
      })
    },
    disconnect() { if (child.connected) child.disconnect() },
  }
}

async function main() {
  let bindAddress: string | undefined
  const initialHost = linuxHost ? await readHost() : undefined
  if (linuxHost) {
    const engine = (await docker(['info', '-f', '{{.Name}}'])).stdout.trim()
    if (engine !== os.hostname() || !Number.isFinite(initialHost?.oomKills)) throw new Error('Unexpected host or counters')
    if (flags['webdav-container'] !== 'true') {
      bindAddress = (await docker(['network', 'inspect', 'bridge', '-f', '{{(index .IPAM.Config 0).Gateway}}'])).stdout.trim()
      if (!/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(bindAddress)) throw new Error('Private Docker gateway required')
    }
  }
  let state: State
  if (resume) {
    state = JSON.parse(await fs.readFile(stateFile, 'utf8'))
    if (state.fixture || state.instance !== instance) throw new Error('Checkpoint belongs to another instance')
    await ensureStack()
    await waitHealthy(env, 60_000)
  } else {
    state = await seed()
  }
  state.instance = instance
  if (replay) await fs.writeFile(path.join(env.dataDir, 'data', 'replay-projects.json'), JSON.stringify(state.projects))
  const initialServices = await inspectBudget(env, linuxHost || replay ? null : slice)
  await privateState(state)
  const admin = restoreUser(state.admin), owner = restoreUser(state.owner)
  const editors = state.editors.map(restoreUser), reviewers = state.reviewers.map(restoreUser), viewers = state.viewers.map(restoreUser)
  const { a: projectA, b: projectB, compileA, compileB, many } = state.projects
  const { a: docA, b: docB } = state.docs
  const davPassword = randomBytes(24).toString('hex')
  const dav = flags['webdav-container'] === 'true' ? await containerDav(davPassword) : await startValidationWebDav({ username: 'soak', password: davPassword, bindAddress })
  // Leave the scheduler an uncontested slot during longer runs.
  const slot = Math.ceil((Date.now() + 10 * 60_000) / 3600_000) * 3600_000
  const expectSchedule = durationSec >= 5400
  const backupUrl = `${dav.containerUrl}/backups/`
  await json(env, admin.jar, 'PUT', '/admin/backup', { url: backupUrl, username: 'soak', password: davPassword, schedule: 'daily', hour: new Date(slot).getUTCHours(), timeZone: 'UTC', keep: 3 })

  let stopAt = 0
  const monitor = generatorMonitor()
  const series = new Map<string, SoakSeries>()
  const agg = (name: string) => {
    const a = new SoakSeries()
    series.set(name, a)
    return a
  }
  const addAgg = (a: SoakSeries, ms: number) => a.add(ms, performance.now() - started)
  const summarizeAgg = (a: SoakSeries) => a.read(performance.now() - started)
  const wsAgg = agg('ws'), saveAgg = agg('autosave'), apiAgg = agg('http'), historyAgg = agg('history')
  const compileAgg = agg('compile'), backupAgg = agg('backup'), reviewAgg = agg('review'), diskAgg = agg('diskRead')
  const ackAgg = agg('transportAck'), receiptAgg = agg('saveReceipt'), verificationAgg = agg('receiptCheck')
  const decisions = { accept: agg('accept'), reject: agg('reject') }
  const routes = ['project', 'fileA', 'reviewA', 'fileB', 'tree', 'historyList', 'source'].map(agg)
  async function getReview(project: string) {
    const start = performance.now()
    try { return await json<any>(env, owner.jar, 'GET', `/projects/${project}/review`) }
    finally { addAgg(reviewAgg, performance.now() - start) }
  }
  const clientEdit = replay ? agg('trackedEdit') : undefined
  const counters = { savesInterrupted: 0, receiptProbes: 0, receiptVerified: 0, receiptFailures: 0, receiptMismatches: 0, edits: 0, wsTokens: 0, wsUnresolved: 0, savesExpected: 0, savesOver5s: 0, savesTimedOut: 0, savesReadErrors: 0, httpRequests: 0, httpErrors: 0, http5xx: 0, reviewsCreated: 0, reviewsRejected: 0, reviewsAccepted: 0, suggestionsAdded: 0, compiles: 0, compilesVerified: 0, compileFailures: 0, snapshots: 0, snapshotErrors: 0, backups: 0, backupErrors: 0, readerReconnects: 0, writerSwitches: 0, wsDelivered: 0 }
  const clientErrors: string[] = []
  const recordError = (reason: string) => {
    if (clientErrors.length >= 50) clientErrors.shift()
    clientErrors.push(reason.slice(0, 500))
  }
  let running = true
  let interrupted: string | undefined
  const stop = (signal: string) => { interrupted ??= signal; running = false }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  const timeouts: { at: number; writer: number; document: string; slot: number; elapsedMs: number; lastReadMs: number }[] = []
  const liveHistory = agg('editedHistoryList')
  const saveTokens = new Map<string, { startedAt: number; timeout: boolean }>()
  const pendingWs = new Map<string, { sentAt: number; resolved: boolean }>()
  const active = new Set<Awaited<ReturnType<typeof connectCollab>>>()
  const observerA = await connectCollab(env, viewers[0]!.cookie(), projectA, docA)
  const observerB = await connectCollab(env, viewers[1]!.cookie(), projectB, docB)
  active.add(observerA); active.add(observerB)
  const observeDelta = (client: any) => {
    client.text.observe((event: any) => {
      for (const op of event.delta) {
        if (typeof op.insert !== 'string') continue
        for (const m of op.insert.matchAll(/S(\d)_(\d+)_/g)) {
          const tok = m[0]
          const item = pendingWs.get(tok)
          if (item && !item.resolved) {
            item.resolved = true
            pendingWs.delete(tok)
            counters.wsDelivered++
            addAgg(wsAgg, performance.now() - item.sentAt)
          }
        }
      }
    })
  }
  observeDelta(observerA); observeDelta(observerB)
  // Writers: editors 0,1 stay on project A (100KB); editors 2,3 alternate A (100KB) and B (1MiB).
  const writers: Array<{ client: any; docKey: 'a' | 'b'; onA: boolean; busy: boolean }> = []
  for (let w = 0; w < 4; w++) {
    const onA = w < 2
    const u = editors[w] ?? owner
    const client = await connectCollab(env, u.cookie(), onA ? projectA : projectB, onA ? docA : docB)
    await waitFor(() => (client.provider as any).unsyncedChanges === 0, `writer ${w} sync`, { timeoutMs: 15_000, intervalMs: 10 })
    active.add(client)
    writers.push({ client, docKey: onA ? 'a' : 'b', onA, busy: false })
  }
  // Reviewers + 14 readers (2 fixed observers already count as readers).
  const reviewersClients: Array<{ client: any; docKey: 'a' | 'b' }> = []
  for (let r = 0; r < 2; r++) {
    const client = await connectCollab(env, reviewers[r]!.cookie(), r === 0 ? projectA : projectB, r === 0 ? docA : docB)
    await waitFor(() => (client.provider as any).unsyncedChanges === 0, `reviewer ${r} sync`, { timeoutMs: 15_000, intervalMs: 10 })
    active.add(client)
    reviewersClients.push({ client, docKey: r === 0 ? 'a' : 'b' })
  }
  const groups = [readerGroup(), readerGroup()]
  const readers = Array.from({ length: 12 }, (_, i) => ({ index: i + 2, current: (i % 2 ? 'b' : 'a') as 'a' | 'b' }))
  const connectReader = (r: typeof readers[number]) => groups[r.index % groups.length]!.call('connect', {
    index: r.index, base: env.base, cookie: viewers[r.index % viewers.length]!.cookie(),
    project: state.projects[r.current], doc: state.docs[r.current],
  })
  for (const reader of readers) await connectReader(reader)
  let workerStats: any[] = []
  // Helpers for slot replacement and sampled edits.
  const SLOT = 90
  // Reserve distinct cells for 96 edits per writer, more than a full deadline.
  const turns = [0, 0, 0, 0]
  const expected = { a: new Map<number, string>(), b: new Map<number, string>() }
  const pendingSaves = new Set<Promise<void>>()
  const recovery = new SoakRecovery(async key => {
    const [disk, database] = await Promise.all([
      readDiskFile(env, state.projects[key], 'main.tex').then(bytes => bytes.toString()).catch(() => null),
      openPg(env, 2000).then(async db => {
        try { return await storedDocText(db, state.docs[key]) }
        finally { await db.end() }
      }).catch(() => null),
    ])
    return { disk, database }
  })
  const http = new SoakHttp(counters)
  env.measureRequest = http.measure
  const watching = new Set<number>()
  // Stagger writers to bound Yjs rehydration cost on the load generator.
  const nextReceipt = writers.map((_, index) => index * 2000)
  const verifyReceipt = async (index: number, key: 'a' | 'b', token: string, slot: number, start: number) => {
    watching.add(index)
    const id = ++counters.receiptProbes
    let late: ReturnType<SoakRecovery['follow']> | undefined
    try {
      const result = await watchReceipt(writers[index]!.client.provider, id, start, 15_000, {
        timeout(kind) {
          counters.receiptFailures++
          recordError(`receipt ${id} document ${key}: Error: ${kind}`)
          late = recovery.follow({ start, kind, writer: index, document: key, slot }, token,
            () => expected[key].get(slot) === token)
        },
        finish(status, elapsed) { late?.finish(status, elapsed) },
      })
      addAgg(ackAgg, result.ackMs)
      addAgg(receiptAgg, result.savedMs)
      // Later edits may already be present. The sampled cell cannot be
      // reused within the deadline. Verify it in both independent stores.
      const checking = performance.now()
      const db = await openPg(env)
      try {
        const [disk, stored] = await Promise.all([
          readDiskFile(env, state.projects[key], 'main.tex'), storedDocText(db, state.docs[key]),
        ])
        if (disk.toString().slice(slot, slot + SLOT) !== token || stored?.slice(slot, slot + SLOT) !== token) {
          counters.receiptMismatches++
          throw new Error('saved cell mismatch')
        }
        counters.receiptVerified++
        addAgg(verificationAgg, performance.now() - checking)
      } finally { await db.end() }
    } catch (err) {
      if (late) { await late.done; return }
      counters.receiptFailures++
      recordError(`receipt ${id} document ${key}: ${String(err)}`)
    } finally { watching.delete(index) }
  }
  const started = performance.now()
  state.startAt = Date.now()
  if (replay) await fs.writeFile(path.join(env.dataDir, 'data', 'replay-start'), '')
  state.endAt = state.startAt + durationSec * 1000
  state.segments.push({ startedAt: state.startAt, pid: process.pid })
  await privateState(state)
  stopAt = started + durationSec * 1000
  // Never shorten a job's interval to the remaining run time. A timer
  // rounded down by a fraction of a millisecond can fire just before stopAt.
  async function nextJob(interval: number) {
    if (performance.now() + interval >= stopAt) return false
    const until = performance.now() + interval
    while (running && performance.now() < until) await sleep(Math.min(1000, until - performance.now()))
    return running && performance.now() < stopAt
  }
  let seq = 0
  const writerJobs = writers.map(async (w, index) => {
    while (running && performance.now() < stopAt) {
      // Bounded slot replacement: keeps doc size stable despite continuous editing.
      if (w.busy) { await sleep(20); continue }
      const key = w.docKey
      const slot = 800 + (index * 96 + (turns[index]!++ % 96)) * SLOT
      const tok = `S${index}_${state.startAt}${seq++}_`
      const content = (tok + 'x'.repeat(SLOT)).slice(0, SLOT)
      const sampleWs = (seq % 5) === 0
      const sampleSave = (seq % 15) === 0
      if (sampleWs) { pendingWs.set(tok, { sentAt: performance.now(), resolved: false }); counters.wsTokens++ }
      if (sampleSave) { counters.savesExpected++; saveTokens.set(tok, { startedAt: performance.now(), timeout: false }) }
      w.busy = true
      try {
        const client = w.client
        const editing = performance.now()
        client.doc.transact(() => {
          if (client.text.length >= slot + SLOT) client.text.delete(slot, SLOT)
          client.text.insert(slot, content)
        })
        counters.edits++
        expected[key].set(slot, content)
        if (!watching.has(index) && editing - started >= nextReceipt[index]!) {
          nextReceipt[index] = editing - started + 30_000
          const probe = verifyReceipt(index, key, content, slot, editing)
          pendingSaves.add(probe)
          void probe.finally(() => pendingSaves.delete(probe))
        }
        if (sampleSave) {
          const start = saveTokens.get(tok)!.startedAt
          const task = (async () => {
            try {
              let lastReadMs = 0
              while (performance.now() - start < 15_000) {
                const reading = performance.now()
                const disk = await readDiskFile(env, key === 'a' ? projectA : projectB, 'main.tex')
                  .catch(() => { counters.savesReadErrors++; return null })
                lastReadMs = performance.now() - reading
                addAgg(diskAgg, lastReadMs)
                const elapsed = performance.now() - start
                if (elapsed <= 15_000 && disk?.includes(tok)) {
                  addAgg(saveAgg, elapsed)
                  if (elapsed > 5000) counters.savesOver5s++
                  return
                }
                await sleep(100)
              }
              counters.savesTimedOut++
              if (timeouts.length < 64) timeouts.push({ at: Date.now(), writer: index, document: key, slot,
                elapsedMs: performance.now() - start, lastReadMs })
              await recovery.follow({ start, kind: 'autosave', writer: index, document: key, slot }, content,
                () => expected[key].get(slot) === content).done
            } finally { saveTokens.delete(tok) }
          })()
          pendingSaves.add(task)
          void task.finally(() => pendingSaves.delete(task))
        }
      } catch (err) {
        recordError(`writer ${index}: ${String(err)}`)
      } finally {
        w.busy = false
      }
      await sleep(180 + ((index * 53 + seq * 17) % 420))
    }
  })
  // Readers: HTTP file/tree/review/history/PDF reads + periodic WS reconnect/project switch.
  const readerJobs = readers.map(async (r) => {
    let local = r.index
    while (running && performance.now() < stopAt) {
      const action = local++ % 7
      const t = performance.now()
      let res: Response | undefined
      try {
        if (action === 0) res = await api(env, owner.jar, 'GET', `/projects/${projectA}`)
        else if (action === 1) res = await api(env, owner.jar, 'GET', `/projects/${projectA}/files/main.tex`)
        else if (action === 2) res = await api(env, owner.jar, 'GET', `/projects/${projectA}/review`)
        else if (action === 3) res = await api(env, owner.jar, 'GET', `/projects/${projectB}/files/main.tex`)
        else if (action === 4) res = await api(env, owner.jar, 'GET', `/projects/${many}`)
        else if (action === 5) res = await api(env, owner.jar, 'GET', `/projects/${compileA}/history?limit=5`)
        else res = await api(env, owner.jar, 'GET', `/projects/${compileA}/files/main.tex`)
        await res.body?.cancel()
      } catch (err) {
        recordError(`reader http: ${String(err)}`)
      } finally {
        const elapsed = performance.now() - t
        addAgg(apiAgg, elapsed)
        addAgg(routes[action]!, elapsed)
        if (action === 2) addAgg(reviewAgg, elapsed)
      }
      // Reconnect WS every few actions and switch docs to exercise project/file switching.
      if (local % 13 === 0 && running && performance.now() < stopAt) {
        try {
          r.current = r.current === 'a' ? 'b' : 'a'
          await connectReader(r)
          counters.readerReconnects++
        } catch (err) { recordError(`reader reconnect: ${String(err)}`) }
      }
      await sleep(900 + ((r.index * 71 + local * 29) % 1400))
    }
  })
  // Writer switching: writers 2,3 alternate large/small docs every switchSec.
  const switchJob = (async () => {
    while (running && performance.now() < stopAt) {
      if (!await nextJob(switchSec * 1000)) break
      for (const idx of [2, 3]) {
        const w = writers[idx]!
        // Leave writers running until the sampled receipt arrives.
        while (running && (w.busy || watching.has(idx))) await sleep(50)
        if (!running || performance.now() >= stopAt) break
        w.busy = true
        try {
          const nextKey: 'a' | 'b' = w.onA ? 'b' : 'a'
          await w.client.close(); active.delete(w.client)
          const c = await connectCollab(env, (editors[idx] ?? owner).cookie(), nextKey === 'a' ? projectA : projectB, nextKey === 'a' ? docA : docB)
          await waitFor(() => (c.provider as any).unsyncedChanges === 0, 'writer switch sync', { timeoutMs: 15_000, intervalMs: 10 })
          w.client = c; w.docKey = nextKey; w.onA = nextKey === 'a'; active.add(c); counters.writerSwitches++
        } catch (err) { recordError(`writer switch: ${String(err)}`) } finally { w.busy = false }
      }
    }
  })()
  // Keep the seed ranges intact. Separate cells beyond both the writer
  // region and seed suggestions prevent adjacent insertions coalescing.
  const reviewed: Record<'a' | 'b', { marker: string; accepted: boolean }[]> = { a: [], b: [] }
  const reviewerJobs = reviewersClients.map(async (r, idx) => {
    const user = reviewers[idx]!
    const project = r.docKey === 'a' ? projectA : projectB
    let turn = 0
    while (running && performance.now() < stopAt) {
      try {
        const marker = ` SOAKRV${idx}_${state.startAt}_${turn}_ `
        // Accepted suggestions grow the document. Locate a stable line so
        // wrapping around the cell ring can never split a previous marker.
        const at = r.client.text.toString().indexOf(`Soak line ${1300 + turn % 64} with text`)
        if (at < 65000) throw new Error('Review cell missing or overlapping writer region')
        const accepted = (turn++ + idx) % 2 === 1
        const editStart = performance.now()
        applyTrackedEdits(r.client.doc, [{ fromA: at, toA: at, insert: marker }], user.id, Date.now())
        if (clientEdit) addAgg(clientEdit, performance.now() - editStart)
        counters.suggestionsAdded++
        await waitFor(() => r.client.provider.unsyncedChanges === 0, 'reviewer ack', { timeoutMs: 15_000, intervalMs: 5 })
        const st = await getReview(project)
        const own = st.changes.filter((c: any) => c.userId === user.id && c.text === marker)
        if (own.length !== 1) throw new Error('Expected a distinct suggestion')
        const id = own[0].id
        const decision = accepted ? 'accept' : 'reject'
        const t = performance.now()
        const result = await json<any>(env, accepted ? owner.jar : user.jar, 'POST',
          `/projects/${project}/review/changes/${decision}`, { ids: [id] })
        addAgg(decisions[decision], performance.now() - t)
        if (result.count !== 1) throw new Error('Incomplete review decision')
        await waitFor(() => !changesMap(r.client.doc).has(id) && r.client.text.toString().includes(marker) === accepted,
          'review decision propagation', { timeoutMs: 15_000, intervalMs: 50 })
        reviewed[r.docKey].push({ marker, accepted })
        if (accepted) counters.reviewsAccepted++
        else counters.reviewsRejected++
      } catch (err) { recordError(`reviewer ${idx}: ${String(err)}`) }
      if (!await nextJob(20_000 + idx * 5000)) break
    }
  })
  const commentJob = (async () => {
    let n = 0
    while (running && performance.now() < stopAt) {
      try {
        const ytext = writers[0]!.client.text
        const myDoc = writers[0]!.docKey === 'a' ? projectA : projectB
        const myDocId = writers[0]!.docKey === 'a' ? docA : docB
        const res = await api(env, owner.jar, 'POST', `/projects/${myDoc}/review/threads`, {
          json: { docId: myDocId, start: relPos(ytext, 0, 0), end: relPos(ytext, Math.min(10, ytext.length), -1), content: `soak comment ${n++}` },
        })
        await res.text()
        if (res.status === 201) counters.reviewsCreated++
        const st = await getReview(myDoc)
        if (st.threads.length > 250) {
          const old = st.threads.filter((t: any) => !t.messages?.[0]?.content?.startsWith('seed comment')).slice(0, st.threads.length - 220)
          for (const t of old.slice(0, 10)) await api(env, owner.jar, 'DELETE', `/projects/${myDoc}/review/threads/${t.id}`).then(r => r.body?.cancel())
        }
      } catch (err) { recordError(`comment job: ${String(err)}`) }
      if (!await nextJob(20_000)) break
    }
  })()
  // History snapshots and compiles.
  const snapshotJob = (async () => {
    let n = 0
    while (running && performance.now() < stopAt) {
      const t = performance.now()
      try {
        const pid = n++ % 2 === 0 ? projectA : projectB
        const res = await api(env, owner.jar, 'POST', `/projects/${pid}/history/commit`, { json: { message: `soak snapshot ${n}` }, signal: AbortSignal.timeout(30_000) })
        await res.text()
        counters.snapshots++
        if (!res.ok) counters.snapshotErrors++
        addAgg(historyAgg, performance.now() - t)
        const reading = performance.now()
        await json(env, owner.jar, 'GET', `/projects/${pid}/history?limit=5`)
        addAgg(liveHistory, performance.now() - reading)
      } catch { counters.snapshotErrors++ }
      if (!await nextJob(45_000)) break
    }
  })()
  const compileJob = (async () => {
    let n = 0
    while (running && performance.now() < stopAt) {
      const t = performance.now()
      try {
        const useB = n % 3 === 2
        const pid = useB ? compileB : compileA
        const marker = `SOAKCOMPILE_${n}_${Date.now()}`
        if (useB) await putFile(env, owner.jar, pid, 'main.tex', biber(marker)['main.tex'])
        else await putFile(env, owner.jar, pid, 'main.tex', article(marker))
        const c = await compile(env, owner.jar, pid, {})
        counters.compiles++
        if (c.ok && c.body?.status === 'success' && c.body?.buildId) {
          const verified = await verifyCompile(env, owner.jar, pid, c, marker, useB ? 3 : 0)
          if (!verified && useB) recordError(`Biber artifact check failed for ${marker}`)
          if (verified) counters.compilesVerified++; else counters.compileFailures++
          const pdf = await api(env, owner.jar, 'GET', `/projects/${pid}/builds/${c.body.buildId}/output.pdf`)
          await pdf.body?.cancel()
        } else {
          counters.compileFailures++
          if (useB) recordError(`Biber: ${String(c.body?.message ?? c.error ?? c.status).slice(0, 500)}`)
        }
        addAgg(compileAgg, performance.now() - t)
      } catch (err) { counters.compileFailures++; recordError(`compile job: ${String(err)}`) }
      n++
      if (!await nextJob(22_000)) break
    }
  })()
  // Exercise uploads in short preflight runs too. Keep the ten-minute
  // cadence and scheduled backup slot unchanged for the full soak.
  const backupJob = (async () => {
    let interval = durationSec <= 600 ? 30_000 : 600_000
    while (running && performance.now() < stopAt) {
      if (!await nextJob(interval)) break
      interval = 600_000
      if (expectSchedule && Math.abs(Date.now() - slot) < 180_000) continue
      const t = performance.now()
      try {
        const res = await api(env, admin.jar, 'POST', '/admin/backup/run')
        const job = await res.json() as any
        if (!res.ok || !job.id) throw new Error('Backup not accepted')
        await waitFor(async () => {
          const status = await json<any>(env, admin.jar, 'GET', '/admin/backup')
          return status.runs.some((r: any) => r.id === job.id && r.status === 'success')
        }, 'backup completion', { timeoutMs: 90_000, intervalMs: 500 })
        counters.backups++
        addAgg(backupAgg, performance.now() - t)
      } catch { counters.backupErrors++ }
    }
  })()
  // Sampling job (JSONL checkpoint).
  const documentStats = (doc: Y.Doc) => {
    let items = 0, deleted = 0
    for (let item = doc.getText(TEXT_KEY)._start; item; item = item.right) { items++; if (item.deleted) deleted++ }
    return { items, deleted, changes: changesMap(doc).size, comments: commentsMap(doc).size }
  }
  let samplesWritten = 0
  const sampleOne = async (phase: string) => {
    const now = Date.now()
    const host = linuxHost ? await readHost() : undefined
    const cg = linuxHost || replay ? null : await readSlice().catch(() => null)
    const stats = await json<any>(env, admin.jar, 'GET', '/admin/stats', undefined, { signal: AbortSignal.timeout(5000) })
      .catch(err => { recordError(`stats sample ${now}: ${String(err).slice(0, 120)}`); return null })
    const unchangedServices = await inspectBudget(env, linuxHost || replay ? null : slice) === initialServices
    const fdOut = await docker(['exec', containerName(env, 'server'), 'sh', '-c', 'ls /proc/1/fd 2>/dev/null | wc -l'], { allowFailure: true })
    const compilerProcs = await docker(['exec', containerName(env, 'compiler'), 'sh', '-c', 'find /proc -maxdepth 1 -type d -name "[0-9]*" | wc -l'], { allowFailure: true })
    const diskOut = await docker(['exec', containerName(env, 'server'), 'sh', '-c', 'du -sk /data/projects /data/history /data/outputs /data/git-bridge /data/cache 2>/dev/null'], { allowFailure: true })
    const workOut = await docker(['exec', containerName(env, 'compiler'), 'sh', '-c', 'du -sk /work 2>/dev/null'], { allowFailure: true })
    let pgStats: any = null
    try {
      const pg = await (await import('./lib.ts')).openPg(env)
      const conn = await pg.query(`select count(*)::int as total, count(*) filter (where state='active')::int as active, count(*) filter (where wait_event_type='Lock')::int as lock_waiting from pg_stat_activity where datname='coltex'`)
      const locks = await pg.query(`select count(*)::int as waiting from pg_locks where not granted`)
      const size = await pg.query(`select pg_database_size('coltex')::bigint as bytes`)
      const sizes = await pg.query('SELECT id, octet_length(state) AS bytes FROM project_docs WHERE id IN ($1, $2)', [docA, docB])
      pgStats = { stateBytes: Object.fromEntries(sizes.rows.map(row => [row.id === docA ? 'a' : 'b', row.bytes])), connections: conn.rows[0], lockNotGranted: locks.rows[0]?.waiting ?? 0, databaseBytes: Number(size.rows[0]?.bytes ?? 0) }
      await pg.end()
    } catch (err) { recordError(`pg sample: ${String(err)}`) }
    let redisStats: any = null
    let queueCounts: any = null
    try {
      const redis = new Redis(env.redisUrl, { maxRetriesPerRequest: 1, lazyConnect: true })
      await redis.connect()
      const info = await redis.info('memory')
      const clients = await redis.info('clients')
      redisStats = {
        usedMemory: /used_memory:(\d+)/.exec(info)?.[1], maxMemory: /maxmemory:(\d+)/.exec(info)?.[1],
        connectedClients: /connected_clients:(\d+)/.exec(clients)?.[1],
      }
      await redis.quit()
      const q = new Queue('compile', { connection: { host: '127.0.0.1', port: env.valkeyPort, password: env.valkeyPassword } })
      queueCounts = await q.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed')
      await q.close()
    } catch (err) { recordError(`redis sample: ${String(err)}`) }
    const disk = Object.fromEntries(diskOut.stdout.trim().split('\n').filter(Boolean).map(l => { const [kb, dir] = l.trim().split(/\s+/); return [dir, Number(kb) * 1024] }))
    if ('refresh' in dav && !await dav.refresh()) recordError('Missing WebDAV count')
    if (running) workerStats = await Promise.all(groups.map(g => g.call('sample')))
    const sample = {
      workerStats, timeouts,
      recovery: recovery.snapshot(),
      receipts: { probes: counters.receiptProbes, verified: counters.receiptVerified,
        failures: counters.receiptFailures, mismatches: counters.receiptMismatches },
      at: now, elapsedMs: now - state.startAt, phase,
      journal: await journalSample(path.join(env.dataDir, 'data', 'pending-saves')),
      cgroup: cg, host, generator: monitor(),
      observerDocs: running ? { a: documentStats(observerA.doc), b: documentStats(observerB.doc) } : undefined,
      http: http.snapshot(5),
      routes: Object.fromEntries([...series].map(([name, a]) => [name, summarizeAgg(a)])),
      containers: stats ? { process: stats.process, compiler: stats.compiler, services: stats.services, containers: stats.containers } : null,
      postgres: pgStats, redis: redisStats, queue: queueCounts,
      serverFds: Number(fdOut.stdout.trim() || 0), compilerProcessCount: Number(compilerProcs.stdout.trim() || 0), unchangedServices,
      disk: { serverData: disk, compilerWork: Number(workOut.stdout.trim().split(/\s+/)[0] || 0) * 1024 },
      client: {
        edits: counters.edits, ws: summarizeAgg(wsAgg), saves: summarizeAgg(saveAgg), savesExpected: counters.savesExpected, savesOver5s: counters.savesOver5s,
        savesTimedOut: counters.savesTimedOut, savesInterrupted: counters.savesInterrupted, savesReadErrors: counters.savesReadErrors, wsTokens: counters.wsTokens, wsUnresolved: [...pendingWs.values()].filter(x => !x.resolved).length,
        receiptProbes: counters.receiptProbes, receiptVerified: counters.receiptVerified, receiptFailures: counters.receiptFailures, receiptMismatches: counters.receiptMismatches,
        httpRequests: counters.httpRequests, httpErrors: counters.httpErrors, http5xx: counters.http5xx,
        reviewsCreated: counters.reviewsCreated, suggestionsAdded: counters.suggestionsAdded, reviewsRejected: counters.reviewsRejected, reviewsAccepted: counters.reviewsAccepted,
        compiles: counters.compiles, compilesVerified: counters.compilesVerified, compileFailures: counters.compileFailures,
        snapshots: counters.snapshots, snapshotErrors: counters.snapshotErrors, backups: counters.backups, backupErrors: counters.backupErrors,
        readerReconnects: counters.readerReconnects, writerSwitches: counters.writerSwitches, clientErrors: clientErrors.slice(-5),
      },
      latency: { http: summarizeAgg(apiAgg), history: summarizeAgg(historyAgg), compile: summarizeAgg(compileAgg), backup: summarizeAgg(backupAgg), review: summarizeAgg(reviewAgg) },
      activeClientsInProcess: active.size, totalClients: active.size + workerStats.reduce((n, w) => n + w.count, 0),
      fakeWebdavFiles: dav.files.size,
    }
    await fs.appendFile(checkpoint, JSON.stringify(sample) + '\n')
    samplesWritten++
    console.log(`sample ${phase} elapsed=${Math.round(sample.elapsedMs / 1000)}s edits=${counters.edits} saves=${saveAgg.n} timeout=${counters.savesTimedOut} wsUnresolved=${sample.client.wsUnresolved} oom=${host?.oomKills ?? cg?.memoryEvents?.oom_kill ?? '?'} memMB=${Math.round((host?.memoryCurrent ?? cg?.memoryCurrent ?? 0) / 1048576)}`)
    return sample
  }
  // Anchor each deadline to the start. Repeated interval drift can silently
  // lose samples over eight hours. A missed slot must fail the count check.
  await sampleOne('start')
  let deadline = started + sampleSec * 1000
  while (running && performance.now() < stopAt) {
    const remaining = Math.min(deadline, stopAt) - performance.now()
    if (remaining > 0) { await sleep(Math.min(1000, remaining)); continue }
    await sampleOne('soak').catch(err => { recordError(String(err)) })
    deadline += sampleSec * 1000
    while (deadline <= performance.now()) deadline += sampleSec * 1000
  }
  if (replay) await fs.writeFile(path.join(env.dataDir, 'data', 'replay-stop'), '')
  const loadMs = performance.now() - started
  running = false
  const jobs = await Promise.allSettled([...writerJobs, ...readerJobs, ...reviewerJobs, switchJob, commentJob, snapshotJob, compileJob, backupJob])
  for (const job of jobs) if (job.status === 'rejected') recordError(String(job.reason))
  await Promise.all([...pendingSaves])
  const pg = await openPg(env)
  const convergence: Record<string, boolean> = {}
  let scheduledBackups = 0
  try {
    const scheduled = await pg.query("select count(*)::int as n from backup_runs where trigger='schedule' and status='success' and started_at >= $1", [new Date(state.startAt)])
    scheduledBackups = scheduled.rows[0].n
    for (const key of ['a', 'b'] as const) {
      const name = state.projects[key] + '/' + state.docs[key]
      const peers = [...active].filter(c => c.provider.configuration.name === name)
      await waitFor(async () => {
        const text = (await readDiskFile(env, state.projects[key], 'main.tex')).toString()
        const digest = createHash('sha256').update(text).digest('hex')
        const remote = (await Promise.all(groups.map(g => g.call('check')))).flat()
        const expectedReaders = readers.filter(r => r.current === key)
        return remote.length === 12 && expectedReaders.every(r => remote.some(c =>
          c.id === r.index && c.name === name && c.synced && c.hash === digest)) &&
          await readSource(env, owner.jar, state.projects[key], 'main.tex') === text &&
          peers.length > 0 && peers.every(c => c.synced() && c.text.toString() === text) &&
          reviewed[key].every(({ marker, accepted }) => text.includes(marker) === accepted) &&
          [...expected[key]].every(([off, cell]) => text.slice(off, off + SLOT) === cell) &&
          text.split('Soak line 0 with text').length === 2 && await storedDocText(pg, state.docs[key]) === text
      }, 'final convergence ' + name, { timeoutMs: 20_000, intervalMs: 200 }).then(
        () => { convergence[key] = true }, () => { convergence[key] = false },
      )
    }
  } finally { await pg.end() }
  workerStats = await Promise.all(groups.map(g => g.call('sample')))
  const activeCount = active.size + workerStats.reduce((n, w) => n + w.count, 0)
  for (const g of groups) { await g.call('close'); g.disconnect() }
  workerStats = []
  for (const c of [...active]) await c.close().catch(err => recordError(String(err)))
  active.clear()
  await sampleOne('load-stopped')
  const releaseStarted = performance.now()
  while (performance.now() - releaseStarted < releaseSec * 1000) {
    await sleep(Math.min(30000, Math.max(1, releaseSec * 1000 - (performance.now() - releaseStarted))))
    await sampleOne('release')
  }
  await dav.close()
  // Aggregate summary.
  const samples = (await fs.readFile(checkpoint, 'utf8')).split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(s => s.at >= state.startAt)
  const distinctUsers = new Set([owner, ...viewers, ...editors, ...reviewers].map(u => u.id)).size
  const summary = {
    halfHours: Object.fromEntries([...series].map(([name, a]) => [name, a.halfHours()])),
    initialHost, fixture: state.fixture, scope: replay ? 'local-replay' : linuxHost ? 'linux-host' : 'shared-cgroup',
    expectSchedule, scheduledBackups, distinctUsers,
    ok: !interrupted && dav.files.size === Math.min(3, counters.backups + scheduledBackups) && distinctUsers === 20 && (!expectSchedule || scheduledBackups === 1) && (durationSec <= 30 ? counters.backups === 0 : durationSec <= 600 ? counters.backups === 1 : counters.backups > 0) &&
      samples.filter(s => s.phase === 'soak' || s.phase === 'start').length >= Math.floor(durationSec / sampleSec) &&
      (releaseSec === 0 || (samples.at(-1)?.phase === 'release' && performance.now() - releaseStarted >= releaseSec * 1000)) &&
      journalHealthy(samples) && samples.every(s => healthySoakCounters(s.containers?.process?.soak)) &&
      samples.at(-1)?.queue?.active === 0 && samples.at(-1)?.queue?.waiting === 0 && activeCount === 20 && convergence.a && convergence.b && clientErrors.length === 0 &&
      counters.reviewsAccepted > 0 && counters.reviewsRejected > 0 &&
      counters.reviewsAccepted + counters.reviewsRejected === counters.suggestionsAdded &&
      reviewAgg.n > 0 && (durationSec < 5400 || (summarizeAgg(routes[2]!).p95 ?? Infinity) < 300) &&
      counters.receiptProbes >= writers.length && counters.receiptVerified === counters.receiptProbes &&
      counters.receiptFailures === 0 && counters.receiptMismatches === 0 &&
      counters.savesExpected === saveAgg.n && counters.savesTimedOut === 0 && counters.savesReadErrors === 0 &&
      counters.wsDelivered === counters.wsTokens && counters.compileFailures === 0 && counters.compilesVerified > 0 &&
      counters.httpErrors === 0 && counters.snapshotErrors === 0 && counters.backupErrors === 0 &&
      samples.every(s => s.unchangedServices && (replay || (linuxHost
        ? s.host?.oomKills === initialHost?.oomKills && s.host.memoryCurrent > 0 && s.host.cores === initialHost?.cores
        : s.cgroup?.memoryEvents?.oom_kill === 0 &&
        s.cgroup.memoryCurrent > 0 && s.cgroup.cpuMax === '200000 100000' && s.cgroup.memoryMax === '4294967296')) &&
        s.containers?.process?.soak && s.postgres && s.redis && s.queue && s.serverFds > 0 && s.compilerProcessCount > 0) &&
      samples.every((s, i) => !i || s.phase !== 'soak' || s.at - samples[i-1].at < sampleSec * 2500) &&
      loadMs >= durationSec * 1000,
    interrupted, timeouts, recovery: recovery.snapshot(), complete: !interrupted && loadMs >= durationSec * 1000,
    activeCount, convergence, releaseMs: performance.now() - releaseStarted, durationRequestedSec: durationSec, releaseSec, sampleSec, switchSec,
    startedAt: new Date(state.startAt).toISOString(), finishedAt: new Date().toISOString(), actualDurationMs: loadMs,
    segments: state.segments, sampleCount: samples.length, samplesWrittenThisRun: samplesWritten,
    http: http.snapshot(),
    counters, latency: { transportAck: summarizeAgg(ackAgg), saveReceipt: summarizeAgg(receiptAgg), receiptCheck: summarizeAgg(verificationAgg), ws: summarizeAgg(wsAgg), autosave: summarizeAgg(saveAgg), http: summarizeAgg(apiAgg), history: summarizeAgg(historyAgg), compile: summarizeAgg(compileAgg), backup: summarizeAgg(backupAgg), review: summarizeAgg(reviewAgg) },
    errors: clientErrors.slice(-50),
    finalSample: samples.at(-1), checkpoint, fakeWebdavFilesKept: dav.files.size,
  }
  await fs.writeFile(summaryFile + '.tmp', JSON.stringify(summary, null, 2), { mode: 0o600, flush: true })
  await fs.rename(summaryFile + '.tmp', summaryFile)
  // Also keep state updated for optional resume.
  await privateState(state)
  console.log(JSON.stringify({ done: true, summaryFile, durationMs: summary.actualDurationMs, samples: samples.length, counters, latency: summary.latency }))
  if (cleanup) {
    await compose(env, ['down', '-v', '--remove-orphans'], { allowFailure: true, env: composeEnv, timeout: 90_000 }).catch(() => {})
    if (!linuxHost && !replay) await sh(sliceTool, ['destroy', slice]).catch(() => {})
    if (!linuxHost && !replay) await docker(['rm', '-f', helper], { allowFailure: true })
  }
  process.exit(summary.ok ? 0 : 1)
}

try { await main() }
finally {
  for (const reader of readers) if (reader.connected) reader.disconnect()
  if (davId) await docker(['rm', '-f', davId], { allowFailure: true })
}
