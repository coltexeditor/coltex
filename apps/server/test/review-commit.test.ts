import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { connectCollab, valEnv, waitFor } from '../benchmarks/validation/lib.ts'
import { HocuspocusProvider } from '@hocuspocus/provider'
import { hash } from '@node-rs/argon2'
import * as Y from 'yjs'
import { legacyUpdates } from '../../../packages/review/test/legacy-updates.ts'
import { baseText, DecisionReplica, resolveReview, applyTrackedEdits, changesMap, commentsMap, relPos, TEXT_KEY } from '@coltex/review'
import { resetAccountPassword } from '../src/auth/reset-password.ts'
import { SaveJournal } from '../src/collab/journal.ts'
import { DocService } from '../src/collab/docs.ts'
import { cookieFrom, createTestApp } from './helpers.ts'

describe('review commit boundaries', () => {
  let app: Awaited<ReturnType<typeof createTestApp>>
  let owner: string, author: string
  let serial = 0
  const call = async (cookie: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object | string) =>
    app.app.inject({ method, url: '/api' + url, payload, headers: {
      cookie, origin: 'http://localhost:3000', ...(typeof payload === 'string' && { 'content-type': 'text/plain' }),
    } })
  before(async () => {
    app = await createTestApp()
    await app.app.listen({ host: '127.0.0.1', port: 0 })
    owner = cookieFrom(await call('', 'POST', '/setup', { name: 'Owner', email: 'owner@lab.test', password: 'Correct-horse-1' }))
    author = (await call(owner, 'GET', '/auth/get-session')).json().user.id
  })
  after(async () => app?.close())

  async function fixture(n = 1, own = false) {
    const email = 'editor' + (++serial) + '@lab.test'
    const invite = (await call(owner, 'POST', '/admin/invites', { email })).json()
    const editor = cookieFrom(await call('', 'POST', '/invites/' + invite.token + '/accept', { name: 'Editor', email, password: 'Correct-horse-2' }))
    const pid: string = (await call(owner, 'POST', '/projects', { name: 'Review ' + serial })).json().id
    const root = '/projects/' + pid
    const uid: string = (await call(owner, 'POST', root + '/members', { email, role: 'editor' })).json().userId
    const files: { id: string; file: string; conn: Awaited<ReturnType<typeof app.collab.hocuspocus.openDirectConnection>> }[] = []
    for (const file of ['main.tex', 'more.tex'].slice(0, n)) {
      await call(owner, 'PUT', root + '/files/' + file, 'a')
      const id: string = (await call(owner, 'GET', root + '/docs/resolve?path=' + file)).json().docId
      const conn = await app.collab.hocuspocus.openDirectConnection(pid + '/' + id)
      applyTrackedEdits(conn.document!, [{ fromA: 0, toA: 0, insert: 'Z' }], own ? uid : author, 123)
      files.push({ id, file, conn })
    }
    await app.collab.flushProject(pid)
    const docs = new DocService(app.db)
    return { pid, uid, email, editor, files,
      post: (action: string, body: object, cookie = editor) => call(cookie, 'POST', root + '/review/changes/' + action, body),
      async verify(text: string, count: number) {
        for (const { id, file, conn } of files) {
          const db = new Y.Doc()
          Y.applyUpdate(db, (await docs.get(id))!.state!)
          for (const d of [db, conn.document!]) {
            assert.equal(d.getText(TEXT_KEY).toString(), text)
            assert.deepEqual([...changesMap(d).values()].map(c => c.userId), Array(count).fill(own ? uid : author))
          }
          assert.equal((await app.store.readFile(pid, file)).toString(), text)
        }
      },
      async close() { for (const { conn } of files) await conn.disconnect() },
    }
  }

  test('a long-lived reviewer can withdraw or accept after a concurrent writer edit', async ctx => {
    const f = await fixture()
    ctx.after(() => f.close())
    const { id, conn } = f.files[0]!
    const doc = conn.document!
    doc.getText(TEXT_KEY).insert(2, 'a'.repeat(140000))
    if (process.env.REVIEW_LONG === '1') {
      const history = new Y.Doc()
      Y.applyUpdate(history, Y.encodeStateAsUpdate(doc))
      const text = history.getText(TEXT_KEY)
      for (let i = 0; i < 45000; i++) history.transact(() => {
        const slot = 800 + (i % 384) * 90
        text.delete(slot, 90)
        text.insert(slot, String(i).padEnd(90, 'a'))
      })
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(history, Y.encodeStateVector(doc)))
      history.destroy()
    }
    await app.collab.flushProject(f.pid)
    const root = '/projects/' + f.pid
    await call(owner, 'PATCH', root + '/members/' + f.uid, { role: 'reviewer' })
    const address = app.app.server.address()
    assert.ok(address && typeof address === 'object')
    const env = valEnv({ httpPort: address.port })
    const writer = await connectCollab(env, owner, f.pid, id)
    ctx.after(() => writer.close())
    const reader = await connectCollab(env, f.editor, f.pid, id)
    ctx.after(() => reader.close())
    const take = ctx.mock.method(DecisionReplica.prototype, 'take')
    let expected = writer.text.toString()
    for (const action of ['reject', 'accept']) {
      applyTrackedEdits(reader.doc, [{ fromA: 80000, toA: 80000, insert: 'review' }], f.uid, 42)
      await waitFor(() => !reader.provider.unsyncedChanges && writer.text.toString().includes('review'), 'proposal')
      const proposal = [...changesMap(doc)].find(([, rec]) => rec.userId === f.uid)![0]
      writer.text.insert(200, 'writer')
      await waitFor(() => !writer.provider.unsyncedChanges, 'writer ack')
      const result = await f.post(action, { ids: [proposal] }, action === 'accept' ? owner : f.editor)
      assert.equal(result.statusCode, 200, result.body)
      assert.equal(result.json().count, 1)
      assert.ok(take.mock.calls.at(-1)?.result, 'used the validated replica')
      if (action === 'accept') expected = expected.slice(0, 80000) + 'review' + expected.slice(80000)
      expected = expected.slice(0, 200) + 'writer' + expected.slice(200)
      await waitFor(() => [reader, writer].every(client =>
        !changesMap(client.doc).has(proposal) && client.text.toString() === expected), 'decision delivery')
      await f.verify(expected, 1)
    }
  })

  for (const mode of ['offline', 'online', 'second tab', 'reload']) test('reviewer deletion ownership on ' + mode, async ctx => {
    const f = await fixture(0)
    const root = '/projects/' + f.pid
    await call(owner, 'PATCH', root + '/members/' + f.uid, { role: 'reviewer' })
    await call(owner, 'PUT', root + '/files/main.tex', 'abc')
    const docId = (await call(owner, 'GET', root + '/docs/resolve?path=main.tex')).json().docId
    const address = app.app.server.address()
    assert.ok(address && typeof address === 'object')
    const env = valEnv({ httpPort: address.port })
    const live = await connectCollab(env, owner, f.pid, docId)
    ctx.after(() => live.close())
    let reason = ''
    const connect = () => connectCollab(env, f.editor, f.pid, docId, { onClose: r => { reason = r } })
    const first = await connect()
    const name = f.pid + '/' + docId
    const branch = new Y.Doc()
    Y.applyUpdate(branch, Y.encodeStateAsUpdate(first.doc))
    const leave = async () => {
      await first.close()
      await waitFor(() => app.collab.hocuspocus.documents.get(name)?.getConnections().length === 1, 'disconnect')
    }
    if (mode === 'offline') await leave()
    else ctx.after(() => first.close())
    const del = [{ fromA: 1, toA: 2, insert: '' }]
    applyTrackedEdits(live.doc, del, author, 1)
    await waitFor(() => !live.provider.unsyncedChanges, 'first deletion')
    const original = [...changesMap(live.doc).keys()][0]!
    if (mode === 'offline') {
      applyTrackedEdits(branch, del, f.uid, 2)
      const provider = new HocuspocusProvider({ url: env.base.replace('http', 'ws') + '/api/collab', name, document: branch, token: f.editor })
      ctx.after(() => provider.destroy())
      await waitFor(() => changesMap(live.doc).size === 2, 'independent deletion', { timeoutMs: 4000 })
    } else {
      await waitFor(() => first.text.toString() === 'ac', 'first tab received deletion')
      if (mode === 'reload') await leave()
      const peer = mode === 'online' ? first : await connect()
      if (peer !== first) ctx.after(() => peer.close())
      reason = ''
      // Exercise the server with a complete diff, including old tombstones.
      const copy = new Y.Doc()
      Y.applyUpdate(copy, Y.encodeStateAsUpdate(peer.doc))
      const rec = changesMap(copy).get(original)!
      assert.equal(rec.type, 'delete')
      changesMap(copy).set('duplicate', { ...rec, userId: f.uid, created: { client: copy.clientID, clock: 0 } })
      peer.provider.documentUpdateHandler(Y.encodeStateAsUpdate(copy, Y.encodeStateVector(peer.doc)), null)
      await waitFor(() => reason.startsWith('coltex/suggestion-refused'), 'duplicate refused', { timeoutMs: 4000 })
      assert.equal(changesMap(live.doc).size, 1)
    }
    assert.equal((await f.post('reject', { docId, ids: [original] }, owner)).statusCode, 200)
    if (mode === 'offline') {
      assert.equal((await app.store.readFile(f.pid, 'main.tex')).toString(), 'ac')
      await f.post('reject', { docId }, owner)
    }
    assert.equal((await app.store.readFile(f.pid, 'main.tex')).toString(), 'abc')
  })

  test('owner deletion can reclaim space with an unwritable pending edit', async ctx => {
    const f = await fixture()
    ctx.after(() => f.close())
    f.files[0]!.conn.document!.getText(TEXT_KEY).insert(0, 'unsaved')
    ctx.mock.method(app.store, 'writeFile', async () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }) })
    assert.equal((await call(owner, 'DELETE', '/projects/' + f.pid)).statusCode, 204)
    assert.equal((await call(owner, 'GET', '/projects/' + f.pid)).statusCode, 404)
  })

  for (const fallback of [false, true]) {
    test('deleting a group revokes live access, fallback viewer=' + fallback, async ctx => {
      const f = await fixture()
      ctx.after(() => f.close())
      const root = '/projects/' + f.pid
      await call(owner, 'DELETE', root + '/members/' + f.uid)
      const share = async (role: string) => {
        const group = (await call(owner, 'POST', '/groups', { name: role + serial })).json().id
        assert.equal((await call(owner, 'POST', '/groups/' + group + '/invites', { userId: f.uid })).statusCode, 204)
        assert.equal((await call(f.editor, 'POST', '/groups/' + group + '/accept')).statusCode, 204)
        assert.equal((await call(owner, 'PUT', root + '/groups/' + group, { role })).statusCode, 204)
        return group
      }
      if (fallback) await share('viewer')
      const group = await share('editor')
      const address = app.app.server.address()
      assert.ok(address && typeof address === 'object')
      let reason = ''
      const live = await connectCollab(valEnv({ httpPort: address.port }), f.editor, f.pid, f.files[0]!.id, { onClose: r => { reason = r } })
      ctx.after(() => live.close())
      assert.equal((await call(owner, 'DELETE', '/groups/' + group)).statusCode, 204)
      await waitFor(() => reason === 'coltex/access-changed', 'group socket revoked', { timeoutMs: 3000 })
      assert.equal((await call(f.editor, 'PUT', root + '/files/main.tex', 'denied')).statusCode, fallback ? 403 : 404)
      assert.equal((await call(f.editor, 'GET', root)).statusCode, fallback ? 200 : 404)
    })
  }

  test('backup reconciles a closed legacy insertion without taking ownership of new text', async ctx => {
    const f = await fixture(0)
    ctx.after(() => f.close())
    const docs = new DocService(app.db)
    const id = await docs.resolve(f.pid, 'main.tex')
    await docs.saveState(id, Buffer.from(legacyUpdates.both, 'base64'))
    await app.store.writeFile(f.pid, 'main.tex', 'XQYZa')
    await app.collab.withBackup([f.pid], async () => {})
    const doc = new Y.Doc()
    Y.applyUpdate(doc, (await docs.get(id))!.state!)
    assert.equal(baseText(doc), 'Qa')
    assert.equal(resolveReview(doc).changes.length, 2)
  })

  for (const action of ['upload', 'folder', 'delete', 'sign-out']) {
    test('queued tree operation revalidates ' + action, async ctx => {
      const f = await fixture()
      ctx.after(() => f.close())
      const root = '/projects/' + f.pid
      const release = Promise.withResolvers<void>()
      const held = app.collab.mutate(f.pid, () => release.promise)
      const locks = app.collab['locks']
      const gate = locks.get(f.pid)
      const req = action === 'folder' ? call(f.editor, 'POST', root + '/folders', { path: 'denied' }) :
        action === 'delete' ? call(f.editor, 'DELETE', root + '/files/main.tex') :
        call(f.editor, 'PUT', root + '/files/main.tex', 'forbidden')
      try {
        await waitFor(() => locks.get(f.pid) !== gate, 'write queued', { timeoutMs: 3000 })
        if (action === 'sign-out') await call(f.editor, 'POST', '/auth/sign-out', {})
        else await call(owner, 'PATCH', root + '/members/' + f.uid, { role: 'viewer' })
      } finally { release.resolve(); await held }
      assert.equal((await req).statusCode, 403)
      assert.equal((await app.store.readFile(f.pid, 'main.tex')).toString(), 'Za')
    })
  }

  for (const [action, revoke, n] of [['accept', 'suspend', 2], ['reject', 'expire', 1], ['undo', 'expire', 2],
    ['undo', 'suspend', 1], ['accept', 'logout', 1]] as const) {
    test(action + ' rechecks ' + revoke + ' after queueing', async ctx => {
      const f = await fixture(n)
      ctx.after(() => f.close())
      const body = action === 'undo' ? { undoId: (await f.post('reject', {})).json().undoId } : { }
      const ready = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
      const held = app.collab.mutate(f.pid, () => { ready.resolve(); return release.promise })
      await ready.promise
      const locks = app.collab['locks']
      const gate = locks.get(f.pid)
      const request = f.post(action, body)
      try {
        for (let i = 0; i < 300 && locks.get(f.pid) === gate; i++) await wait(10)
        assert.notEqual(locks.get(f.pid), gate)
        if (revoke === 'suspend') {
          assert.equal((await call(owner, 'PUT', '/admin/users/' + f.uid + '/suspended', { suspended: true })).statusCode, 204)
        } else if (revoke === 'logout') {
          assert.equal((await call(f.editor, 'POST', '/auth/sign-out', {})).statusCode, 200)
        } else {
          assert.equal((await app.db.$client.query("update session set expires_at = now() - interval '1 minute' where user_id=$1", [f.uid])).rowCount, 1)
        }
      } finally { release.resolve(); await held }
      const result = await request
      assert.ok([401, 403, 404, 409].includes(result.statusCode), result.body)
      await f.verify(action === 'undo' ? 'a' : 'Za', action === 'undo' ? 0 : 1)
    })
  }

  test('an out-of-process password reset invalidates undo even without a live socket', async ctx => {
    const f = await fixture()
    ctx.after(() => f.close())
    const { undoId } = (await f.post('reject', {})).json()
    assert.ok(undoId)
    const password = 'Correct-horse-3'
    await resetAccountPassword(app.db, f.uid, await hash(password))
    const login = await call('', 'POST', '/auth/sign-in/email', { email: f.email, password })
    assert.equal(login.statusCode, 200)
    assert.equal((await f.post('undo', { undoId })).statusCode, 401)
    assert.equal((await f.post('undo', { undoId }, cookieFrom(login))).statusCode, 404)
    await f.verify('a', 0)
  })

  for (const action of ['accept', 'reject', 'undo']) {
    test('unavailable journal prevents ' + action + ' before publication and permits retry', async ctx => {
      const f = await fixture()
      ctx.after(() => f.close())
      const body = action === 'undo' ? { undoId: (await f.post('reject', {})).json().undoId } : {}
      const error = Object.assign(new Error('full'), { code: 'ENOSPC' })
      const failure = ctx.mock.method(SaveJournal.prototype, 'stage', async () => { throw error })
      const res = await f.post(action, body)
      failure.mock.restore()
      assert.equal(res.statusCode, 503)
      await f.verify(action === 'undo' ? 'a' : 'Za', action === 'undo' ? 0 : 1)
      const retry = await f.post(action, body)
      assert.equal(retry.statusCode, 200)
      assert.equal(retry.json().count, 1)
      await f.verify(action === 'reject' ? 'a' : 'Za', action === 'undo' ? 1 : 0)
    })
  }

  for (const action of ['accept', 'reject', 'undo']) {
    test('parent sync failure rolls back ' + action + ' and preserves the retry', async ctx => {
      const f = await fixture(2)
      ctx.after(() => f.close())
      const body = action === 'undo' ? { undoId: (await f.post('reject', {})).json().undoId } : {}
      await app.collab.flushProject(f.pid)
      const root = path.join(app.dataDir, 'pending-saves')
      const proto = SaveJournal.prototype as unknown as { dir: string; syncDirectory(): Promise<void> }
      const sync = proto.syncDirectory
      let failed = false
      const fault = ctx.mock.method(proto, 'syncDirectory', async function (this: typeof proto) {
        if (this.dir === root && (await fs.readdir(root)).includes(f.pid + '-review.pending')) {
          failed = true
          throw Object.assign(new Error('directory sync'), { code: 'EIO' })
        }
        await sync.call(this)
      })
      const result = await f.post(action, body)
      fault.mock.restore()
      assert.ok(failed)
      assert.equal(result.statusCode, 503)
      await f.verify(action === 'undo' ? 'a' : 'Za', action === 'undo' ? 0 : 1)
      assert.equal((await fs.readdir(root)).some(name => name.startsWith(f.pid)), false)
      const retry = await f.post(action, body)
      assert.equal(retry.statusCode, 200)
      assert.equal(retry.json().count, 2)
      await f.verify(action === 'reject' ? 'a' : 'Za', action === 'undo' ? 1 : 0)
    })
  }

  for (const code of ['EIO', 'ENOSPC']) {
    test('a prior stalled review gives consistent errors on checkpoint and undo ' + code, async ctx => {
      const f = await fixture()
      ctx.after(() => f.close())
      const failure = ctx.mock.method(DocService.prototype, 'saveState', async () => {
        throw Object.assign(new Error('unavailable'), { code })
      })
      const first = await f.post('accept', {})
      assert.equal(first.statusCode, 200)
      const body = { undoId: first.json().undoId }
      try {
        const second = await f.post('reject', { docId: f.files[0]!.id })
        const undo = await f.post('undo', body)
        assert.equal(second.statusCode, 503)
        assert.equal(undo.statusCode, 503)
        assert.equal(second.json().error, undo.json().error)
      } finally { failure.mock.restore() }
      await app.collab.flushProject(f.pid)
      await f.verify('Za', 0)
      assert.equal((await f.post('undo', body)).statusCode, 200)
      await f.verify('Za', 1)
    })
  }

  test('a downgrade during staging is a permission denial, not a content conflict', async ctx => {
    const f = await fixture()
    ctx.after(() => f.close())
    const stage = SaveJournal.prototype.stage
    const fault = ctx.mock.method(SaveJournal.prototype, 'stage', async function (this: SaveJournal, ...args: Parameters<typeof stage>) {
      await stage.apply(this, args)
      const res = await call(owner, 'PATCH', '/projects/' + f.pid + '/members/' + f.uid, { role: 'reviewer' })
      assert.equal(res.statusCode, 204)
    })
    const result = await f.post('accept', {})
    fault.mock.restore()
    assert.equal(result.statusCode, 403)
    await f.verify('Za', 1)
  })

  test('cleanup and notification failures cannot turn a committed decision into a retry', async ctx => {
    const f = await fixture()
    ctx.after(() => f.close())
    const h = app.collab.hocuspocus
    const open = h.openDirectConnection.bind(h)
    const wrap = ctx.mock.method(h, 'openDirectConnection', async (...args: Parameters<typeof open>) => {
      const c = await open(...args)
      const close = c.disconnect.bind(c)
      c.disconnect = async () => {
        await close()
        throw Object.assign(new Error('cleanup'), { code: 'EIO' })
      }
      return c
    })
    const notify = ctx.mock.method(app.collab, 'reviewChanged', async () => { throw new Error('notify') })
    const res = await f.post('accept', { docId: f.files[0]!.id })
    wrap.mock.restore()
    notify.mock.restore()
    assert.equal(res.statusCode, 200)
    assert.ok(res.json().undoId)
    await f.verify('Za', 0)
    assert.equal((await f.post('undo', { undoId: res.json().undoId })).statusCode, 200)
  })

  test('concurrent typing outside a decision survives a slow journal write', async ctx => {
    const f = await fixture()
    ctx.after(() => f.close())
    const address = app.app.server.address()
    assert.ok(address && typeof address === 'object')
    const live = await connectCollab(valEnv({ httpPort: address.port }), owner, f.pid, f.files[0]!.id)
    ctx.after(() => live.close())
    const ready = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
    const stage = SaveJournal.prototype.stage
    const slow = ctx.mock.method(SaveJournal.prototype, 'stage', async function (this: SaveJournal, ...args: Parameters<typeof stage>) {
      await stage.apply(this, args)
      ready.resolve()
      await release.promise
    })
    const request = f.post('reject', { docId: f.files[0]!.id })
    try {
      await ready.promise
      live.text.insert(2, 'Q')
      await wait(150)
    } finally { release.resolve() }
    const res = await request
    slow.mock.restore()
    assert.equal(res.statusCode, 200)
    await waitFor(() => !live.provider.unsyncedChanges && live.text.toString() === 'aQ', 'concurrent input')
    await app.collab.flushProject(f.pid)
    await f.verify('aQ', 0)
  })

  test('a metadata-only acceptance is replayable while database saves fail', async ctx => {
    const f = await fixture()
    ctx.after(() => f.close())
    const failure = ctx.mock.method(DocService.prototype, 'saveState', async () => { throw new Error('unavailable') })
    const result = await f.post('accept', {})
    failure.mock.restore()
    assert.equal(result.statusCode, 200)
    assert.ok(failure.mock.callCount() > 0)
    const snapshot = path.join(app.dataDir, 'cold-start')
    await fs.cp(path.join(app.dataDir, 'pending-saves'), snapshot, { recursive: true })
    const journal = new SaveJournal(snapshot)
    await journal.recover(new DocService(app.db), app.store)
    await f.verify('Za', 0)
    await app.collab.flushProject(f.pid)
  })

  for (const change of ['upgrade', 'downgrade']) {
    test('an explicit withdrawal remains authorized after ' + change, async ctx => {
      const f = await fixture(1, true)
      ctx.after(() => f.close())
      const role = async (role: string) => assert.equal((await call(owner, 'PATCH', '/projects/' + f.pid + '/members/' + f.uid, { role })).statusCode, 204)
      if (change === 'upgrade') await role('reviewer')
      let changed = false
      const stage = SaveJournal.prototype.stage
      const mock = ctx.mock.method(SaveJournal.prototype, 'stage', async function (this: SaveJournal, ...args: Parameters<typeof stage>) {
        await stage.apply(this, args)
        if (args[0] === f.pid && !changed) {
          changed = true
          await role(change === 'upgrade' ? 'editor' : 'reviewer')
        }
      })
      const result = await f.post('reject', { ids: [...changesMap(f.files[0]!.conn.document!).keys()] })
      mock.mock.restore()
      assert.ok(changed)
      assert.equal(result.statusCode, 200, result.body)
      await f.verify('a', 0)
      assert.equal((await f.post('undo', { undoId: result.json().undoId })).statusCode, 200)
      await f.verify('Za', 1)
    })
  }

  for (const mode of ['remove', 'suspend', 'logout', 'reset', 'expire', 'replace', 'token', 'mcp-comment', 'thread', 'message']) {
    test('direct write rechecks access after staging: ' + mode, async ctx => {
      const f = await fixture()
      ctx.after(() => f.close())
      const root = '/projects/' + f.pid
      const member = root + '/members/' + f.uid
      const { id, conn } = f.files[0]!
      const doc = conn.document!, text = doc.getText(TEXT_KEY)
      const thread = root + '/review/threads'
      const content = { docId: id, start: relPos(text, 0, 0), end: relPos(text, 1, -1), content: 'comment' }
      const deleting = mode === 'thread' || mode === 'message'
      const mcp = mode === 'token' || mode === 'mcp-comment'
      if (!mcp && !deleting && mode !== 'replace') assert.equal((await call(owner, 'PATCH', member, { role: 'viewer' })).statusCode, 204)
      if (deleting) assert.equal((await call(owner, 'POST', thread, content)).statusCode, 201)
      const read = async () => (await call(owner, 'GET', root + '/review')).json().threads
      const before = await read()
      const token = mcp && (await call(f.editor, 'POST', '/me/git-tokens', { name: 'agent' })).json()
      const ready = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
      const stage = SaveJournal.prototype.stage
      const mock = ctx.mock.method(SaveJournal.prototype, 'stage', async function (this: SaveJournal, ...args: Parameters<typeof stage>) {
        await stage.apply(this, args)
        ready.resolve()
        await release.promise
      })
      const accept = f.post('accept', { docId: id }, owner)
      await ready.promise
      const locks = app.collab['locks'], gate = locks.get(f.pid)
      const write = async () => {
        if (mcp) return app.app.inject({ method: 'POST', url: '/api/mcp', headers: { authorization: 'Bearer ' + token.token },
          payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
            name: mode === 'token' ? 'edit_file' : 'add_comment', arguments: { project: f.pid, path: 'main.tex',
              ...(mode === 'token' ? { old_text: 'Za', new_text: 'other' } : { quote: 'Z', comment: 'other' }) },
          } } })
        if (deleting) return call(f.editor, 'DELETE', thread + '/' + before[0].id +
          (mode === 'thread' ? '' : '/messages/' + before[0].messages[0].id))
        if (mode === 'replace') return call(f.editor, 'POST', root + '/replace', {
          files: [{ path: 'main.tex', edits: [{ from: 1, to: 2, expected: 'a', insert: 'b' }] }],
        })
        return call(f.editor, 'POST', thread, content)
      }
      const pending = write()
      try {
        await waitFor(() => locks.get(f.pid) !== gate, 'direct request queued', { timeoutMs: 3000, intervalMs: 5 })
        if (mode === 'remove') assert.equal((await call(owner, 'DELETE', member)).statusCode, 204)
        else if (mode === 'suspend') assert.equal((await call(owner, 'PUT', '/admin/users/' + f.uid + '/suspended', { suspended: true })).statusCode, 204)
        else if (mode === 'reset') await resetAccountPassword(app.db, f.uid, await hash('New-password-1'))
        else if (mode === 'logout') assert.equal((await call(f.editor, 'POST', '/auth/sign-out', {})).statusCode, 200)
        else if (mode === 'expire') await app.db.$client.query('update session set expires_at=now() where user_id=$1', [f.uid])
        else if (mcp) assert.equal((await call(f.editor, 'DELETE', '/me/git-tokens/' + token.id)).statusCode, 204)
        else assert.equal((await call(owner, 'PATCH', member, { role: 'reviewer' })).statusCode, 204)
      } finally { release.resolve(); mock.mock.restore() }
      assert.equal((await accept).statusCode, 200)
      const res = await pending
      if (mcp) assert.match(res.json().result.content[0].text, /Token access changed/)
      else assert.equal(res.statusCode, mode === 'remove' ? 404 : deleting || mode === 'replace' ? 403 : 401, res.body)
      await app.collab.flushProject(f.pid)
      await f.verify('Za', 0)
      assert.deepEqual(await read(), before)
      const stored = new Y.Doc()
      Y.applyUpdate(stored, (await new DocService(app.db).get(id))!.state!)
      for (const d of [doc, stored]) assert.equal(commentsMap(d).size, before.length)
    })
  }

  for (const applied of [false, true]) {
    test('uncertain directory sync reports live state and preserves the correct undo: ' + applied, async ctx => {
      const f = await fixture()
      ctx.after(() => f.close())
      const proto = SaveJournal.prototype as unknown as { dir: string; syncDirectory(): Promise<void>; retract(): void }
      const root = path.join(app.dataDir, 'pending-saves')
      const sync = proto.syncDirectory
      let failed = 0
      const mock = ctx.mock.method(proto, 'syncDirectory', async function (this: typeof proto) {
        if (this.dir === root && failed++ < 2) throw Object.assign(new Error('sync'), { code: 'EIO' })
        await sync.call(this)
      })
      const retract = applied && ctx.mock.method(proto, 'retract', () => { throw new Error('rename') })
      const result = await f.post('reject', {})
      mock.mock.restore()
      if (retract) retract.mock.restore()
      assert.equal(result.statusCode, 503, result.body)
      assert.equal(result.json().reviewOutcome, 'uncertain')
      assert.equal(result.json().applied, applied)
      assert.equal(!!result.json().undoId, applied)
      await app.collab.flushProject(f.pid)
      await f.verify(applied ? 'a' : 'Za', applied ? 0 : 1)
      if (applied) {
        const body = { undoId: result.json().undoId }
        assert.equal((await f.post('undo', body)).statusCode, 200)
        assert.equal((await f.post('undo', body)).statusCode, 404)
        await f.verify('Za', 1)
      }
    })
  }
})
