// Continuous mixed load on a dedicated Linux machine or a disposable shared
// cgroup. A resumed fixture begins a new continuous measurement interval.
import fs from 'node:fs/promises'
import os from 'node:os'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { Queue } from 'bullmq'
import { Redis } from 'ioredis'
import * as Y from 'yjs'
import yazl from 'yazl'
import { applyTrackedEdits, relPos, TEXT_KEY } from '@coltex/review'
import {
  addMember, api, compile, verifyCompile, compose, connectCollab, containerName, inspectBudget, createCommentFromDoc, createProject, docker,
  getFile, inviteUser, jarCookie, json, newJar, parseFlags, putFile, readSource, resolveDoc, round, setupAdmin, sleep,
  stats, openPg, storedDocText, readDiskFile, valEnv, waitFor, waitHealthy, type CookieJar, type User,
} from './lib.ts'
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
  VAL_CGROUP_PARENT: linuxHost ? '' : slice, VAL_COMPILER_CPUS: '2', VAL_COMPILER_MEMORY: '4g', VAL_COMPILE_CONCURRENCY: '1', VAL_COMPILE_TIMEOUT: '60',
}
const agg = () => ({ n: 0, sum: 0, max: 0, values: [] as number[] })
const addAgg = (a: { n: number; sum: number; max: number; values: number[] }, ms: number) => {
  a.n++; a.sum += ms; a.max = Math.max(a.max, ms)
  a.values.push(ms)
}
const summarizeAgg = (a: { n: number; sum: number; max: number; values: number[] }) => {
  const s = stats(a.values)
  return { n: a.n, p50: s.p50, p95: s.p95, p99: s.p99, max: a.n ? round(Math.max(a.max, s.max ?? 0)) : null, mean: a.n ? round(a.sum / a.n) : null }
}
const restoreUser = (u: any): User => {
  const jar: CookieJar = new Map(u.jar)
  return { id: u.id, email: u.email, name: u.name, password: u.password, jar, cookie: () => jarCookie(jar) }
}
const dumpUser = (u: User) => ({ id: u.id, email: u.email, name: u.name, password: u.password, jar: [...u.jar] })

async function sh(file: string, args: string[]) {
  return execFileAsync('bash', [file, ...args], { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 })
}
function makeZip(items: Array<{ name: string; data: Buffer | string }>): Promise<Buffer> {
  const zip = new yazl.ZipFile()
  for (const it of items) zip.addBuffer(Buffer.isBuffer(it.data) ? it.data : Buffer.from(it.data), it.name)
  zip.end()
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    zip.outputStream.on('data', (c: Buffer) => chunks.push(c))
    zip.outputStream.on('end', () => resolve(Buffer.concat(chunks)))
    zip.outputStream.on('error', reject)
  })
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
  if (!linuxHost) {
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
  if (linuxHost) await fs.mkdir(env.dataDir, { mode: 0o700 })
  await compose(env, ['down', '-v', '--remove-orphans'], { allowFailure: true, env: composeEnv, timeout: 90_000 })
  if (!linuxHost) await fs.rm(env.dataDir, { recursive: true, force: true })
  const dirs = [env.dataDir, path.join(env.dataDir, 'data'), path.join(env.dataDir, 'data', 'projects'), path.join(env.dataDir, 'data', 'outputs')]
  for (const p of dirs) await fs.mkdir(p, { recursive: true })
  for (const p of dirs) await fs.chmod(p, linuxHost ? (p === env.dataDir ? 0o700 : 0o770) : 0o777)
  if (linuxHost) {
    for (const p of dirs.slice(1)) await fs.chown(p, 1000, 1000)
  }
  if (!linuxHost) await sh(sliceTool, ['destroy', slice]).catch(() => {})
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
  const projectA = await createProject(env, owner.jar, 'Soak A small', { 'main.tex': makeText(100 * 1024), 'notes.tex': makeText(32 * 1024) })
  const projectB = await createProject(env, owner.jar, 'Soak B large', { 'main.tex': makeText(1024 * 1024), 'notes.tex': makeText(64 * 1024) })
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
  return {
    version: 1, startAt: Date.now(), endAt: Date.now() + durationSec * 1000, durationSec, seeded: true,
    admin: dumpUser(admin), owner: dumpUser(owner), editors: editors.map(dumpUser), reviewers: reviewers.map(dumpUser), viewers: viewers.map(dumpUser),
    projects: { a: projectA, b: projectB, compileA, compileB, many },
    docs: { a: docA, b: docB },
    switches: 0, segments: [] as Array<{ startedAt: number; pid: number }>,
  }
}

