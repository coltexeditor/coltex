/**
 * Isolated real-WebSocket capacity probe for collaborative editing and reviewer
 * suggestion validation. Creates its own temporary test database (TEST_DB) and
 * synthetic projects; never run it against the preview database.
 *
 * Examples:
 *   node --env-file-if-exists=../../.env benchmarks/collab-load.ts --mode normal --clients 20 --editors 4 --size 102400
 *   node --env-file-if-exists=../../.env benchmarks/collab-load.ts --mode reviewer --reviewers 2 --existing 500
 */
import type { AddressInfo } from 'node:net'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { HocuspocusProvider } from '@hocuspocus/provider'
import * as Y from 'yjs'
import { TEXT_KEY, applyTrackedEdits, changesMap, relPos } from '@coltex/review'
import { cookieFrom, createBenchmarkApp } from '../test/helpers.ts'

const arg = (name: string, fallback: number) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : fallback
}
const mode = process.argv.includes('--reviewer') || process.argv.includes('--mode') && process.argv[process.argv.indexOf('--mode') + 1] === 'reviewer' ? 'reviewer' : 'normal'
const CLIENTS = arg('clients', 10)
const EDITORS = arg('editors', mode === 'reviewer' ? 1 : Math.min(CLIENTS, 4))
const REVIEWERS = mode === 'reviewer' ? arg('reviewers', 2) : 0
const DOCS = arg('docs', 1)
const PROJECTS = arg('projects', 1)
const SIZE = arg('size', 100 * 1024)
const EXISTING = arg('existing', 100)
const ROUNDS = arg('rounds', 10)
const INTERVAL = arg('interval', 30)
const pct = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.max(0, Math.ceil(xs.length * q) - 1))] ?? 0
const round = (n: number) => Math.round(n * 100) / 100
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

function makeText(bytes: number) {
  const lines: string[] = []
  let i = 0
  while (bytes > 0) {
    const line = `Line ${i}: collaborative text with colour and 中文 ${i % 97}.\n`
    const length = Buffer.byteLength(line)
    if (length > bytes) break
    lines.push(line)
    bytes -= length
    i++
  }
  return lines.join('') + 'x'.repeat(bytes)
}

if (![CLIENTS, DOCS, PROJECTS, SIZE, ROUNDS].every(n => Number.isSafeInteger(n) && n > 0) ||
    ![EDITORS, REVIEWERS, INTERVAL, EXISTING].every(n => Number.isSafeInteger(n) && n >= 0) ||
    EDITORS + REVIEWERS < 1 || EDITORS + REVIEWERS > CLIENTS || DOCS * PROJECTS > CLIENTS) {
  throw new Error('Provide enough clients for all active editors and reviewers and at least one per document')
}

await using t = await createBenchmarkApp()
using resources = new DisposableStack()
await t.app.listen({ host: '127.0.0.1', port: 0 })
const wsUrl = `ws://127.0.0.1:${(t.app.server.address() as AddressInfo).port}/api/collab`
const setup = await t.app.inject({ method: 'POST', url: '/api/setup', payload: { name: 'Owner', email: 'owner@lab.test', password: 'Correct-horse-1' } })
const ownerCookie = cookieFrom(setup)
const ownerId = (await t.app.inject({ method: 'GET', url: '/api/auth/get-session', headers: { cookie: ownerCookie } })).json().user.id as string
const api = (method: string, url: string, cookie: string, payload?: unknown) => t.app.inject({
  method: method as 'GET', url: `/api${url}`, headers: { cookie, ...(payload !== undefined ? { 'content-type': 'application/json' } : {}) },
  ...(payload !== undefined ? { payload: payload as string } : {}),
})

async function makeUser(name: string) {
  const invite = (await api('POST', '/admin/invites', ownerCookie, { email: `${name}@lab.test` })).json()
  return cookieFrom(await t.app.inject({
    method: 'POST', url: `/api/invites/${invite.token}/accept`, payload: { name, email: `${name}@lab.test`, password: `${name[0]!.toUpperCase()}${name.slice(1)}-password-1` },
  }))
}

async function newProject(name: string) {
  return (await api('POST', '/projects', ownerCookie, { name })).json().id as string
}

