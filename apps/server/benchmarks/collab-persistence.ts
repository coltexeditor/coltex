import { changesMap, commentsMap, relPos, TEXT_KEY } from '@coltex/review'
import { cookieFrom, createBenchmarkApp } from '../test/helpers.ts'
const med = (xs: number[]) => [...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)]
const round = (n: number) => Math.round(n * 100) / 100
await using t = await createBenchmarkApp()
const setup = await t.app.inject({ method: 'POST', url: '/api/setup', payload: { name: 'Owner', email: 'owner@lab.test', password: 'Correct-horse-1' } })
const cookie = cookieFrom(setup)
const makeText = (bytes: number) => { let s=''; let i=0; while(s.length<bytes){s+=`Line ${i} lorem ipsum dolor sit amet consectetur adipiscing elit ${i%97}.\n`;i++} return s+'end\n' }
const docsService = (t.collab as any).opts.docs
const origLocation = docsService.location.bind(docsService)
const origSaveState = docsService.saveState.bind(docsService)
const origRead = t.store.readFile.bind(t.store)
const origWrite = t.store.writeFile.bind(t.store)
const metrics = { location: 0, locationMs: 0, saveState: 0, saveStateMs: 0, reads: 0, readBytes: 0, readMs: 0, writes: 0, writeBytes: 0, writeMs: 0 }
const reset = () => { for (const k of Object.keys(metrics)) (metrics as any)[k] = 0 }
;(docsService as any).location = async (...a: any[]) => { const s=performance.now(); const r=await origLocation(...a); metrics.location++; metrics.locationMs+=performance.now()-s; return r }
;(docsService as any).saveState = async (...a: any[]) => { const s=performance.now(); const r=await origSaveState(...a); metrics.saveState++; metrics.saveStateMs+=performance.now()-s; return r }
t.store.readFile = async (id, path) => { const s=performance.now(); const r=await origRead(id, path); metrics.reads++; metrics.readBytes+=r.length; metrics.readMs+=performance.now()-s; return r }
t.store.writeFile = async (id, path, content, options) => { const s=performance.now(); const r=await origWrite(id, path, content, options); metrics.writes++; metrics.writeBytes+=Buffer.byteLength(content); metrics.writeMs+=performance.now()-s; return r }
async function scenario(name: string, opts: { bytes: number; files?: number; kind: 'text'|'comment'|'revision'|'continuous'|'noop'; rounds: number }) {
  const proj = (await t.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie }, payload: { name } })).json()
  const pid = proj.id as string
  const files = opts.files ?? 1
  const base = makeText(opts.bytes)
  const conns: any[] = []
  const ids: string[] = []
  for (let i=0;i<files;i++) {
    const path = i === 0 ? 'main.tex' : `f${i}.tex`
    await t.store.writeFile(pid, path, base)
    const id = await t.collab.resolveDoc(pid, path)
    ids.push(id)
    conns.push(await (t.collab as any).hocuspocus.openDirectConnection(`${pid}/${id}`))
  }
  const conn = conns[0]!
  // Establish a persisted state for each doc.
  await t.collab.flushProject(pid)
  const durations: number[] = []
  reset()
  for (let r=0; r<opts.rounds; r++) {
    const doc = conn.document as import('yjs').Doc
    const ytext = doc.getText(TEXT_KEY)
    if (opts.kind === 'text') doc.transact(() => ytext.insert(Math.min(ytext.length, 10 + r), `x${r}`))
    else if (opts.kind === 'continuous') doc.transact(() => { for (let k=0;k<20;k++) ytext.insert(Math.min(ytext.length, 10 + k), `c${r}-${k}`) })
    else if (opts.kind === 'comment') {
      const at = Math.min(ytext.length - 2, 5 + r)
      commentsMap(doc).set(`c${r}`, { start: relPos(ytext, at, 0), end: relPos(ytext, at + 2, -1) })
    } else if (opts.kind === 'revision') {
      const at = Math.min(ytext.length - 2, 5 + r)
      changesMap(doc).set(`rev${r}`, { type: 'delete', at: relPos(ytext, at, 0), text: 'ab', userId: 'u', ts: Date.now() + r })
    }
    const s = performance.now()
    await t.collab.flushProject(pid)
    durations.push(performance.now() - s)
  }
  for (const c of conns) await c.disconnect()
  return {
    name, bytes: opts.bytes, files, kind: opts.kind, rounds: opts.rounds,
    medianFlushMs: round(med(durations)),
    ops: { ...metrics, locationMs: round(metrics.locationMs), saveStateMs: round(metrics.saveStateMs), readMs: round(metrics.readMs), writeMs: round(metrics.writeMs) },
  }
}
const out = []
out.push(await scenario('text-100KB', { bytes: 100*1024, kind: 'text', rounds: 5 }))
out.push(await scenario('text-1MB', { bytes: 1024*1024, kind: 'text', rounds: 5 }))
out.push(await scenario('comment-only-1MB', { bytes: 1024*1024, kind: 'comment', rounds: 5 }))
out.push(await scenario('revision-only-1MB', { bytes: 1024*1024, kind: 'revision', rounds: 5 }))
out.push(await scenario('continuous-1MB', { bytes: 1024*1024, kind: 'continuous', rounds: 5 }))
out.push(await scenario('noop-flush-1MB', { bytes: 1024*1024, kind: 'noop', rounds: 5 }))
out.push(await scenario('ten-docs-100KB', { bytes: 100*1024, files: 10, kind: 'text', rounds: 5 }))
console.log(JSON.stringify(out, null, 2))
