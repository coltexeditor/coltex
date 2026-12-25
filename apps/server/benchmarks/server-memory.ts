// Server long-running resource check in an isolated in-process test app.
// Run with --expose-gc: node --expose-gc --env-file-if-exists=.env benchmarks/server-memory.ts
import type { AddressInfo } from 'node:net'
import fs from 'node:fs/promises'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { HocuspocusProvider } from '@hocuspocus/provider'
import * as Y from 'yjs'
import { TEXT_KEY, applyTrackedEdits, relPos } from '@coltex/review'
import { createBenchmarkApp, cookieFrom } from '../test/helpers.ts'

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const outFile = process.argv.find(a => a.startsWith('--out='))?.slice(6)
const gc = (globalThis as { gc?: () => void }).gc
const MB = 1024 * 1024
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d
async function collect() {
  gc?.()
  await sleep(40)
  gc?.()
  await sleep(20)
}
function mem() {
  const m = process.memoryUsage()
  return {
    heapUsedMB: round(m.heapUsed / MB), heapTotalMB: round(m.heapTotal / MB),
    externalMB: round(m.external / MB), arrayBuffersMB: round(m.arrayBuffers / MB), rssMB: round(m.rss / MB),
  }
}
function snapshot(t: any, extra: Record<string, unknown> = {}) {
  const hp = t.collab.hocuspocus
  const presence = (t.collab as any).reviewPresence
  const ai = t.aiSessions as any
  return {
    ...mem(),
    documents: hp.documents.size,
    connections: hp.getConnectionsCount?.() ?? null,
    locks: (t.collab as any).locks?.size ?? null,
    reviewCache: presence ? { values: presence.values.size, pending: presence.pending.size } : null,
    aiSessions: ai?.sessions?.size ?? null,
    dbPool: t.db.$client ? { total: t.db.$client.totalCount, idle: t.db.$client.idleCount, waiting: t.db.$client.waitingCount } : null,
    ...extra,
  }
}