type Client = { index: number; doc: Y.Doc; ytext: Y.Text; provider: HocuspocusProvider; projectId: string; docId: string; group: number; userId: string; reviewer: boolean }
type Pending = { sender: number; sentAt: number; seen: Set<number>; expected: number; resolved: boolean }

// SQL select count and RSS sampling (diagnostics only).
const origSelect = (t.db as any).select.bind(t.db)
let selects = 0
;(t.db as any).select = (...args: unknown[]) => { selects++; return origSelect(...args) }

const projects: string[] = []
const docGroups: { projectId: string; docId: string; path: string }[] = []
const text = makeText(SIZE)
for (let p = 0; p < PROJECTS; p++) {
  const projectId = await newProject(`${mode}-${p}`)
  projects.push(projectId)
  for (let d = 0; d < DOCS; d++) {
    const path = `doc${d}.tex`
    await t.store.writeFile(projectId, path, text)
    const docId = await t.collab.resolveDoc(projectId, path)
    docGroups.push({ projectId, docId, path })
  }
}

const clients: Client[] = []
async function connect(cookie: string, projectId: string, docId: string, group: number, userId: string, reviewer = false): Promise<Client> {
  const doc = new Y.Doc()
  const provider = new HocuspocusProvider({ url: wsUrl, name: `${projectId}/${docId}`, document: doc, token: cookie })
  resources.defer(() => provider.destroy())
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WebSocket sync timeout')), 15_000)
    provider.on('synced', () => { clearTimeout(timer); resolve() })
    provider.on('authenticationFailed', () => { clearTimeout(timer); reject(new Error('WebSocket authentication failed')) })
  })
  const client = { index: clients.length, doc, ytext: doc.getText(TEXT_KEY), provider, projectId, docId, group, userId, reviewer }
  clients.push(client)
  return client
}

// Seed each document before measuring or connecting the active writers.
if (REVIEWERS && EXISTING) {
  for (const target of docGroups) {
    await t.collab.editDoc(target.projectId, target.docId, { userId: ownerId, internal: true }, doc => {
      const length = doc.getText(TEXT_KEY).length
      if (length < EXISTING + 2) throw new Error('Document too short for the requested replacements')
      const edits = Array.from({ length: EXISTING }, (_, i) => {
        const at = Math.floor((i + 1) * (length - 2) / (EXISTING + 1))
        return { fromA: at, toA: at + 1, insert: 'R' }
      })
      for (let i = 0; i < edits.length; i += 200) applyTrackedEdits(doc, edits.slice(i, i + 200), ownerId, Date.now() + i)
    })
  }
}

// Count ordinary writers and reviewer writers separately. The remaining
// connections only observe; seeding never consumes a reviewer slot.
const editors: Client[] = []
const byGroup = new Map<number, Client[]>()
for (let i = 0; i < CLIENTS; i++) {
  const group = i % docGroups.length
  const target = docGroups[group]!
  const reviewer = i >= EDITORS && i < EDITORS + REVIEWERS
  let cookie = ownerCookie
  let userId = ownerId
  if (reviewer) {
    const name = `reviewer${i - EDITORS}`
    cookie = await makeUser(name)
    userId = (await api('GET', '/auth/get-session', cookie)).json().user.id
    const member = await api('POST', `/projects/${target.projectId}/members`, ownerCookie, { email: `${name}@lab.test`, role: 'reviewer' })
    if (member.statusCode >= 400) throw new Error(member.body)
  }
  const client = await connect(cookie, target.projectId, target.docId, group, userId, reviewer)
  if (i < EDITORS + REVIEWERS) editors.push(client)
  byGroup.set(group, [...(byGroup.get(group) ?? []), client])
}
const initialRecords = docGroups.map((_, group) => changesMap(byGroup.get(group)![0]!.doc).size)

const pending = new Map<string, Pending>()
let tokenSeq = 0
function observeToken(client: Client) {
  client.ytext.observe(event => {
    for (const op of event.delta) {
      const inserted = op.insert
      if (typeof inserted !== 'string') continue
      for (const match of inserted.matchAll(/⟦t(\d+)⟧/g)) {
        const token = match[0]
        const item = pending.get(token)
        if (!item || item.sender === client.index || item.seen.has(client.index)) continue
        item.seen.add(client.index)
        if (!item.resolved && item.seen.size >= item.expected) {
          item.resolved = true
          const now = performance.now()
          firstAck ??= now - start
          latencies.push(now - item.sentAt)
        }
      }
    }
  })
}
for (const c of clients) observeToken(c)