async function main() {
  let bindAddress: string | undefined
  const initialHost = linuxHost ? await readHost() : undefined
  if (linuxHost) {
    const engine = (await docker(['info', '-f', '{{.Name}}'])).stdout.trim()
    if (engine !== os.hostname() || !Number.isFinite(initialHost?.oomKills)) throw new Error('Unexpected host or counters')
    bindAddress = (await docker(['network', 'inspect', 'bridge', '-f', '{{(index .IPAM.Config 0).Gateway}}'])).stdout.trim()
    if (!/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(bindAddress)) throw new Error('Private Docker gateway required')
  }
  let state: State
  if (resume) {
    state = JSON.parse(await fs.readFile(stateFile, 'utf8'))
    if (state.instance !== instance) throw new Error('Checkpoint belongs to another instance')
    await ensureStack()
    await waitHealthy(env, 60_000)
  } else {
    state = await seed()
  }
  state.instance = instance
  const initialServices = await inspectBudget(env, linuxHost ? null : slice)
  await privateState(state)
  const admin = restoreUser(state.admin), owner = restoreUser(state.owner)
  const editors = state.editors.map(restoreUser), reviewers = state.reviewers.map(restoreUser), viewers = state.viewers.map(restoreUser)
  const { a: projectA, b: projectB, compileA, compileB, many } = state.projects
  const { a: docA, b: docB } = state.docs
  const davPassword = randomBytes(24).toString('hex')
  const dav = await startValidationWebDav({ username: 'soak', password: davPassword, bindAddress })
  // Leave the scheduler an uncontested slot during longer runs.
  const slot = Math.ceil((Date.now() + 10 * 60_000) / 3600_000) * 3600_000
  const expectSchedule = durationSec >= 5400
  const backupUrl = `${dav.containerUrl}/backups/`
  await json(env, admin.jar, 'PUT', '/admin/backup', { url: backupUrl, username: 'soak', password: davPassword, schedule: 'daily', hour: new Date(slot).getUTCHours(), timeZone: 'UTC', keep: 3 })

  let stopAt = 0
  const wsAgg = agg(), saveAgg = agg(), apiAgg = agg(), historyAgg = agg(), compileAgg = agg(), backupAgg = agg(), reviewAgg = agg()
  const counters = { savesInterrupted: 0, edits: 0, wsTokens: 0, wsUnresolved: 0, savesExpected: 0, savesOver5s: 0, savesTimedOut: 0, savesReadErrors: 0, httpRequests: 0, httpErrors: 0, http5xx: 0, reviewsCreated: 0, reviewsRejected: 0, suggestionsAdded: 0, compiles: 0, compilesVerified: 0, compileFailures: 0, snapshots: 0, snapshotErrors: 0, backups: 0, backupErrors: 0, readerReconnects: 0, writerSwitches: 0, wsDelivered: 0 }
  const clientErrors: string[] = []
  let running = true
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
  const readers: Array<{ client: any; fixed: boolean; index: number; current: 'a' | 'b' }> = [
    { client: observerA, fixed: true, index: 0, current: 'a' },
    { client: observerB, fixed: true, index: 1, current: 'b' },
  ]
  for (let i = 0; i < 12; i++) {
    const docKey: 'a' | 'b' = i % 2 === 0 ? 'a' : 'b'
    const viewer = viewers[(i + 2) % viewers.length]!
    const c = await connectCollab(env, viewer.cookie(), docKey === 'a' ? projectA : projectB, docKey === 'a' ? docA : docB)
    await waitFor(() => (c.provider as any).unsyncedChanges === 0, `reader ${i} sync`, { timeoutMs: 15_000, intervalMs: 10 })
    active.add(c)
    readers.push({ client: c, fixed: false, index: i + 2, current: docKey })
  }
  // Helpers for slot replacement and sampled edits.
  const SLOT = 90
  // Reserve distinct cells for 96 edits per writer, more than a full deadline.
  const turns = [0, 0, 0, 0]
  const expected = { a: new Map<number, string>(), b: new Map<number, string>() }
  const pendingSaves = new Set<Promise<void>>()
  const started = performance.now()
  state.startAt = Date.now()
  state.endAt = state.startAt + durationSec * 1000
  state.segments.push({ startedAt: state.startAt, pid: process.pid })
  await privateState(state)
  stopAt = started + durationSec * 1000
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
        client.doc.transact(() => {
          if (client.text.length >= slot + SLOT) client.text.delete(slot, SLOT)
          client.text.insert(slot, content)
        })
        counters.edits++
        expected[key].set(slot, content)
        if (sampleSave) {
          const start = saveTokens.get(tok)!.startedAt
          const task = (async () => {
            try {
              while (performance.now() - start < 15_000) {
                const disk = await readDiskFile(env, key === 'a' ? projectA : projectB, 'main.tex')
                  .catch(() => { counters.savesReadErrors++; return null })
                const elapsed = performance.now() - start
                if (elapsed <= 15_000 && disk?.includes(tok)) {
                  addAgg(saveAgg, elapsed)
                  if (elapsed > 5000) counters.savesOver5s++
                  return
                }
                await sleep(100)
              }
              counters.savesTimedOut++
            } finally { saveTokens.delete(tok) }
          })()
          pendingSaves.add(task)
          void task.finally(() => pendingSaves.delete(task))
        }
      } catch (err) {
        clientErrors.push(`writer ${index}: ${String(err)}`)
      } finally {
        w.busy = false
      }
      await sleep(180 + ((index * 53 + seq * 17) % 420))
    }
  })
  // Readers: HTTP file/tree/review/history/PDF reads + periodic WS reconnect/project switch.
  const readerJobs = readers.map(async (r) => {
    if (r.fixed) return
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
        counters.httpRequests++
        if (res.status >= 500) counters.http5xx++
        if (!res.ok) counters.httpErrors++
        await res.arrayBuffer().catch(() => {})
      } catch (err) {
        counters.httpRequests++; counters.httpErrors++; clientErrors.push(`reader http: ${String(err)}`)
      } finally {
        addAgg(apiAgg, performance.now() - t)
      }
      // Reconnect WS every few actions and switch docs to exercise project/file switching.
      if (local % 13 === 0 && running && performance.now() < stopAt) {
        try {
          const old = r.client
          await old.close()
          active.delete(old)
          r.current = r.current === 'a' ? 'b' : 'a'
          const c = await connectCollab(env, viewers[r.index % viewers.length]!.cookie(), r.current === 'a' ? projectA : projectB, r.current === 'a' ? docA : docB)
          await waitFor(() => (c.provider as any).unsyncedChanges === 0, 'reader reconnect sync', { timeoutMs: 15_000, intervalMs: 10 })
          r.client = c; active.add(c); counters.readerReconnects++
        } catch (err) { clientErrors.push(`reader reconnect: ${String(err)}`) }
      }
      await sleep(900 + ((r.index * 71 + local * 29) % 1400))
    }
  })
  // Writer switching: writers 2,3 alternate large/small docs every switchSec.
  const switchJob = (async () => {
    while (running && performance.now() < stopAt) {
      await sleep(Math.min(switchSec * 1000, Math.max(1000, stopAt - performance.now())))
      if (!running || performance.now() >= stopAt) break
      for (const idx of [2, 3]) {
        const w = writers[idx]!
        try {
          // Do not tear down a connection during a sampled save; wait briefly for a safe point.
          const waitUntil = Date.now() + 5000
          while (w.busy && Date.now() < waitUntil) await sleep(50)
          if (w.busy) continue
          w.busy = true
          const nextKey: 'a' | 'b' = w.onA ? 'b' : 'a'
          await w.client.close(); active.delete(w.client)
          const c = await connectCollab(env, (editors[idx] ?? owner).cookie(), nextKey === 'a' ? projectA : projectB, nextKey === 'a' ? docA : docB)
          await waitFor(() => (c.provider as any).unsyncedChanges === 0, 'writer switch sync', { timeoutMs: 15_000, intervalMs: 10 })
          w.client = c; w.docKey = nextKey; w.onA = nextKey === 'a'; active.add(c); counters.writerSwitches++
        } catch (err) { clientErrors.push(`writer switch: ${String(err)}`) } finally { w.busy = false }
      }
    }
  })()
  // Reviewers add bounded tracked suggestions and withdraw old ones.
  const reviewerJobs = reviewersClients.map(async (r, idx) => {
    const user = reviewers[idx]!
    while (running && performance.now() < stopAt) {
      try {
        applyTrackedEdits(r.client.doc, [{ fromA: r.client.text.length, toA: r.client.text.length, insert: ` SOAKRV${idx}_${seq++}_ ` }], user.id, Date.now())
        counters.suggestionsAdded++
        await waitFor(() => (r.client.provider as any).unsyncedChanges === 0, 'reviewer ack', { timeoutMs: 15_000, intervalMs: 5 })
        const st = await json<any>(env, owner.jar, 'GET', `/projects/${r.docKey === 'a' ? projectA : projectB}/review`)
        const own = st.changes.filter((c: any) => c.userId === user.id)
        if (own.length > 150) {
          const ids = own.slice(0, own.length - 140).map((c: any) => c.id)
          const t = performance.now()
          const rej = await api(env, user.jar, 'POST', `/projects/${r.docKey === 'a' ? projectA : projectB}/review/changes/reject`, { json: { ids } })
          const body: any = await rej.json().catch(() => ({}))
          if (!rej.ok || body.count !== ids.length) throw new Error('Incomplete review withdrawal')
          counters.reviewsRejected += body?.count ?? 0
          addAgg(reviewAgg, performance.now() - t)
        }
      } catch (err) { clientErrors.push(`reviewer ${idx}: ${String(err)}`) }
      await sleep(Math.min(20_000 + idx * 5000, Math.max(1, stopAt - performance.now())))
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
        else counters.httpErrors++
        const st = await json<any>(env, owner.jar, 'GET', `/projects/${myDoc}/review`)
        if (st.threads.length > 250) {
          const old = st.threads.filter((t: any) => !t.messages?.[0]?.content?.startsWith('seed comment')).slice(0, st.threads.length - 220)
          for (const t of old.slice(0, 10)) await api(env, owner.jar, 'DELETE', `/projects/${myDoc}/review/threads/${t.id}`).then(r => { if (!r.ok) counters.httpErrors++; return r.body?.cancel?.() })
        }
      } catch (err) { clientErrors.push(`comment job: ${String(err)}`) }
      await sleep(Math.min(20_000, Math.max(1, stopAt - performance.now())))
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
      } catch { counters.snapshotErrors++ }
      await sleep(Math.max(1000, Math.min(45_000, stopAt - performance.now())))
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
          if (!verified && useB) clientErrors.push(`Biber artifact check failed for ${marker}`)
          if (verified) counters.compilesVerified++; else counters.compileFailures++
          const pdf = await api(env, owner.jar, 'GET', `/projects/${pid}/builds/${c.body.buildId}/output.pdf`)
          if (!pdf.ok) counters.httpErrors++
          await pdf.arrayBuffer().catch(() => {})
        } else {
          counters.compileFailures++
          if (useB) clientErrors.push(`Biber: ${String(c.body?.message ?? c.error ?? c.status).slice(0, 500)}`)
        }
        addAgg(compileAgg, performance.now() - t)
      } catch (err) { counters.compileFailures++; clientErrors.push(`compile job: ${String(err)}`) }
      n++
      await sleep(Math.max(1000, Math.min(22_000, stopAt - performance.now())))
    }
  })()
  const backupJob = (async () => {
    while (running && performance.now() < stopAt) {
      await sleep(Math.min(10 * 60_000, Math.max(1000, stopAt - performance.now())))
      if (!running || performance.now() >= stopAt) break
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
  let samplesWritten = 0
  const sampleOne = async (phase: string) => {
    const now = Date.now()
    const host = linuxHost ? await readHost() : undefined
    const cg = linuxHost ? null : await readSlice().catch(() => null)
    const stats = await api(env, admin.jar, 'GET', '/admin/stats', { signal: AbortSignal.timeout(5000) }).then(async r => r.ok ? r.json() : null).catch(() => null) as any
    const unchangedServices = await inspectBudget(env, linuxHost ? null : slice) === initialServices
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
      pgStats = { connections: conn.rows[0], lockNotGranted: locks.rows[0]?.waiting ?? 0, databaseBytes: Number(size.rows[0]?.bytes ?? 0) }
      await pg.end()
    } catch (err) { clientErrors.push(`pg sample: ${String(err)}`) }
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
    } catch (err) { clientErrors.push(`redis sample: ${String(err)}`) }
    const disk = Object.fromEntries(diskOut.stdout.trim().split('\n').filter(Boolean).map(l => { const [kb, dir] = l.trim().split(/\s+/); return [dir, Number(kb) * 1024] }))
    const sample = {
      at: now, elapsedMs: now - state.startAt, phase,
      cgroup: cg, host,
      containers: stats ? { process: stats.process, compiler: stats.compiler, services: stats.services, containers: stats.containers } : null,
      postgres: pgStats, redis: redisStats, queue: queueCounts,
      serverFds: Number(fdOut.stdout.trim() || 0), compilerProcessCount: Number(compilerProcs.stdout.trim() || 0), unchangedServices,
      disk: { serverData: disk, compilerWork: Number(workOut.stdout.trim().split(/\s+/)[0] || 0) * 1024 },
      client: {
        edits: counters.edits, ws: summarizeAgg(wsAgg), saves: summarizeAgg(saveAgg), savesExpected: counters.savesExpected, savesOver5s: counters.savesOver5s,
        savesTimedOut: counters.savesTimedOut, savesInterrupted: counters.savesInterrupted, savesReadErrors: counters.savesReadErrors, wsTokens: counters.wsTokens, wsUnresolved: [...pendingWs.values()].filter(x => !x.resolved).length,
        httpRequests: counters.httpRequests, httpErrors: counters.httpErrors, http5xx: counters.http5xx,
        reviewsCreated: counters.reviewsCreated, suggestionsAdded: counters.suggestionsAdded, reviewsRejected: counters.reviewsRejected,
        compiles: counters.compiles, compilesVerified: counters.compilesVerified, compileFailures: counters.compileFailures,
        snapshots: counters.snapshots, snapshotErrors: counters.snapshotErrors, backups: counters.backups, backupErrors: counters.backupErrors,
        readerReconnects: counters.readerReconnects, writerSwitches: counters.writerSwitches, clientErrors: clientErrors.slice(-5),
      },
      latency: { http: summarizeAgg(apiAgg), history: summarizeAgg(historyAgg), compile: summarizeAgg(compileAgg), backup: summarizeAgg(backupAgg), review: summarizeAgg(reviewAgg) },
      activeClientsInProcess: active.size,
      fakeWebdavFiles: dav.files.size,
    }
    await fs.appendFile(checkpoint, JSON.stringify(sample) + '\n')
    samplesWritten++
    console.log(`sample ${phase} elapsed=${Math.round(sample.elapsedMs / 1000)}s edits=${counters.edits} saves=${saveAgg.n} timeout=${counters.savesTimedOut} wsUnresolved=${sample.client.wsUnresolved} oom=${host?.oomKills ?? cg?.memoryEvents?.oom_kill ?? '?'} memMB=${Math.round((host?.memoryCurrent ?? cg?.memoryCurrent ?? 0) / 1048576)}`)
    return sample
  }
  let sampling = Promise.resolve()
  const sampler = setInterval(() => {
    sampling = sampling.then(() => sampleOne('soak')).then(() => {}, err => { clientErrors.push(String(err)) })
  }, sampleSec * 1000)
  await sampleOne('start')
  // Wait for the soak window.
  while (performance.now() < stopAt) await sleep(Math.min(1000, Math.max(1, stopAt - performance.now())))
  const loadMs = performance.now() - started
  running = false
  clearInterval(sampler)
  await sampling
  const jobs = await Promise.allSettled([...writerJobs, ...readerJobs, ...reviewerJobs, switchJob, commentJob, snapshotJob, compileJob, backupJob])
  for (const job of jobs) if (job.status === 'rejected') clientErrors.push(String(job.reason))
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
        return peers.length > 0 && peers.every(c => c.synced() && c.text.toString() === text) &&
          [...expected[key]].every(([off, cell]) => text.slice(off, off + SLOT) === cell) &&
          text.split('Soak line 0 with text').length === 2 && await storedDocText(pg, state.docs[key]) === text
      }, 'final convergence ' + name, { timeoutMs: 20_000, intervalMs: 200 }).then(
        () => { convergence[key] = true }, () => { convergence[key] = false },
      )
    }
  } finally { await pg.end() }
  const activeCount = active.size
  for (const c of [...active]) await c.close().catch(err => clientErrors.push(String(err)))
  active.clear()
  await sampleOne('load-stopped')
  const releaseStarted = performance.now()
  while (performance.now() - releaseStarted < releaseSec * 1000) {
    await sleep(Math.min(30000, Math.max(1, releaseSec * 1000 - (performance.now() - releaseStarted))))
    await sampleOne('release')
  }
  await dav.close().catch(() => {})
  // Aggregate summary.
  const samples = (await fs.readFile(checkpoint, 'utf8')).split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(s => s.at >= state.startAt)
  const distinctUsers = new Set([owner, ...viewers, ...editors, ...reviewers].map(u => u.id)).size
  const summary = {
    initialHost, scope: linuxHost ? 'linux-host' : 'shared-cgroup',
    expectSchedule, scheduledBackups, distinctUsers,
    ok: distinctUsers === 20 && (!expectSchedule || scheduledBackups === 1) && (durationSec <= 600 || counters.backups > 0) &&
      samples.filter(s => s.phase === 'soak' || s.phase === 'start').length >= Math.floor(durationSec / sampleSec) &&
      (releaseSec === 0 || (samples.at(-1)?.phase === 'release' && performance.now() - releaseStarted >= releaseSec * 1000)) &&
      samples.at(-1)?.queue?.active === 0 && samples.at(-1)?.queue?.waiting === 0 && activeCount === 20 && convergence.a && convergence.b && clientErrors.length === 0 &&
      counters.savesExpected === saveAgg.n && counters.savesTimedOut === 0 && counters.savesReadErrors === 0 &&
      counters.wsDelivered === counters.wsTokens && counters.compileFailures === 0 && counters.compilesVerified > 0 &&
      counters.httpErrors === 0 && counters.snapshotErrors === 0 && counters.backupErrors === 0 &&
      samples.every(s => s.unchangedServices && (linuxHost
        ? s.host?.oomKills === initialHost?.oomKills && s.host.memoryCurrent > 0 && s.host.cores === initialHost?.cores
        : s.cgroup?.memoryEvents?.oom_kill === 0 &&
        s.cgroup.memoryCurrent > 0 && s.cgroup.cpuMax === '200000 100000' && s.cgroup.memoryMax === '4294967296') &&
        s.containers && s.postgres && s.redis && s.queue && s.serverFds > 0 && s.compilerProcessCount > 0) &&
      samples.every((s, i) => !i || s.phase !== 'soak' || s.at - samples[i-1].at < sampleSec * 2500) &&
      loadMs >= durationSec * 1000,
    activeCount, convergence, releaseMs: performance.now() - releaseStarted, durationRequestedSec: durationSec, releaseSec, sampleSec, switchSec,
    startedAt: new Date(state.startAt).toISOString(), finishedAt: new Date().toISOString(), actualDurationMs: loadMs,
    segments: state.segments, sampleCount: samples.length, samplesWrittenThisRun: samplesWritten,
    counters, latency: { ws: summarizeAgg(wsAgg), autosave: summarizeAgg(saveAgg), http: summarizeAgg(apiAgg), history: summarizeAgg(historyAgg), compile: summarizeAgg(compileAgg), backup: summarizeAgg(backupAgg), review: summarizeAgg(reviewAgg) },
    errors: clientErrors.slice(-50),
    finalSample: samples.at(-1), checkpoint, fakeWebdavFilesKept: dav.files.size,
  }
  await fs.writeFile(summaryFile, JSON.stringify(summary, null, 2))
  // Also keep state updated for optional resume.
  await privateState(state)
  console.log(JSON.stringify({ done: true, summaryFile, durationMs: summary.actualDurationMs, samples: samples.length, counters, latency: summary.latency }))
  if (cleanup) {
    await compose(env, ['down', '-v', '--remove-orphans'], { allowFailure: true, env: composeEnv, timeout: 90_000 }).catch(() => {})
    if (!linuxHost) await sh(sliceTool, ['destroy', slice]).catch(() => {})
    if (!linuxHost) await docker(['rm', '-f', helper], { allowFailure: true })
  }
  process.exit(summary.ok ? 0 : 1)
}

await main()
