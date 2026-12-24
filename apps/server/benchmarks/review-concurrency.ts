import { monitorEventLoopDelay } from 'node:perf_hooks'
import type { AddressInfo } from 'node:net'
import { HocuspocusProvider } from '@hocuspocus/provider'
import * as Y from 'yjs'
import { TEXT_KEY, changesMap, commentsMap, relPos } from '@coltex/review'
import { commentMessages, commentThreads, projectDocs } from '../src/db/schema.ts'
import { cookieFrom, createBenchmarkApp } from '../test/helpers.ts'
const med = (xs: number[]) => [...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)] ?? 0
const p = (xs: number[], q: number) => [...xs].sort((a,b)=>a-b)[Math.min(xs.length-1, Math.max(0, Math.ceil(xs.length*q)-1))] ?? 0
const round = (n: number) => Math.round(n * 100) / 100
const makeText = (bytes: number) => { let s='', i=0; while(s.length<bytes){s+=`Line ${i}: lorem ipsum dolor sit amet consectetur adipiscing elit colour ${i%97}.\n`;i++} return s+'end\n' }
const makeState = (text: string, userId: string, changes = 0, comments = 0) => {
  const doc = new Y.Doc(); const yt = doc.getText(TEXT_KEY); yt.insert(0, text)
  if (changes || comments) {
    const step = Math.max(1, Math.floor(text.length / (Math.max(changes, comments) + 2)))
    for (let i=0;i<changes;i++) { const at=Math.min(text.length-4,(i+1)*step); if(i%2===0) changesMap(doc).set(`c${i}`,{type:'insert',start:relPos(yt,at,0),end:relPos(yt,at+3,-1),userId,ts:i}); else changesMap(doc).set(`c${i}`,{type:'delete',at:relPos(yt,at,0),text:text.slice(at,at+3),userId,ts:i}) }
    for (let i=0;i<comments;i++) { const at=Math.min(text.length-12,(i+1)*step+5); commentsMap(doc).set(`t${i}`,{start:relPos(yt,at,0),end:relPos(yt,at+6,-1)}) }
  }
  const state=Y.encodeStateAsUpdate(doc); doc.destroy(); return state
}
const wait = (ms:number)=>new Promise(r=>setTimeout(r,ms))
await using t = await createBenchmarkApp()
await t.app.listen({ host: '127.0.0.1', port: 0 })
const wsUrl = `ws://127.0.0.1:${(t.app.server.address() as AddressInfo).port}/api/collab`
const setup = await t.app.inject({ method: 'POST', url: '/api/setup', payload: { name: 'Owner', email: 'owner@lab.test', password: 'Correct-horse-1' } })
const cookie = cookieFrom(setup)
const userId = (await t.app.inject({ method: 'GET', url: '/api/auth/get-session', headers: { cookie } })).json().user.id as string
const docsService = (t.collab as any).opts.docs
const origSelect = (t.db as any).select.bind(t.db)
let selects = 0
;(t.db as any).select = (...a: unknown[]) => { selects++; return origSelect(...a) }
let stateRows = 0, stateBytes = 0
for (const name of ['states', 'statesWithHashes', 'stateSummary']) {
  if (typeof docsService[name] !== 'function') continue
  const orig = docsService[name].bind(docsService)
  docsService[name] = async (...a: any[]) => {
    const out = await orig(...a)
    if (name === 'states') for (const v of out.values()) { if (v) { stateRows++; stateBytes += v.length } }
    if (name === 'statesWithHashes') for (const v of out.values()) { if (v?.state) { stateRows++; stateBytes += v.state.length } }
    return out
  }
}
async function setupProject(name: string, docs: number, bytes: number, reviewDocs = 0, reviewChanges = 0, reviewComments = 0) {
  const proj = (await t.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie }, payload: { name } })).json()
  const projectId = proj.id as string
  const text = makeText(bytes)
  const rows: any[] = []
  for (let i=0;i<docs;i++) {
    const withReview = i < reviewDocs
    rows.push({ id: `${name}-${i}`, projectId, path: `f${i}.tex`, state: makeState(text, userId, withReview ? reviewChanges : 0, withReview ? reviewComments : 0) })
  }
  await t.db.insert(projectDocs).values(rows)
  for (let i=0;i<reviewDocs;i++) {
    const docId = `${name}-${i}`
    await t.store.writeFile(projectId, `f${i}.tex`, text)
    for (let c=0;c<reviewComments;c++) {
      const tid = `${docId}-t${c}`
      await t.db.insert(commentThreads).values({ id: tid, projectId, docId, createdBy: userId, createdAt: new Date(Date.now()+c) })
      await t.db.insert(commentMessages).values({ id: `${tid}-m`, threadId: tid, userId, content: 'comment', createdAt: new Date(Date.now()+c) })
    }
  }
  return { projectId }
}
async function runBatch(projectId: string, concurrency: number, withWs = false) {
  using resources = new DisposableStack()
  selects = 0; stateRows = 0; stateBytes = 0
  const delays = monitorEventLoopDelay({ resolution: 10 })
  delays.enable()
  const memSamples: number[] = []
  const memTimer = setInterval(() => { memSamples.push(process.memoryUsage().rss) }, 10)
  resources.defer(() => clearInterval(memTimer))
  let s1: HocuspocusProvider | undefined, s2: HocuspocusProvider | undefined
  const wsDelays: number[] = []
  const sent = new Map<string, number>()
  let stopWs = false
  if (withWs) {
    const docId = await t.collab.resolveDoc(projectId, 'main.tex')
    const d1 = new Y.Doc(), d2 = new Y.Doc()
    s1 = new HocuspocusProvider({ url: wsUrl, name: `${projectId}/${docId}`, document: d1, token: cookie })
    s2 = new HocuspocusProvider({ url: wsUrl, name: `${projectId}/${docId}`, document: d2, token: cookie })
    resources.defer(() => { s1?.destroy(); s2?.destroy() })
    await Promise.all([new Promise<void>(r=>s1!.on('synced',()=>r())), new Promise<void>(r=>s2!.on('synced',()=>r()))])
    const receiver = d2.getText(TEXT_KEY)
    receiver.observe(event => {
      for (const op of event.delta) {
        if (typeof op.insert !== 'string') continue
        for (const [token] of op.insert.matchAll(/⟦w\d+⟧/g)) {
          const time = sent.get(token)
          if (time === undefined) continue
          wsDelays.push(performance.now() - time)
          sent.delete(token)
        }
      }
    })
    void (async () => {
      for (let i=0;i<12 && !stopWs;i++) {
        const token = `⟦w${i}⟧`
        sent.set(token, performance.now())
        d1.transact(() => d1.getText(TEXT_KEY).insert(0, token))
        await wait(40)
      }
    })()
  }
  const start = performance.now()
  const results = await Promise.all(Array.from({ length: concurrency }, () =>
    t.app.inject({ method: 'GET', url: `/api/projects/${projectId}/review`, headers: { cookie } })))
  const wall = performance.now() - start
  for (const r of results) if (r.statusCode !== 200) throw new Error(r.body)
  stopWs = true
  await wait(withWs ? 150 : 20)
  delays.disable()
  const rssBase = process.memoryUsage().rss
  return {
    concurrency, wallMs: round(wall), sqlSelects: selects, stateRowsFetched: stateRows, stateBytesFetched: stateBytes,
    eventLoopMaxMs: round(delays.max / 1e6), eventLoopP95Ms: round(delays.percentile(95) / 1e6),
    rssPeakMB: round(Math.max(...memSamples, rssBase) / 1024 / 1024),
    wsSync: withWs ? { samples: wsDelays.length, unresolved: sent.size, p50Ms: round(med(wsDelays)), p95Ms: round(p(wsDelays, 0.95)) } : undefined,
  }
}
const out: Record<string, unknown> = {}
for (const sc of [
  { key: '300x17KB', docs: 300, bytes: 17 * 1024 },
  { key: '50x500KB', docs: 50, bytes: 500 * 1024 },
  { key: '100x17KB-mixed', docs: 100, bytes: 17 * 1024, reviewDocs: 5, reviewChanges: 5, reviewComments: 5 },
]) {
  const { projectId } = await setupProject(`bench-${sc.key}`, sc.docs, sc.bytes, sc.reviewDocs, sc.reviewChanges, sc.reviewComments)
  const runs = []
  // Cold: first concurrent batch of 20, then warm batches of 5, 10, 20, 20 with WebSocket edits.
  runs.push(await runBatch(projectId, 20))
  runs.push(await runBatch(projectId, 5))
  runs.push(await runBatch(projectId, 10))
  runs.push(await runBatch(projectId, 20))
  runs.push(await runBatch(projectId, 20, true))
  out[sc.key] = runs
}
console.log(JSON.stringify(out, null, 2))
