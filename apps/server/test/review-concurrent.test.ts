import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import * as Y from 'yjs'
import { TEXT_KEY, applyTrackedEdits, changesMap, relPos } from '@coltex/review'
import type { ReviewState } from '@coltex/shared'
import { DocService } from '../src/collab/docs.ts'
import { commentThreads, projectDocs } from '../src/db/schema.ts'
import { cookieFrom, createTestApp } from './helpers.ts'

type TestApp = Awaited<ReturnType<typeof createTestApp>>

describe('concurrent review reads', () => {
  let t: TestApp
  let cookie = ''
  let ownerId = ''

  before(async () => {
    t = await createTestApp()
    const setup = await t.app.inject({ method: 'POST', url: '/api/setup', payload: { name: 'Owner', email: 'owner@lab.test', password: 'Correct-horse-1' } })
    cookie = cookieFrom(setup)
    ownerId = (await t.app.inject({ method: 'GET', url: '/api/auth/get-session', headers: { cookie } })).json().user.id
  })
  after(async () => {
    await t?.close()
  })

  function stateOf(text: string, withReview = false): Uint8Array {
    const doc = new Y.Doc()
    const ytext = doc.getText(TEXT_KEY)
    ytext.insert(0, text)
    if (withReview) {
      changesMap(doc).set('change-1', { type: 'insert', start: relPos(ytext, 0, 0), end: relPos(ytext, 3, -1), userId: ownerId, ts: 1 })
    }
    const state = Y.encodeStateAsUpdate(doc)
    doc.destroy()
    return state
  }

  async function project(name: string) {
    return (await t.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie }, payload: { name } })).json().id as string
  }

  test('concurrent requests share state decoding, then reuse the hash cache and invalidate on changes', async ctx => {
    const projectId = await project('Concurrent review')
    const text = 'line one\nline two\nline three\n'
    const state = stateOf(text)
    const ids = Array.from({ length: 20 }, (_, i) => `concurrent-${i}`)
    await t.db.insert(projectDocs).values(ids.map((id, i) => ({ id, projectId, path: `f${i}.tex`, state })))
    const summary = DocService.prototype.stateSummary
    const states = DocService.prototype.statesWithHashes
    const summaries = ctx.mock.method(DocService.prototype, 'stateSummary', async function (this: DocService, list: readonly string[]) {
      return summary.call(this, list)
    })
    const reads = ctx.mock.method(DocService.prototype, 'statesWithHashes', async function (this: DocService, list: readonly string[]) {
      return states.call(this, list)
    })
    try {
      const get = () => t.app.inject({ method: 'GET', url: `/api/projects/${projectId}/review`, headers: { cookie } })
      const cold = await Promise.all(Array.from({ length: 10 }, get))
      for (const res of cold) {
        assert.equal(res.statusCode, 200, res.body)
        assert.equal((res.json() as ReviewState).changes.length, 0)
      }
      assert.equal(summaries.mock.callCount(), 10)
      assert.equal(reads.mock.callCount(), 1, 'identical in-flight state decode is shared')

      const warm = await Promise.all(Array.from({ length: 10 }, get))
      for (const res of warm) assert.equal(res.statusCode, 200, res.body)
      assert.equal(reads.mock.callCount(), 1, 'warm requests only transfer lightweight hashes')

      // A persisted state change gets a new digest and is seen immediately.
      const reviewed = stateOf(text, true)
      await t.store.writeFile(projectId, 'f0.tex', text)
      await t.db.update(projectDocs).set({ state: reviewed }).where(eq(projectDocs.id, ids[0]!))
      await t.db.insert(commentThreads).values({ id: 'thread-1', projectId, docId: ids[0]!, createdBy: ownerId })
      const changed = await get()
      assert.equal(changed.statusCode, 200, changed.body)
      assert.deepEqual((changed.json() as ReviewState).changes.map(c => [c.docId, c.text]), [[ids[0], 'lin']])
      assert.equal(reads.mock.callCount(), 2)

      // A cached "no review" state never hides live edits: online Y.Doc wins.
      const docId = ids[1]!
      await t.store.writeFile(projectId, 'f1.tex', text)
      const connection = await t.collab.hocuspocus.openDirectConnection(`${projectId}/${docId}`)
      try {
        applyTrackedEdits(connection.document!, [{ fromA: 0, toA: 0, insert: 'LIVE ' }], ownerId, 2)
        const live = await get()
        assert.equal(live.statusCode, 200, live.body)
        assert.ok((live.json() as ReviewState).changes.some(c => c.docId === docId && c.text.includes('LIVE ')))
      } finally {
        await connection.disconnect()
      }
    } finally {
      await t.app.inject({ method: 'DELETE', url: `/api/projects/${projectId}`, headers: { cookie } })
    }
  })

  test('opening during a read cannot hide a persisted suggestion after disconnect', async ctx => {
    const projectId = await project('Live during read')
    const id = 'late-open'
    const key = projectId + '/' + id
    const hp = t.collab.hocuspocus
    const text = 'one two'
    await t.store.writeFile(projectId, 'f.tex', text)
    await t.db.insert(projectDocs).values({ id, projectId, path: 'f.tex', state: stateOf(text, true) })
    const original = DocService.prototype.statesWithHashes
    const connections: Awaited<ReturnType<typeof hp.openDirectConnection>>[] = []
    ctx.mock.method(DocService.prototype, 'statesWithHashes', async function (this: DocService, ids: readonly string[]) {
      const rows = await original.call(this, ids)
      connections.push(await hp.openDirectConnection(key))
      return rows
    }, { times: 1 })
    const check = async () => {
      const res = await t.app.inject({ method: 'GET', url: '/api/projects/' + projectId + '/review', headers: { cookie } })
      assert.equal(res.statusCode, 200, res.body)
      assert.deepEqual((res.json() as ReviewState).changes.map(c => c.text), ['one'])
    }
    try {
      await check()
    } finally {
      for (const connection of connections) await connection.disconnect()
    }
    for (let i = 0; i < 100 && hp.documents.has(key); i++) await new Promise(r => setTimeout(r, 10))
    assert.equal(hp.documents.has(key), false)
    await check()
    await check()
  })

  test('a changed state between summary and fetch cannot poison the original digest', async ctx => {
    const projectId = await project('Changing state')
    const id = 'changed-state'
    const text = 'one two'
    const state = stateOf(text, true)
    await t.store.writeFile(projectId, 'f.tex', text)
    await t.db.insert(projectDocs).values({ id, projectId, path: 'f.tex', state })
    const original = DocService.prototype.statesWithHashes
    ctx.mock.method(DocService.prototype, 'statesWithHashes', async function (this: DocService, ids: readonly string[]) {
      await this.saveState(id, stateOf(text))
      return original.call(this, ids)
    }, { times: 1 })
    const read = async () => {
      const res = await t.app.inject({ method: 'GET', url: '/api/projects/' + projectId + '/review', headers: { cookie } })
      assert.equal(res.statusCode, 200, res.body)
      return (res.json() as ReviewState).changes.map(c => c.text)
    }
    assert.deepEqual(await read(), [])
    await new DocService(t.db).saveState(id, state)
    assert.deepEqual(await read(), ['one'])
  })

  test('large persisted states are fetched in bounded byte chunks', async ctx => {
    const projectId = await project('Chunked review')
    const text = 'chunk line content for review state budget\n'.repeat(16000) // ~700 KB state per document
    const states = Array.from({ length: 8 }, () => stateOf(text))
    const ids = states.map((_, i) => `chunk-${i}`)
    await t.db.insert(projectDocs).values(ids.map((id, i) => ({ id, projectId, path: `large${i}.tex`, state: states[i] })))
    const batches: number[] = []
    const original = DocService.prototype.statesWithHashes
    const mock = ctx.mock.method(DocService.prototype, 'statesWithHashes', async function (this: DocService, list: readonly string[]) {
      const out = await original.call(this, list)
      let bytes = 0
      for (const row of out.values()) bytes += row.state.length
      batches.push(bytes)
      return out
    })
    try {
      const res = await t.app.inject({ method: 'GET', url: `/api/projects/${projectId}/review`, headers: { cookie } })
      assert.equal(res.statusCode, 200, res.body)
      assert.equal((res.json() as ReviewState).changes.length, 0)
      assert.ok(mock.mock.callCount() >= 2, `expected multiple byte-bounded chunks, got ${mock.mock.callCount()}`)
      const max = 4 * 1024 * 1024
      for (const bytes of batches) assert.ok(bytes <= max, `chunk ${bytes} exceeded ${max}`)
    } finally {
      await t.app.inject({ method: 'DELETE', url: `/api/projects/${projectId}`, headers: { cookie } })
    }
  })
})