const t = await createBenchmarkApp()
const base = await t.app.listen({ host: '127.0.0.1', port: 0 })
const port = (t.app.server.address() as AddressInfo).port
const wsUrl = `ws://127.0.0.1:${port}/api/collab`
const cookie = cookieFrom(await t.app.inject({ method: 'POST', url: '/api/setup', payload: { name: 'Owner', email: 'owner@lab.test', password: 'Correct-horse-1' } }))
const projectId = (await t.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie }, payload: { name: 'Server memory' } })).json().id as string
const api = (method: string, url: string, payload?: object) => t.app.inject({ method: method as 'GET', url: `/api/projects/${projectId}${url}`, headers: { cookie }, payload })
const docId = async (path: string) => (await api('GET', `/docs/resolve?path=${encodeURIComponent(path)}`)).json().docId as string
const waitFor = async (check: () => boolean, what: string, timeout = 5000) => {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error(`timeout: ${what}`)
    await sleep(25)
  }
}
const results: Record<string, unknown[]> = {}
const timers: NodeJS.Timeout[] = []
try {
  await collect()
  const baseline = snapshot(t)
  // ---- 1. Repeated WebSocket client connect/disconnect rounds ----
  {
    const rows: unknown[] = []
    const mainDoc = await docId('main.tex')
    for (let r = 1; r <= 3; r++) {
      const providers: HocuspocusProvider[] = []
      const docs: Y.Doc[] = []
      await Promise.all(Array.from({ length: 30 }, async (_, i) => {
        const doc = new Y.Doc()
        docs.push(doc)
        const provider = new HocuspocusProvider({ url: wsUrl, name: `${projectId}/${mainDoc}`, document: doc, token: cookie })
        providers.push(provider)
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('sync timeout')), 10000)
          provider.on('synced', () => { clearTimeout(timer); resolve() })
          provider.on('authenticationFailed', () => { clearTimeout(timer); reject(new Error('auth failed')) })
        })
        if (i < 4) doc.getText(TEXT_KEY).insert(0, `% round ${r} client ${i}\n`)
        await sleep(15)
      }))
      for (const p of providers) p.destroy()
      for (const d of docs) d.destroy()
      await waitFor(() => t.collab.hocuspocus.documents.size === 0 && t.collab.hocuspocus.getConnectionsCount() === 0, `documents unloaded round ${r}`, 5000)
      await t.collab.flushProject(projectId)
      await sleep(400)
      await collect()
      rows.push({ round: r, ...snapshot(t) })
    }
    results.collabConnectDisconnect = rows
  }

  // ---- 2. Open/close many project documents repeatedly ----
  {
    const rows: unknown[] = []
    for (let i = 0; i < 10; i++) await t.store.writeFile(projectId, `doc${i}.tex`, `Document ${i}\n${'some text\n'.repeat(100)}`)
    const ids = await Promise.all(Array.from({ length: 10 }, (_, i) => docId(`doc${i}.tex`)))
    const targetBytes = 5 * MB
    await t.store.writeFile(projectId, 'large.tex', Buffer.alloc(targetBytes, 'large document line\n'))
    const largeId = await docId('large.tex')
    for (let r = 1; r <= 3; r++) {
      const providers: HocuspocusProvider[] = []
      const docs: Y.Doc[] = []
      for (const id of [...ids, largeId]) {
        const doc = new Y.Doc()
        docs.push(doc)
        const provider = new HocuspocusProvider({ url: wsUrl, name: `${projectId}/${id}`, document: doc, token: cookie })
        providers.push(provider)
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('sync timeout')), 15000)
          provider.on('synced', () => { clearTimeout(timer); resolve() })
          provider.on('authenticationFailed', () => { clearTimeout(timer); reject(new Error('auth failed')) })
        })
      }
      // Edit the large document once per round, flush, then close everything.
      const large = providers.find(p => p.configuration.name.endsWith(largeId))
      if (large) large.document.getText(TEXT_KEY).insert(0, `% large edit ${r}\n`)
      await sleep(100)
      await t.collab.flushProject(projectId)
      for (const p of providers) p.destroy()
      for (const d of docs) d.destroy()
      await waitFor(() => t.collab.hocuspocus.documents.size === 0 && t.collab.hocuspocus.getConnectionsCount() === 0, `many docs unloaded round ${r}`, 8000)
      await sleep(400)
      await collect()
      rows.push({ round: r, ...snapshot(t) })
    }
    results.manyDocsAndLargeFile = rows
  }

  // ---- 3. Review cold/hot cache ----
  {
    const rows: unknown[] = []
    const author = (await api('GET', '/members')).json()[0].userId as string
    for (let i = 0; i < 24; i++) {
      const path = `review${i}.tex`
      await t.store.writeFile(projectId, path, `Review document ${i}\n`.repeat(80))
      const id = await docId(path)
      const anchor = await t.collab.editDoc(projectId, id, { userId: author, internal: true }, doc => {
        const ytext = doc.getText(TEXT_KEY)
        if (i % 2) return { start: relPos(ytext, 0, 0), end: relPos(ytext, 5, -1) }
        applyTrackedEdits(doc, [{ fromA: 0, toA: 0, insert: 'New ' }], author, Date.now())
      })
      if (anchor) {
        const res = await api('POST', '/review/threads', { docId: id, ...anchor, content: 'Check ' + path })
        if (res.statusCode !== 201) throw new Error(res.body)
      }
    }
    await t.collab.flushProject(projectId)
    await waitFor(() => t.collab.hocuspocus.documents.size === 0, 'review documents unloaded')
    const readReview = async () => {
      const start = performance.now()
      const res = await api('GET', '/review')
      const ms = performance.now() - start
      const state = res.json()
      if (res.statusCode !== 200 || state.changes.length !== 12 || state.threads.length !== 12) throw new Error('Incomplete review fixture')
      return round(ms)
    }
    // Finish the first read before measuring concurrent reads against a warm cache.
    const firstReadMs = await readReview()
    for (let r = 1; r <= 3; r++) {
      const hotMs = await Promise.all(Array.from({ length: 5 }, readReview))
      await Promise.all(Array.from({ length: 10 }, readReview))
      await collect()
      rows.push({ round: r, firstReadMs: r === 1 ? firstReadMs : undefined, hotMs, ...snapshot(t) })
    }
    results.reviewCache = rows
  }

  // ---- 4. Agent session manager create/drop (no model invocation) ----
  {
    const rows: unknown[] = []
    const projects = (await api('GET', '')).json().project
    for (let r = 1; r <= 3; r++) {
      const sessions: any[] = []
      for (let i = 0; i < 50; i++) {
        const user = { id: `fake-user-${r}-${i}`, name: `Fake ${i}`, email: `f${i}@example.test` }
        sessions.push(await t.aiSessions.get(user as any, projects, true, true))
      }
      const created = (t.aiSessions as any).sessions?.size ?? null
      for (const s of sessions) s?.abort?.()
      t.aiSessions.dropProject(projectId)
      t.aiSessions.prune()
      await collect()
      rows.push({ round: r, created, remaining: (t.aiSessions as any).sessions?.size ?? null, ...snapshot(t) })
    }
    results.agentSessions = rows
  }

  // ---- 5. Event-loop / timer cleanup and allocation stability ----
  {
    const delay = monitorEventLoopDelay({ resolution: 5 })
    delay.enable()
    const rows: unknown[] = []
    for (let r = 1; r <= 3; r++) {
      for (let i = 1; i <= 1000; i++) {
        const timer = setTimeout(() => {}, 50)
        if (i % 2 === 0) clearTimeout(timer)
      }
      await sleep(120)
      await collect()
      rows.push({ round: r, eventLoopP95Ms: round(delay.percentile(95) / 1e6), eventLoopMaxMs: round(delay.max / 1e6), ...snapshot(t) })
    }
    delay.disable()
    results.timersAndEventLoop = rows
  }

  await collect()
  const output = JSON.stringify({ baseline, results }, null, 2)
  if (outFile) await fs.writeFile(outFile, output)
  console.log(JSON.stringify({ ok: true, outFile: outFile ?? null, baseline, scenarios: Object.keys(results) }))
} catch (e) {
  console.error(e)
  process.exitCode = 1
} finally {
  for (const timer of timers) clearTimeout(timer)
  await t[Symbol.asyncDispose]()
}