const delays = monitorEventLoopDelay({ resolution: 10 })
delays.enable()
const memSamples: number[] = []
const memTimer = setInterval(() => memSamples.push(process.memoryUsage().rss), 10)
resources.defer(() => clearInterval(memTimer))
selects = 0
const latencies: number[] = []
let editsTotal = 0
const start = performance.now()
let firstAck: number | undefined

const jobs: Promise<void>[] = editors.map(async (editor, ei) => {
  for (let r = 0; r < ROUNDS; r++) {
    const token = `⟦t${tokenSeq++}⟧`
    const recipients = (byGroup.get(editor.group) ?? []).filter(c => c.index !== editor.index).length
    const item: Pending = { sender: editor.index, sentAt: performance.now(), seen: new Set(), expected: recipients, resolved: recipients === 0 }
    if (recipients > 0) pending.set(token, item)
    if (editor.reviewer) {
      // Reviewer tracked suggestions; apply a small edit through applyTrackedEdits.
      const at = Math.max(0, editor.ytext.length - 3)
      applyTrackedEdits(editor.doc, [{ fromA: at, toA: at, insert: token }], editor.userId, Date.now())
    } else {
      editor.doc.transact(() => editor.ytext.insert(editor.ytext.length, token))
    }
    editsTotal++
    if (r + 1 < ROUNDS) await wait(INTERVAL + ei * 3)
  }
})

// Wait for all edits and acknowledgements.
await Promise.all(jobs)
const deadline = Date.now() + 15_000
const outstanding = () => editors.filter(c => c.provider.hasUnsyncedChanges).length
while ((outstanding() || [...pending.values()].some(p => !p.resolved)) && Date.now() < deadline) await wait(5)
const wall = performance.now() - start
for (const project of projects) await t.collab.flushProject(project)
clearInterval(memTimer)
delays.disable()

const mismatches: string[] = []
for (const [group, list] of byGroup) {
  const expected = list[0]!.ytext.toString()
  if (list.some(c => c.ytext.toString() !== expected)) mismatches.push(`clients disagree in group ${group}`)
  const target = docGroups[group]!
  const disk = (await t.store.readFile(target.projectId, target.path)).toString()
  if (disk !== expected) mismatches.push(`disk differs in group ${group}`)
}
const unresolved = [...pending.values()].filter(p => !p.resolved).length
const output = {
  mode,
  config: {
    clients: clients.length, editors: editors.filter(c => !c.reviewer).length,
    reviewers: editors.filter(c => c.reviewer).length, observers: clients.length - editors.length,
    docs: DOCS, projects: PROJECTS, size: SIZE, seedReplacements: REVIEWERS ? EXISTING : 0,
    initialRecords, rounds: ROUNDS, intervalMs: INTERVAL,
  },
  wallMs: round(wall),
  edits: editsTotal,
  editsPerSecond: round(editsTotal / (wall / 1000)),
  firstAckMs: firstAck === undefined ? null : round(firstAck),
  unsyncedWriters: outstanding(),
  latencyMs: latencies.length ? {
    samples: latencies.length, p50: round(pct(latencies, 0.5)), p95: round(pct(latencies, 0.95)),
    p99: round(pct(latencies, 0.99)), max: round(pct(latencies, 1)),
  } : { samples: 0 },
  unresolvedTokens: unresolved,
  mismatches,
  sqlSelects: selects,
  eventLoopDelayMs: { max: round(delays.max / 1e6), p95: round(delays.percentile(95) / 1e6) },
  rssPeakMB: round(Math.max(...memSamples, process.memoryUsage().rss) / 1024 / 1024),
  changesMapSize: mode === 'reviewer' ? changesMap(clients[0]!.doc).size : undefined,
  relPosSample: mode === 'reviewer' ? relPos(clients[0]!.ytext, 0, 0) !== undefined : undefined,
}
console.log(JSON.stringify(output, null, 2))
if (unresolved || mismatches.length || output.unsyncedWriters) process.exitCode = 1
