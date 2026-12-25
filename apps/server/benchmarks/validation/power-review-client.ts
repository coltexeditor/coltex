// Bundled for an offline container in the disposable VM. Keep the undo
// operation in the same browser session as its initial rejection.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import * as Y from 'yjs'
import { changesMap, applyTrackedEdits, TEXT_KEY, baseText, resolveReview } from '@coltex/review'
import { addMember, api, connectCollab, createProject, inviteUser, json, openPg,
  readSource, resolveDoc, setupAdmin, signIn, valEnv, waitFor } from './lib.ts'

const [mode, point] = process.argv.slice(2)
assert.equal(process.env.REVIEW_POWER_GUEST, 'ctpower')
assert.ok(['fire', 'verify'].includes(mode))
assert.ok(['draft', 'sync-rollback', 'durable', 'replay', 'published', 'file', 'database', 'partial', 'ack-accept', 'ack-reject', 'ack-undo'].includes(point))
const env = valEnv()
const owner = await setupAdmin(env)
type File = { id: string; name: string; proposal: string }
type Plan = { project: string; reviewer: string; point: string; files: File[] }
const db = await openPg(env)
const stored = async (id: string) => {
  const doc = new Y.Doc()
  const data = await db.query('select state from project_docs where id=$1', [id])
  if (data.rows[0]?.state) Y.applyUpdate(doc, data.rows[0].state)
  return doc
}
const disk = (p: Plan, f: File) => fs.readFile('/data/projects/' + p.project + '/' + f.name, 'utf8')
const email = 'review-' + point + '@validation.test'
const password = 'Temp-review-42'
const endpoint = (p: Plan) => '/projects/' + p.project + '/review/changes/'
async function fire() {
  const reviewer = await inviteUser(env, owner, email, password, { name: 'Reviewer' })
  const project = await createProject(env, owner.jar, point, point === 'partial' ? { 'main.tex': 'a', 'b.tex': 'a' } : { 'main.tex': 'a' })
  await addMember(env, owner, project, reviewer, 'reviewer')
  const plan: Plan = { project, reviewer: reviewer.id, point, files: [] }
  for (const name of point === 'partial' ? ['main.tex', 'b.tex'] : ['main.tex']) {
    const id = await resolveDoc(env, owner.jar, project, name)
    const live = await connectCollab(env, reviewer.cookie(), project, id)
    try {
      applyTrackedEdits(live.doc, [{ fromA: 0, toA: 0, insert: 'Z' }], reviewer.id, 1)
      const f = { id, name, proposal: [...changesMap(live.doc).keys()][0]! }
      plan.files.push(f)
      await waitFor(async () => changesMap(await stored(id)).has(f.proposal) && await disk(plan, f) === 'Za', 'durable fixture')
    } finally { await live.close() }
  }
  const action = point === 'ack-accept' ? 'accept' : point === 'ack-undo' ? 'undo' : 'reject'
  let body = {}
  if (action === 'undo') {
    const rejected = await json<any>(env, owner.jar, 'POST', endpoint(plan) + 'reject', {})
    assert.ok(rejected.undoId)
    body = { undoId: rejected.undoId }
    assert.equal(await disk(plan, plan.files[0]!), 'a')
  }
  await fs.writeFile('/data/plan', JSON.stringify(plan))
  execFileSync('sync')
  await fs.writeFile('/data/arm', JSON.stringify(plan), { flag: 'wx' })
  const res = await api(env, owner.jar, 'POST', endpoint(plan) + action, { json: body })
  if (point === 'sync-rollback') {
    assert.equal(res.status, 503)
    assert.equal(changesMap(await stored(plan.files[0]!.id)).size, 1)
    assert.deepEqual(await fs.readdir('/data/pending-saves'), [])
    await fs.writeFile('/data/cut-ready', point, { flag: 'wx' })
    return
  }
  assert.equal(res.status, 200)
  assert.equal((await res.json() as { count: number }).count, plan.files.length)
  assert.equal(await fs.readFile('/data/deferred', 'utf8'), point)
  const dir = '/data/pending-saves/' + project + '-review.pending'
  assert.ok((await fs.readdir(dir)).includes(project + '-' + plan.files[0]!.id + '.pending'))
  assert.equal(changesMap(await stored(plan.files[0]!.id)).size, action === 'undo' ? 0 : 1)
  console.log('Confirmed HTTP 200 with database save pending', point)
  await fs.writeFile('/data/cut-ready', point, { flag: 'wx' })
}
async function verify() {
  const plan: Plan = JSON.parse(await fs.readFile('/data/plan', 'utf8'))
  assert.equal(plan.point, point)
  const reviewer = await signIn(env, email, password)
  assert.equal(reviewer.id, plan.reviewer)
  const pending = point === 'draft' || point === 'sync-rollback' || point === 'ack-undo'
  const expected = pending || point === 'ack-accept' ? 'Za' : 'a'
  const review = await json<any>(env, owner.jar, 'GET', '/projects/' + plan.project + '/review')
  assert.equal(review.changes.length, pending ? 1 : 0)
  for (const file of plan.files) {
    assert.equal(await disk(plan, file), expected)
    assert.equal(await readSource(env, owner.jar, plan.project, file.name), expected)
    const live = await connectCollab(env, reviewer.cookie(), plan.project, file.id)
    try {
      for (const d of [await stored(file.id), live.doc]) {
        assert.equal(d.getText(TEXT_KEY).toString(), expected)
        assert.equal(baseText(d), point === 'ack-accept' ? 'Za' : 'a')
        assert.equal(changesMap(d).size, pending ? 1 : 0)
        assert.deepEqual(resolveReview(d).changes.map(c => [c.id, c.userId, c.text]),
          pending ? [[file.proposal, reviewer.id, 'Z']] : [])
      }
    } finally { await live.close() }
    const denied = await api(env, reviewer.jar, 'PUT', '/projects/' + plan.project + '/files/' + file.name,
      { body: 'denied', headers: { 'content-type': 'text/plain' } })
    assert.equal(denied.status, 403)
    assert.equal(await disk(plan, file), expected)
  }
  assert.deepEqual(await fs.readdir('/data/pending-saves'), [])
  console.log('Verified', point, plan.files.length, 'file(s), text, author, base, permissions, empty journal')
}
try { if (mode === 'fire') await fire(); else await verify() } finally { await db.end() }
process.exit(0)
