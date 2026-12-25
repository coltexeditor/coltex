import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { HocuspocusProvider } from '@hocuspocus/provider'
import * as Y from 'yjs'
import { TEXT_KEY, applyTrackedEdits, changesMap, commentsMap, relPos } from '@coltex/review'
import type { ReviewState } from '@coltex/shared'
import { commentThreads, projectDocs } from '../src/db/schema.ts'
import { DocService } from '../src/collab/docs.ts'
import { cookieFrom, createTestApp } from './helpers.ts'

type TestApp = Awaited<ReturnType<typeof createTestApp>>

async function waitFor(check: () => boolean | Promise<boolean>, what: string, timeoutMs = 5000): Promise<void> {
  const start = Date.now()
  while (!(await check())) {
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${what}`)
    await new Promise(r => setTimeout(r, 25))
  }
}

describe('review: comments and tracked changes', () => {
  let t: TestApp
  let url = ''
  let owner = ''
  let viewer = ''
  let viewerId = ''
  let projectId = ''
  let docId = ''
  const providers: HocuspocusProvider[] = []

  function connect(cookie: string, name: string) {
    const doc = new Y.Doc()
    let synced = false
    const provider = new HocuspocusProvider({ url, name, document: doc, token: cookie, onSynced: () => (synced = true) })
    providers.push(provider)
    return { provider, doc, text: doc.getText(TEXT_KEY), synced: () => synced }
  }

  const api = (cookie: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, payload?: object) =>
    t.app.inject({ method, url: `/api/projects/${projectId}${path}`, headers: { cookie }, payload })
  const state = async (cookie = owner) => (await api(cookie, 'GET', '/review')).json() as ReviewState
  const readFile = async () => (await api(owner, 'GET', '/files/main.tex')).body

  before(async () => {
    t = await createTestApp()
    await t.app.listen({ port: 0, host: '127.0.0.1' })
    url = `ws://127.0.0.1:${(t.app.server.address() as AddressInfo).port}/api/collab`
    owner = cookieFrom(
      await t.app.inject({ method: 'POST', url: '/api/setup', payload: { name: 'Owner', email: 'owner@lab.test', password: 'Correct-horse-1' } }),
    )
    const invite = await t.app.inject({ method: 'POST', url: '/api/admin/invites', headers: { cookie: owner }, payload: { email: 'viewer@lab.test' } })
    const accepted = await t.app.inject({
      method: 'POST',
      url: `/api/invites/${invite.json().token}/accept`,
      payload: { name: 'Viewer', email: 'viewer@lab.test', password: 'Correct-horse-2' },
    })
    viewer = cookieFrom(accepted)
    projectId = (await t.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie: owner }, payload: { name: 'P' } })).json().id
    viewerId = (await api(owner, 'POST', '/members', { email: 'viewer@lab.test', role: 'viewer' })).json().userId
    await t.app.inject({
      method: 'PUT',
      url: `/api/projects/${projectId}/files/main.tex`,
      headers: { cookie: owner, 'content-type': 'text/plain' },
      payload: 'The cat sat on the mat.\n',
    })
    docId = (await api(owner, 'GET', '/docs/resolve?path=main.tex')).json().docId
  })

  after(async () => {
    for (const p of providers) p.destroy()
    await t?.close()
  })

  test('review skips reading live text when there are no changes or comments', async ctx => {
    const conn = await t.collab.hocuspocus.openDirectConnection(`${projectId}/${docId}`)
    const text: { toString(): string } = conn.document!.getText(TEXT_KEY)
    const read = ctx.mock.method(text, 'toString')
    try {
      assert.deepEqual((await state()).changes, [])
      assert.equal(read.mock.callCount(), 0)
    } finally {
      read.mock.restore()
      await conn.disconnect()
    }
  })

  test('review reuses one live projection and invalidates on pure text and map deletions', async ctx => {
    const conn = await t.collab.hocuspocus.openDirectConnection(`${projectId}/${docId}`)
    const doc = conn.document!
    const text = doc.getText(TEXT_KEY)
    const originals = text.toString()
    // Count anchor enumeration even when the text and positions share one traversal.
    const read = ctx.mock.method(changesMap(doc), 'forEach')
    try {
      text.insert(0, '\n')
      changesMap(doc).set('probe', { type: 'insert', userId: 'owner-id', ts: 5,
        start: relPos(text, 1, 0), end: relPos(text, 4, -1) })
      const first = await state()
      assert.equal(first.changes[0]?.line, 2)
      const reads = read.mock.callCount()
      assert.ok(reads > 0)
      assert.deepEqual(await state(viewer), first)
      assert.equal(read.mock.callCount(), reads)
      const vector = Y.encodeStateVector(doc)
      text.delete(0, 1)
      assert.deepEqual(Y.encodeStateVector(doc), vector)
      assert.equal((await state()).changes[0]?.line, 1)
      changesMap(doc).delete('probe')
      assert.deepEqual((await state()).changes, [])
      assert.equal(text.toString(), originals)
    } finally {
      read.mock.restore()
      await conn.disconnect()
    }
  })

  test('tracked edits made by a client show up in the review state', async () => {
    const c = connect(owner, `${projectId}/${docId}`)
    await waitFor(c.synced, 'sync')
    assert.equal(c.text.toString(), 'The cat sat on the mat.\n')
    // What the editor does for a tracked replacement of "cat" with "dog".
    applyTrackedEdits(c.doc, [{ fromA: 4, toA: 7, insert: 'dog' }], 'owner-id', Date.now())
    await waitFor(async () => (await state()).changes.length === 2, 'changes on the server')
    const s = await state()
    assert.deepEqual(
      s.changes.map(ch => [ch.type, ch.text, ch.line, ch.path]),
      [
        ['delete', 'cat', 1, 'main.tex'],
        ['insert', 'dog', 1, 'main.tex'],
      ],
    )
    // The file holds the proposal.
    await waitFor(async () => (await readFile()) === 'The dog sat on the mat.\n', 'disk write')
  })

  test('viewers can comment and reply but not decide on changes or toggle tracking', async () => {
    const c = connect(viewer, `${projectId}/${docId}`)
    await waitFor(c.synced, 'viewer sync')
    const start = relPos(c.text, 15, 0)
    const end = relPos(c.text, 22, -1)
    const created = await api(viewer, 'POST', '/review/threads', { docId, start, end, content: 'Which mat?' })
    assert.equal(created.statusCode, 201)
    const threadId = created.json().id
    // The anchor reaches every client through the document.
    await waitFor(() => commentsMap(c.doc).has(threadId), 'anchor sync')

    assert.equal((await api(owner, 'POST', `/review/threads/${threadId}/messages`, { content: 'The red one.' })).statusCode, 200)
    const s = await state(viewer)
    const thread = s.threads.find(th => th.id === threadId)!
    assert.equal(thread.quote, 'the mat')
    assert.equal(thread.line, 1)
    assert.deepEqual(thread.messages.map(m => [m.name, m.content]), [
      ['Viewer', 'Which mat?'],
      ['Owner', 'The red one.'],
    ])

    assert.equal((await api(viewer, 'POST', '/review/changes/accept', {})).statusCode, 403)
    assert.equal((await api(viewer, 'PUT', '/review/track-changes', { everyone: true, users: [] })).statusCode, 403)
    // Only the author edits a message.
    const ownerMsg = thread.messages[1]!.id
    assert.equal((await api(viewer, 'PATCH', `/review/threads/${threadId}/messages/${ownerMsg}`, { content: 'x' })).statusCode, 403)
    // Owners may resolve anyone's thread.
    assert.equal((await api(owner, 'POST', `/review/threads/${threadId}/resolve`, { resolved: true })).statusCode, 200)
    assert.equal((await state()).threads.find(th => th.id === threadId)!.resolved?.name, 'Owner')
  })

  test('invalid anchors are rejected without creating a thread', async () => {
    const bogus = { type: { client: 999999, clock: 0 }, tname: null, item: { client: 999999, clock: 12345 }, assoc: 0 }
    const res = await api(owner, 'POST', '/review/threads', { docId, start: bogus, end: bogus, content: 'hm' })
    assert.equal(res.statusCode, 400)
    const other = await api(owner, 'POST', '/review/threads', { docId: 'nope', start: bogus, end: bogus, content: 'hm' })
    assert.equal(other.statusCode, 404)
  })

  test('rejecting restores the text; accepting keeps it', async () => {
    const s = await state()
    const del = s.changes.find(ch => ch.type === 'delete')!
    const ins = s.changes.find(ch => ch.type === 'insert')!
    const proposed = await readFile()
    const rejected = (await api(owner, 'POST', '/review/changes/reject', { docId, ids: [ins.id, del.id] })).json()
    assert.equal(rejected.count, 2)
    await waitFor(async () => (await readFile()) === 'The cat sat on the mat.\n', 'rejected text on disk')
    assert.equal((await state()).changes.length, 0)

    // A decision made by mistake can be taken back, once, by whoever made it.
    assert.equal((await api(viewer, 'POST', '/review/changes/undo', { undoId: rejected.undoId })).statusCode, 403)
    assert.equal((await api(owner, 'POST', '/review/changes/undo', { undoId: rejected.undoId })).json().count, 2)
    await waitFor(async () => (await readFile()) === proposed, 'the suggestions are back')
    assert.deepEqual((await state()).changes.map(ch => ch.type).sort(), ['delete', 'insert'])
    assert.equal((await api(owner, 'POST', '/review/changes/undo', { undoId: rejected.undoId })).statusCode, 404)
    await api(owner, 'POST', '/review/changes/reject', {})
    await waitFor(async () => (await readFile()) === 'The cat sat on the mat.\n', 'rejected again')
  })

  test('bulk accept clears every change in the project', async () => {
    const c = connect(owner, `${projectId}/${docId}`)
    await waitFor(c.synced, 'sync')
    applyTrackedEdits(c.doc, [{ fromA: 0, toA: 0, insert: 'Hey. ' }], 'owner-id', Date.now())
    await waitFor(async () => (await state()).changes.length === 1, 'change on the server')
    assert.equal((await api(owner, 'POST', '/review/changes/accept', {})).json().count, 1)
    await waitFor(() => changesMap(c.doc).size === 0, 'accept reaches clients')
    assert.equal(c.text.toString(), 'Hey. The cat sat on the mat.\n')
  })

  test('track changes can be switched for everyone or per user', async () => {
    const res = await api(owner, 'PUT', '/review/track-changes', { everyone: false, users: [viewerId, viewerId] })
    assert.deepEqual(res.json(), { everyone: false, users: [viewerId] })
    assert.deepEqual((await state()).trackChanges, { everyone: false, users: [viewerId] })
  })

  test('state builds line numbers and grouped messages across multiple documents', async () => {
    const put = await t.app.inject({
      method: 'PUT',
      url: `/api/projects/${projectId}/files/multi.tex`,
      headers: { cookie: owner, 'content-type': 'text/plain' },
      payload: 'line one\nline two\nline three\nline four\nline five\n',
    })
    assert.equal(put.statusCode, 204)
    const multiDocId = (await api(owner, 'GET', '/docs/resolve?path=multi.tex')).json().docId
    const c = connect(owner, `${projectId}/${multiDocId}`)
    await waitFor(c.synced, 'multi sync')
    applyTrackedEdits(c.doc, [
      { fromA: 18, toA: 18, insert: 'NEW ' },
      { fromA: 34, toA: 38, insert: '' },
    ], 'owner-id', Date.now())
    await waitFor(async () => (await state()).changes.filter(ch => ch.docId === multiDocId).length === 2, 'multi changes')
    const a = (await api(owner, 'POST', '/review/threads', {
      docId: multiDocId, start: relPos(c.text, 18, 0), end: relPos(c.text, 24, -1), content: 'First thread',
    })).json().id
    const b = (await api(owner, 'POST', '/review/threads', {
      docId: multiDocId, start: relPos(c.text, 33, 0), end: relPos(c.text, 37, -1), content: 'Second thread',
    })).json().id
    await api(owner, 'POST', `/review/threads/${a}/messages`, { content: 'Reply one' })
    await waitFor(async () => (await state()).threads.find(th => th.id === b)?.quote === 'line', 'both anchors')
    const s = await state()
    assert.deepEqual(
      s.changes.filter(ch => ch.docId === multiDocId).map(ch => [ch.path, ch.line, ch.text]),
      [['multi.tex', 3, 'NEW '], ['multi.tex', 4, 'four']],
    )
    const ta = s.threads.find(th => th.id === a)!
    const tb = s.threads.find(th => th.id === b)!
    assert.equal(ta.line, 3)
    assert.equal(ta.quote, 'NEW li')
    assert.deepEqual(ta.messages.map(m => m.content), ['First thread', 'Reply one'])
    assert.equal(tb.line, 4)
    assert.equal(tb.quote, 'line')
    assert.deepEqual(tb.messages.map(m => m.content), ['Second thread'])
    await api(owner, 'DELETE', '/files/multi.tex')
  })

  test('long history review reads agree across live edits, persistence and offline state', async ctx => {
    const headers = { cookie: owner }
    const project = (await t.app.inject({ method: 'POST', url: '/api/projects', headers, payload: { name: 'Long history' } })).json().id
    const ownerId = (await t.app.inject({ method: 'GET', url: '/api/auth/get-session', headers })).json().user.id
    const seed = new Y.Doc()
    const text = seed.getText(TEXT_KEY)
    text.insert(0, 'x'.repeat(102400))
    const count = process.env.REVIEW_LONG === '1' ? 45000 : 1500
    for (let i = 0; i < count; i++) {
      const at = 800 + (i % 4 * 96 + Math.floor(i / 4) % 96) * 90
      seed.transact(() => {
        text.delete(at, 90)
        text.insert(at, String(i).padEnd(90, 'z'))
      })
    }
    for (let i = 0; i < 101; i++) {
      const at = 50000 + i * 120
      changesMap(seed).set(String(i), { type: 'insert', userId: ownerId, ts: i,
        start: relPos(text, at, 0), end: relPos(text, at + 8, -1) })
    }
    const threads = Array.from({ length: 250 }, (_, i) => {
      const id = 'probe-' + i
      commentsMap(seed).set(id, { start: relPos(text, 0, 0), end: relPos(text, 10, -1) })
      return { id, docId: 'review-history', projectId: project, createdBy: ownerId }
    })
    await t.db.insert(projectDocs).values({ id: 'review-history', projectId: project, path: 'test.tex', state: Y.encodeStateAsUpdate(seed) })
    await t.store.writeFile(project, 'test.tex', text.toString())
    await t.db.insert(commentThreads).values(threads)
    const read = async () => {
      const res = await t.app.inject({ method: 'GET', url: `/api/projects/${project}/review`, headers })
      assert.equal(res.statusCode, 200)
      return res.json() as ReviewState
    }
    const original = await read()
    assert.equal(original.changes.length, 101)
    assert.equal(original.threads.length, 250)
    const connection = await t.collab.hocuspocus.openDirectConnection(`${project}/review-history`)
    try {
      const live = connection.document!.getText(TEXT_KEY)
      assert.deepEqual(await read(), original)
      const times: number[] = []
      for (let i = 0; i < 20; i++) {
        if (i % 2) live.delete(0, 1)
        else live.insert(0, '\n')
        const start = performance.now()
        const result = await read()
        times.push(performance.now() - start)
        assert.equal(result.changes.length, 101)
        assert.equal(result.threads.length, 250)
        assert.ok(result.changes.every(c => c.line === (i % 2 ? 1 : 2)))
        assert.ok(result.threads.every(th => th.quote === 'xxxxxxxxxx'))
      }
      ctx.diagnostic(`${count} replacements, uncached review API p95 ${times.sort((a, b) => a - b)[18]!.toFixed(2)} ms`)
      await t.collab.flushProject(project)
      assert.equal((await t.store.readFile(project, 'test.tex')).toString(), text.toString())
      const saved = await new DocService(t.db).get('review-history')
      const reload = new Y.Doc()
      Y.applyUpdate(reload, saved!.state!)
      assert.equal(reload.getText(TEXT_KEY).toString(), text.toString())
      // Yjs decodes nested ID instances as plain { client, clock } records.
      assert.deepEqual(changesMap(reload).toJSON(), structuredClone(changesMap(seed).toJSON()))
      assert.deepEqual(commentsMap(reload).toJSON(), structuredClone(commentsMap(seed).toJSON()))
      reload.destroy()
    } finally {
      await connection.disconnect()
      seed.destroy()
      await t.app.inject({ method: 'DELETE', url: `/api/projects/${project}`, headers })
    }
  })

  test('state batches persisted offline documents and keeps only the ones with review data', async () => {
    const created = await t.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie: owner }, payload: { name: 'Offline batch' } })
    const project = created.json().id as string
    try {
      const ownerId = (await t.app.inject({ method: 'GET', url: '/api/auth/get-session', headers: { cookie: owner } })).json().user.id as string
      const rows = []
      for (let i = 0; i < 120; i++) {
        const doc = new Y.Doc()
        const ytext = doc.getText(TEXT_KEY)
        const text = `line one ${i}\nline two\nline three\n`
        ytext.insert(0, text)
        if (i === 70) {
          changesMap(doc).set('offline-change', { type: 'insert', start: relPos(ytext, 5, 0), end: relPos(ytext, 8, -1), userId: ownerId, ts: Date.now() })
          commentsMap(doc).set('offline-thread', { start: relPos(ytext, 12, 0), end: relPos(ytext, 16, -1) })
        }
        rows.push({ id: `offline-${i}`, projectId: project, path: `f${i}.tex`, state: Y.encodeStateAsUpdate(doc) })
        doc.destroy()
      }
      await t.db.insert(projectDocs).values(rows)
      await t.store.writeFile(project, 'f70.tex', 'line one 70\nline two\nline three\n')
      await t.db.insert(commentThreads).values({ id: 'offline-thread', projectId: project, docId: 'offline-70', createdBy: ownerId })
      const res = await t.app.inject({ method: 'GET', url: `/api/projects/${project}/review`, headers: { cookie: owner } })
      assert.equal(res.statusCode, 200, res.body)
      const data = res.json() as ReviewState
      assert.deepEqual(data.changes.map(c => [c.docId, c.path, c.line, c.text]), [['offline-70', 'f70.tex', 1, 'one']])
      assert.deepEqual(data.threads.map(th => [th.docId, th.path, th.line, th.quote]), [['offline-70', 'f70.tex', 2, 'line']])
    } finally {
      await t.app.inject({ method: 'DELETE', url: `/api/projects/${project}`, headers: { cookie: owner } })
    }
  })

  test('review picks up unsaved changes in a document opened during a batch read', async ctx => {
    const headers = { cookie: owner }
    const created = await t.app.inject({ method: 'POST', url: '/api/projects', headers, payload: { name: 'Joining review' } })
    const project = created.json().id
    const emptyState = Y.encodeStateAsUpdate(new Y.Doc())
    const documents = Array.from({ length: 51 }, (_, i) => ({
      id: 'join' + i, projectId: project, path: 'join' + i + '.tex', state: emptyState,
    }))
    await t.db.insert(projectDocs).values(documents)
    const states = DocService.prototype.statesWithHashes
    const hp = t.collab.hocuspocus
    const connections: Awaited<ReturnType<typeof hp.openDirectConnection>>[] = []
    const joining: string[] = []
    const read = ctx.mock.method(DocService.prototype, 'statesWithHashes', async function (this: DocService, ids: readonly string[]) {
      const rows = await states.call(this, ids)
      joining.push(ids[0]!)
      // While the second batch is in flight, open one file from each batch.
      if (joining.length === 2) {
        for (const id of joining) {
          await t.store.writeFile(project, id + '.tex', 'Original')
          const connection = await hp.openDirectConnection(project + '/' + id)
          connections.push(connection)
          applyTrackedEdits(connection.document!, [{ fromA: 0, toA: 0, insert: 'live' }], 'owner-id', Date.now())
        }
      }
      return rows
    })
    try {
      const res = await t.app.inject({ method: 'GET', url: '/api/projects/' + project + '/review', headers })
      assert.equal(res.statusCode, 200, res.body)
      assert.equal(read.mock.callCount(), 2)
      assert.deepEqual((res.json() as ReviewState).changes.map(c => [c.docId, c.text]), joining.map(id => [id, 'live']))
    } finally {
      read.mock.restore()
      for (const connection of connections) await connection.disconnect()
      await t.app.inject({ method: 'DELETE', url: '/api/projects/' + project, headers })
    }
  })

  test('reviewers can only suggest: tracked edits sync, untracked ones are refused', async () => {
    const invite = await t.app.inject({ method: 'POST', url: '/api/admin/invites', headers: { cookie: owner }, payload: { email: 'rev@lab.test' } })
    const reviewer = cookieFrom(
      await t.app.inject({
        method: 'POST',
        url: `/api/invites/${invite.json().token}/accept`,
        payload: { name: 'Rev', email: 'rev@lab.test', password: 'Correct-horse-3' },
      }),
    )
    const revId = (await api(owner, 'POST', '/members', { email: 'rev@lab.test', role: 'reviewer' })).json().userId
    const watcher = connect(owner, `${projectId}/${docId}`)
    await waitFor(watcher.synced, 'owner sync')

    const c = connect(reviewer, `${projectId}/${docId}`)
    let closedWith = ''
    c.provider.on('close', ({ event }: { event: { reason: string } }) => (closedWith = event.reason))
    await waitFor(c.synced, 'reviewer sync')
    const start = c.text.toString()
    applyTrackedEdits(c.doc, [{ fromA: 0, toA: 0, insert: 'Note: ' }], revId, Date.now())
    await waitFor(() => watcher.text.toString() === `Note: ${start}`, 'tracked suggestion reaches others')

    // Reviewers withdraw their own suggestions, not other people's.
    const mine = (await state()).changes.find(ch => ch.userId === revId)!
    applyTrackedEdits(watcher.doc, [{ fromA: watcher.text.length, toA: watcher.text.length, insert: 'End.' }], 'owner-id', Date.now())
    await waitFor(async () => (await state()).changes.length === 2, 'owner suggestion on the server')
    const theirs = (await state()).changes.find(ch => ch.userId === 'owner-id')!
    assert.equal((await api(reviewer, 'POST', '/review/changes/reject', { docId, ids: [theirs.id] })).statusCode, 403)
    const withdrawal = (await api(reviewer, 'POST', '/review/changes/reject', { docId, ids: [mine.id] })).json()
    assert.equal(withdrawal.count, 1)
    await waitFor(() => watcher.text.toString() === `${start}End.`, 'withdrawn suggestion leaves the text')
    assert.equal((await api(reviewer, 'POST', '/review/changes/undo', { undoId: withdrawal.undoId })).json().count, 1)
    await waitFor(() => watcher.text.toString() === `Note: ${start}End.`, 'suggestion again')

    // Plain typing is refused and the connection is reset.
    c.text.insert(0, 'X')
    await waitFor(() => closedWith.startsWith('coltex/suggestion-refused'), 'connection closed for an untracked edit')
    await new Promise(r => setTimeout(r, 200))
    assert.equal(watcher.text.toString(), `Note: ${start}End.`)
    // Reviewers can't decide on changes either.
    assert.equal((await api(reviewer, 'POST', '/review/changes/accept', {})).statusCode, 403)
    assert.equal((await api(owner, 'PATCH', `/members/${revId}`, { role: 'editor' })).statusCode, 204)
    const decision = (await api(reviewer, 'POST', '/review/changes/reject', { ids: [theirs.id] })).json()
    assert.equal(decision.count, 1)
    assert.equal((await api(owner, 'PATCH', `/members/${revId}`, { role: 'reviewer' })).statusCode, 204)
    // Changing access invalidates the handle even if the editor role returns.
    const previous = () => api(reviewer, 'POST', '/review/changes/undo', { undoId: decision.undoId })
    assert.equal((await previous()).statusCode, 404)
    assert.equal((await api(owner, 'DELETE', '/members/' + revId)).statusCode, 204)
    assert.equal((await previous()).statusCode, 404)
    await api(owner, 'POST', '/members', { email: 'rev@lab.test', role: 'editor' })
    assert.equal((await previous()).statusCode, 404)
    // Clean up: drop the suggestion so later tests start from the plain text.
    await api(owner, 'POST', '/review/changes/reject', {})
  })

  test('cross-file undo conflicts leave both files intact and do not consume the handle', async () => {
    const ids: string[] = []
    for (const file of ['one.tex', 'two.tex']) {
      await t.store.writeFile(projectId, file, 'a')
      const id = await t.collab.resolveDoc(projectId, file)
      ids.push(id)
      await t.collab.editDoc(projectId, id, { userId: 'owner', internal: true }, doc => {
        applyTrackedEdits(doc, [{ fromA: 0, toA: 0, insert: 'Y' }], 'owner', 1)
        applyTrackedEdits(doc, [{ fromA: 1, toA: 2, insert: 'Z' }], 'owner', 2)
      })
    }
    const result = await api(owner, 'POST', '/review/changes/reject', {})
    assert.equal(result.statusCode, 200, result.body)
    const { undoId, count } = result.json()
    assert.equal(count, 4)
    const undo = () => api(owner, 'POST', '/review/changes/undo', { undoId })
    await t.collab.editDoc(projectId, ids[1]!, { userId: 'owner', internal: true }, doc => doc.getText(TEXT_KEY).insert(0, 'Q'))
    for (let n = 0; n < 2; n++) assert.equal((await undo()).statusCode, 409)
    for (const [i, name] of ['one.tex', 'two.tex'].entries()) {
      const expected = i ? 'Qa' : 'a'
      assert.equal((await t.store.readFile(projectId, name)).toString(), expected)
      const doc = new Y.Doc()
      Y.applyUpdate(doc, (await new DocService(t.db).get(ids[i]!))!.state!)
      assert.equal(doc.getText(TEXT_KEY).toString(), expected)
      assert.equal(changesMap(doc).size, 0)
    }
    await t.collab.editDoc(projectId, ids[1]!, { userId: 'owner', internal: true }, doc => doc.getText(TEXT_KEY).delete(0, 1))
    const attempts = await Promise.all([undo(), undo()])
    assert.deepEqual(attempts.map(r => r.statusCode).sort(), [200, 404])
    assert.equal(attempts.find(r => r.statusCode === 200)!.json().count, 4)
    for (const file of ['one.tex', 'two.tex']) {
      assert.equal((await t.store.readFile(projectId, file)).toString(), 'YZ')
    }
  })

  test('deleting the file deletes its comment threads', async () => {
    assert.ok((await state()).threads.length > 0)
    assert.ok((await api(owner, 'DELETE', '/files/main.tex')).statusCode < 300)
    assert.equal((await state()).threads.length, 0)
  })
})
