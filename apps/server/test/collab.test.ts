import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { HocuspocusProvider } from '@hocuspocus/provider'
import * as Y from 'yjs'
import { watchReceipt } from '../benchmarks/validation/soak-probes.ts'
import { SoakRecovery } from '../benchmarks/validation/soak-recovery.ts'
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

describe('real-time collaboration', () => {
  let t: TestApp
  let url = ''
  let ownerCookie = ''
  let viewerCookie = ''
  let projectId = ''
  let docId = ''
  const providers: HocuspocusProvider[] = []

  /** Connect a client; `cookie` is passed as the token (Node's WebSocket cannot set headers). */
  function connect(cookie: string, name: string, doc = new Y.Doc()) {
    let authFailed = ''
    const provider = new HocuspocusProvider({
      url,
      name,
      document: doc,
      token: cookie || 'cookie',
      onAuthenticationFailed: ({ reason }) => {
        authFailed = reason
      },
    })
    providers.push(provider)
    return { provider, doc, text: doc.getText('content'), authFailed: () => authFailed }
  }

  const readFile = async (path: string) =>
    (await t.app.inject({ url: `/api/projects/${projectId}/files/${path}`, headers: { cookie: ownerCookie } })).body

  before(async () => {
    t = await createTestApp()
    await t.app.listen({ port: 0, host: '127.0.0.1' })
    url = `ws://127.0.0.1:${(t.app.server.address() as AddressInfo).port}/api/collab`

    ownerCookie = cookieFrom(
      await t.app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: { name: 'Owner', email: 'owner@lab.test', password: 'Correct-horse-1' },
      }),
    )
    const invite = await t.app.inject({
      method: 'POST',
      url: '/api/admin/invites',
      headers: { cookie: ownerCookie },
      payload: { email: 'viewer@lab.test' },
    })
    viewerCookie = cookieFrom(
      await t.app.inject({
        method: 'POST',
        url: `/api/invites/${invite.json().token}/accept`,
        payload: { name: 'Viewer', email: 'viewer@lab.test', password: 'Correct-horse-2' },
      }),
    )
    projectId = (
      await t.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie: ownerCookie }, payload: { name: 'P' } })
    ).json().id
    await t.app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/members`,
      headers: { cookie: ownerCookie },
      payload: { email: 'viewer@lab.test', role: 'viewer' },
    })
    docId = (
      await t.app.inject({ url: `/api/projects/${projectId}/docs/resolve?path=main.tex`, headers: { cookie: ownerCookie } })
    ).json().docId
  })

  after(async () => {
    for (const p of providers) p.destroy()
    await t?.close()
  })

  test('read-only storage never confirms a failed write and retries without further edits', async () => {
    const name = projectId + '/' + docId
    const client = connect(ownerCookie, name)
    await waitFor(() => client.provider.isSynced, 'initial sync')
    const receipts: string[] = []
    client.provider.on('stateless', ({ payload }: { payload: string }) => receipts.push(payload))
    const original = client.text.toString()
    const write = t.store.writeFile
    try {
      t.store.writeFile = async () => { throw Object.assign(new Error('read only'), { code: 'EROFS' }) }
      client.text.insert(0, '% retry\n')
      await waitFor(() => !client.provider.hasUnsyncedChanges, 'transport ack')
      client.provider.sendStateless('coltex/flush:41')
      await waitFor(() => receipts.includes('coltex/failed:41'), 'failure receipt')
      assert.ok(!receipts.includes('coltex/saved:41'))
      assert.equal((await t.store.readFile(projectId, 'main.tex')).toString(), original)
      t.store.writeFile = write
      await waitFor(() => receipts.includes('coltex/saved:41'), 'automatic retry', 8000)
      assert.equal((await t.store.readFile(projectId, 'main.tex')).toString(), '% retry\n' + original)
    } finally {
      t.store.writeFile = write
      client.provider.destroy()
    }
  })

  test('a delayed database write remains a timeout even after a matching receipt and durable recovery', async ctx => {
    const client = connect(ownerCookie, projectId + '/' + docId)
    const gate = Promise.withResolvers<void>()
    const docs = new DocService(t.db)
    const save = DocService.prototype.saveState
    let blocked = false
    const marker = '% delayed save\n'
    try {
      await waitFor(() => client.provider.isSynced && !client.provider.hasUnsyncedChanges, 'synced')
      ctx.mock.method(DocService.prototype, 'saveState', async function (this: DocService, id: string, bytes: Uint8Array) {
        if (id === docId) { blocked = true; await gate.promise }
        await save.call(this, id, bytes)
      })
      client.text.insert(0, marker)
      await waitFor(() => blocked && !client.provider.hasUnsyncedChanges, 'database barrier')
      const recovery = new SoakRecovery(async () => {
        const disk = (await t.store.readFile(projectId, 'main.tex')).toString()
        const copy = new Y.Doc()
        try {
          Y.applyUpdate(copy, (await docs.get(docId))!.state!)
          return { disk, database: copy.getText('content').toString() }
        } finally { copy.destroy() }
      }, 20, 5000)
      const start = performance.now()
      let late: ReturnType<SoakRecovery['follow']> | undefined
      const result = watchReceipt(client.provider, 43, start, 60, {
        timeout(kind) {
          late = recovery.follow({ start, kind, document: 'a', slot: 0, writer: 0 }, marker, () => true)
        },
        finish(status, elapsed) { late!.finish(status, elapsed) },
        graceMs: 5000,
      })
      const checked = assert.rejects(result, /receipt timeout/)
      await waitFor(() => recovery.snapshot().details[0]?.diskMs !== undefined, 'disk before database')
      assert.equal(recovery.snapshot().details[0]?.databaseMs, undefined)
      assert.equal(recovery.snapshot().details[0]?.receipt, undefined)
      gate.resolve()
      await Promise.all([checked, late!.done])
      assert.deepEqual(recovery.snapshot().counts, { 'receipt timeout': 1, both: 1, 'receipt-saved': 1 })
    } finally {
      gate.resolve()
      client.provider.destroy()
    }
  })

  test('initial identity survives unload and a receipt covers a committed revision', async () => {
    const name = projectId + '/' + docId
    const a = connect(ownerCookie, name)
    await waitFor(() => a.provider.isSynced, 'first sync')
    const original = a.text.toString()
    a.provider.destroy()
    await waitFor(() => !t.collab.hocuspocus.documents.has(name), 'unload')
    const b = connect(ownerCookie, name)
    await waitFor(() => b.provider.isSynced, 'second sync')
    const receipts: string[] = []
    b.provider.on('stateless', ({ payload }: { payload: string }) => receipts.push(payload))
    b.text.insert(0, '% persisted once\n')
    await waitFor(() => !b.provider.hasUnsyncedChanges, 'transport ack')
    b.provider.sendStateless('coltex/flush:42')
    await waitFor(() => receipts.includes('coltex/saved:42'), 'durable receipt')
    const expected = '% persisted once\n' + original
    assert.equal(await readFile('main.tex'), expected)
    const rejoined = connect(ownerCookie, name, a.doc)
    await waitFor(() => rejoined.provider.isSynced && rejoined.text.toString() === expected, 'rejoin')
    await t.collab.flushProject(projectId)
    assert.equal(b.text.toString(), expected)
    assert.equal(await readFile('main.tex'), expected)
    rejoined.provider.destroy()
    b.provider.destroy()
  })

  test('edits sync between clients and reach the file on disk', async () => {
    const a = connect(ownerCookie, `${projectId}/${docId}`)
    const b = connect(ownerCookie, `${projectId}/${docId}`)
    await waitFor(() => a.provider.isSynced && b.provider.isSynced, 'initial sync')
    assert.match(a.text.toString(), /\\documentclass\{article\}/, 'loaded from disk')

    a.text.insert(0, '% hello from A\n')
    await waitFor(() => b.text.toString().startsWith('% hello from A'), 'B to see A')
    await waitFor(async () => (await readFile('main.tex')).startsWith('% hello from A'), 'debounced write to disk')
    a.provider.destroy()
    b.provider.destroy()
  })

  test('compiling flushes unsaved edits first', async () => {
    const a = connect(ownerCookie, `${projectId}/${docId}`)
    await waitFor(() => a.provider.isSynced, 'sync')
    a.text.insert(0, '% just typed\n')
    await waitFor(() => a.provider.unsyncedChanges === 0, 'server ack')
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/compile`,
      headers: { cookie: ownerCookie },
      payload: {},
    })
    assert.equal(res.statusCode, 200)
    assert.ok((await readFile('main.tex')).startsWith('% just typed'), 'disk had the edit at compile time')
    // A repeated compile, search or reopen should not rewrite the persisted Yjs state.
    const revision = async () => (await t.db.$client.query('select xmin::text as rev from project_docs where id = $1', [docId])).rows[0].rev
    const saved = await revision()
    assert.equal(await t.collab.resolveDoc(projectId, 'main.tex'), docId)
    await t.collab.flushProject(projectId)
    assert.equal(await revision(), saved)
    a.text.insert(0, '% second edit\n')
    await waitFor(() => a.provider.unsyncedChanges === 0, 'second ack')
    await t.collab.flushProject(projectId)
    assert.notEqual(await revision(), saved)
    assert.ok((await readFile('main.tex')).startsWith('% second edit'))
    a.provider.destroy()
  })

  test('viewers follow along but cannot change the document', async () => {
    const owner = connect(ownerCookie, `${projectId}/${docId}`)
    const viewer = connect(viewerCookie, `${projectId}/${docId}`)
    await waitFor(() => owner.provider.isSynced && viewer.provider.isSynced, 'sync')
    owner.text.insert(0, '% owner line\n')
    await waitFor(() => viewer.text.toString().startsWith('% owner line'), 'viewer to receive edits')
    viewer.text.insert(0, '% viewer was here\n')
    await new Promise(r => setTimeout(r, 300))
    assert.ok(!owner.text.toString().includes('viewer was here'), 'server rejected the viewer update')
    owner.provider.destroy()
    viewer.provider.destroy()
  })

  test('API writes merge into open documents as edits', async () => {
    const a = connect(ownerCookie, `${projectId}/${docId}`)
    await waitFor(() => a.provider.isSynced, 'sync')
    const current = a.text.toString()
    const res = await t.app.inject({
      method: 'PUT',
      url: `/api/projects/${projectId}/files/main.tex`,
      headers: { cookie: ownerCookie, 'content-type': 'text/plain' },
      payload: `${current}% appended by upload\n`,
    })
    assert.equal(res.statusCode, 204)
    await waitFor(() => a.text.toString().endsWith('% appended by upload\n'), 'client to receive API write')
    a.provider.destroy()
  })

  test('reconnecting after the file changed on disk does not duplicate text', async () => {
    const doc = new Y.Doc()
    let a = connect(ownerCookie, `${projectId}/${docId}`, doc)
    await waitFor(() => a.provider.isSynced, 'sync')
    const before = a.text.toString()
    a.provider.destroy()
    // Let the server persist and unload the document.
    await waitFor(() => !t.collab.hocuspocus.documents.has(`${projectId}/${docId}`), 'document unload')

    // Change the file while nobody has it open.
    await t.app.inject({
      method: 'PUT',
      url: `/api/projects/${projectId}/files/main.tex`,
      headers: { cookie: ownerCookie, 'content-type': 'text/plain' },
      payload: `% changed offline\n${before}`,
    })

    // The old client comes back with its stale state…
    a = connect(ownerCookie, `${projectId}/${docId}`, doc)
    // …and a fresh one joins.
    const fresh = connect(ownerCookie, `${projectId}/${docId}`)
    await waitFor(() => a.provider.isSynced && fresh.provider.isSynced, 'resync')
    await waitFor(() => a.text.toString() === fresh.text.toString(), 'convergence')
    assert.equal(a.text.toString(), `% changed offline\n${before}`)
    assert.equal(a.text.toString().split('\\documentclass').length - 1, 1, 'no duplicated content')
    a.provider.destroy()
    fresh.provider.destroy()
  })

  test('moving an open file keeps the session and never resurrects the old path', async () => {
    const a = connect(ownerCookie, `${projectId}/${docId}`)
    await waitFor(() => a.provider.isSynced, 'sync')
    a.text.insert(0, '% before move\n')
    const moved = await t.app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/move`,
      headers: { cookie: ownerCookie },
      payload: { from: 'main.tex', to: 'paper/main.tex' },
    })
    assert.equal(moved.statusCode, 204)
    a.text.insert(0, '% after move\n')
    await waitFor(async () => (await readFile('paper/main.tex')).startsWith('% after move'), 'write to new path')
    await new Promise(r => setTimeout(r, 300))
    const tree = (await t.app.inject({ url: `/api/projects/${projectId}`, headers: { cookie: ownerCookie } })).json()
    assert.ok(!tree.files.some((f: { path: string }) => f.path === 'main.tex'), 'old path was not recreated')
    assert.deepEqual(tree.docs, [{ id: docId, path: 'paper/main.tex' }])
    a.provider.destroy()
  })

  test('out of process session deletion closes idle connections and streams', async () => {
    const cookie = cookieFrom(await t.app.inject({
      method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: 'http://localhost:3000' },
      payload: { email: 'viewer@lab.test', password: 'Correct-horse-2' },
    }))
    const id = (await t.app.inject({ url: '/api/auth/get-session', headers: { cookie } })).json().session.id
    const client = connect(cookie, projectId + '/~project')
    const port = (t.app.server.address() as { port: number }).port
    const stream = await fetch('http://127.0.0.1:' + port + '/api/me/notifications/events', { headers: { cookie }, signal: AbortSignal.timeout(9000) })
    const reader = stream.body!.getReader()
    try {
      assert.equal(stream.status, 200)
      assert.equal((await reader.read()).done, false)
      await waitFor(() => client.provider.isSynced, 'connected')
      await t.db.$client.query('delete from session where id=$1', [id])
      assert.equal((await reader.read()).done, true)
      await waitFor(() => !client.provider.isSynced || !!client.authFailed(), 'revoked')
    } finally { await reader.cancel(); client.provider.destroy() }
  })

  test('revocation closes the selected device and suspension closes all remaining documents', async () => {
    const endpoint = '/api/auth/get-session'
    const identity = (await t.app.inject({ url: endpoint, headers: { cookie: viewerCookie } })).json()
    const otherCookie = cookieFrom(await t.app.inject({
      method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: 'http://localhost:3000' },
      payload: { email: 'viewer@lab.test', password: 'Correct-horse-2' },
    }))
    const a = connect(viewerCookie, projectId + '/' + docId)
    const b = connect(otherCookie, projectId + '/' + docId)
    const project = connect(otherCookie, projectId + '/~project')
    try {
      await waitFor(() => [a, b, project].every(c => c.provider.isSynced), 'both sessions')
      const url = '/api/admin/users/' + identity.user.id
      const headers = { cookie: ownerCookie }
      const revoked = await t.app.inject({ method: 'DELETE', url: url + '/sessions/' + identity.session.id, headers })
      assert.equal(revoked.statusCode, 204, revoked.body)
      await waitFor(() => !a.provider.isSynced || !!a.authFailed(), 'device disconnected')
      assert.ok(b.provider.isSynced && project.provider.isSynced)
      const token = (await t.app.inject({ method: 'POST', url: '/api/me/git-tokens',
        headers: { cookie: otherCookie }, payload: { name: 'devices', uses: ['git', 'mcp'] } })).json().token
      for (const use of ['git', 'mcp'] as const) assert.ok(await t.gitBridge.authenticate('Bearer ' + token, use))
      const suspended = await t.app.inject({ method: 'PUT', url: url + '/suspended', headers, payload: { suspended: true } })
      assert.equal(suspended.statusCode, 204, suspended.body)
      for (const use of ['git', 'mcp'] as const) assert.equal(await t.gitBridge.authenticate('Bearer ' + token, use), undefined)
      assert.deepEqual(await t.gitBridge.listTokens(identity.user.id), [])
      await waitFor(() => [b, project].every(c => !c.provider.isSynced || !!c.authFailed()), 'account disconnected')
    } finally {
      for (const c of [a, b, project]) c.provider.destroy()
    }
  })

  test('connections without a session are refused', async () => {
    const anon = connect('', `${projectId}/${docId}`)
    await waitFor(() => anon.authFailed() !== '', 'authentication failure')
    assert.ok(!anon.provider.isSynced)
    anon.provider.destroy()
  })
})
