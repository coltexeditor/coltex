import { ProjectService } from '../src/projects/service.ts'
import { cookieFrom, createBenchmarkApp } from '../test/helpers.ts'
await using t = await createBenchmarkApp()
const setup = await t.app.inject({ method: 'POST', url: '/api/setup', payload: { name: 'Owner', email: 'owner@lab.test', password: 'Correct-horse-1' } })
const cookie = cookieFrom(setup)
const proj = async (name: string) => (await t.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie }, payload: { name } })).json().id as string
const sourceId = await proj('Linked source')
const targetId = await proj('Linked target')
for (let i=0;i<16;i++) await t.store.writeFile(sourceId, `f${i}.tex`, `file ${i}\n`)
for (let i=0;i<16;i++) {
  const res = await t.app.inject({ method: 'POST', url: `/api/projects/${targetId}/linked-files`, headers: { cookie }, payload: { path: `f${i}.tex`, source: { kind: 'project_file', projectId: sourceId, path: `f${i}.tex` } } })
  if (res.statusCode !== 201) throw new Error(res.body)
}
const requireAccess = ProjectService.prototype.requireAccess
let accessCalls = 0
;(ProjectService.prototype as any).requireAccess = function (...a: any[]) { accessCalls++; return requireAccess.apply(this, a as any) }
const origVersion = t.store.fileVersion!.bind(t.store)
let versionCalls = 0
t.store.fileVersion = async (id, path) => { versionCalls++; return origVersion(id, path) }
const origSelect = (t.db as any).select.bind(t.db)
let selects = 0
;(t.db as any).select = (...a: unknown[]) => { selects++; return origSelect(...a) }
const paths = Array.from({length:16},(_,i)=>`f${i}.tex`)
const runBatch = async (n: number) => {
  accessCalls = 0; versionCalls = 0; selects = 0
  const s = performance.now()
  const results = await Promise.all(Array.from({ length: n }, () =>
    t.app.inject({ method: 'POST', url: `/api/projects/${targetId}/linked-files/sync`, headers: { cookie }, payload: { paths } })))
  const ms = performance.now() - s
  for (const r of results) if (r.statusCode !== 200) throw new Error(r.body)
  return { requests: n, ms: Math.round(ms*100)/100, accessCalls, versionCalls, dbSelects: selects }
}
// warm one
await runBatch(1)
const out = [await runBatch(1), await runBatch(5), await runBatch(10)]
console.log(JSON.stringify(out, null, 2))
;(ProjectService.prototype as any).requireAccess = requireAccess
;(t.store as any).fileVersion = origVersion
