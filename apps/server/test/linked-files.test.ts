import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { ProjectService } from '../src/projects/service.ts'
import { fetchPublicUrl, isPublicAddress } from '../src/projects/url-fetch.ts'
import { cookieFrom, createTestApp } from './helpers.ts'

type TestApp = Awaited<ReturnType<typeof createTestApp>>

describe('linked files', () => {
  let t: TestApp
  let admin = ''
  let bob = ''
  let id = ''
  let other = ''

  const api = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, cookie: string, payload?: unknown, type?: string) =>
    t.app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie, ...(type ? { 'content-type': type } : {}) },
      ...(payload === undefined ? {} : { payload: payload as string }),
    })
  const read = async (p: string, project = id) => {
    await t.collab.flushProject(project)
    const res = await api('GET', `/projects/${project}/files/${p}`, admin)
    return res.statusCode === 200 ? res.rawPayload : undefined
  }

  before(async () => {
    t = await createTestApp()
    admin = cookieFrom(
      await t.app.inject({ method: 'POST', url: '/api/setup', payload: { name: 'Admin', email: 'admin@lab.test', password: 'Correct-horse-1' } }),
    )
    const { token } = (await api('POST', '/admin/invites', admin, { email: 'bob@lab.test' })).json()
    bob = cookieFrom(await t.app.inject({ method: 'POST', url: `/api/invites/${token}/accept`, payload: { name: 'Bob', email: 'bob@lab.test', password: 'Bob-password-1' } }))
    id = (await api('POST', '/projects', admin, { name: 'Paper' })).json().id
    other = (await api('POST', '/projects', admin, { name: 'Figures' })).json().id
    await api('PUT', `/projects/${other}/files/plots/a.png`, admin, Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]), 'application/octet-stream')
    await api('POST', `/projects/${id}/members`, admin, { email: 'bob@lab.test', role: 'editor' })
  })
  after(async () => {
    await t?.close()
  })

  test('from a URL: added, listed, refreshed, follows moves, forgotten on delete', async () => {
    let body = 'one'
    t.linkedFakes.url = async url => ({ data: Buffer.from(`${url}:${body}`), url })
    const created = await api('POST', `/projects/${id}/linked-files`, bob, { path: 'data/table.csv', source: { kind: 'url', url: 'https://example.org/t.csv' } })
    assert.equal(created.statusCode, 201)
    assert.equal(created.json().linkedBy, 'Bob')
    assert.equal((await read('data/table.csv'))!.toString(), 'https://example.org/t.csv:one')

    body = 'two'
    const refreshed = await api('POST', `/projects/${id}/linked-files/refresh`, admin, { path: 'data/table.csv' })
    assert.equal(refreshed.statusCode, 200)
    assert.equal((await read('data/table.csv'))!.toString(), 'https://example.org/t.csv:two')

    assert.equal((await api('POST', `/projects/${id}/move`, admin, { from: 'data', to: 'inputs' })).statusCode, 204)
    assert.deepEqual((await api('GET', `/projects/${id}/linked-files`, bob)).json().map((l: { path: string }) => l.path), ['inputs/table.csv'])
    assert.equal((await api('DELETE', `/projects/${id}/files/inputs/table.csv`, admin)).statusCode, 204)
    assert.deepEqual((await api('GET', `/projects/${id}/linked-files`, bob)).json(), [])
    assert.equal((await api('POST', `/projects/${id}/linked-files/refresh`, admin, { path: 'inputs/table.csv' })).statusCode, 404)
  })

  test('from another project: needs access to it, and refreshes from its current file', async () => {
    const source = { kind: 'project_file', projectId: other, path: 'plots/a.png' }
    // Bob isn't a member of the other project: it doesn't exist for him.
    assert.equal((await api('POST', `/projects/${id}/linked-files`, bob, { path: 'a.png', source })).statusCode, 404)
    const linked = (await api('POST', `/projects/${id}/linked-files`, admin, { path: 'a.png', source })).json()
    assert.deepEqual([linked.kind, linked.sourceProjectName, linked.sourcePath], ['project_file', 'Figures', 'plots/a.png'])
    assert.deepEqual([...(await read('a.png'))!], [0x89, 0x50, 0x4e, 0x47, 1])
    await api('PUT', `/projects/${other}/files/plots/a.png`, admin, Buffer.from([0x89, 0x50, 0x4e, 0x47, 2]), 'application/octet-stream')
    // Refreshing as Bob needs his own access to the source.
    assert.equal((await api('POST', `/projects/${id}/linked-files/refresh`, bob, { path: 'a.png' })).statusCode, 404)
    assert.equal((await api('POST', `/projects/${id}/linked-files/refresh`, admin, { path: 'a.png' })).statusCode, 200)
    assert.deepEqual([...(await read('a.png'))!], [0x89, 0x50, 0x4e, 0x47, 2])
    // Not from the project itself.
    assert.equal(
      (await api('POST', `/projects/${id}/linked-files`, admin, { path: 'b.tex', source: { kind: 'project_file', projectId: id, path: 'main.tex' } })).statusCode,
      400,
    )
  })

  test('link and refresh reject legacy bytes before replacing an open document', async () => {
    const path = 'live.bib'
    const source = { kind: 'project_file', projectId: other, path }
    const link = () => api('POST', `/projects/${id}/linked-files`, admin, { path, source })
    await t.store.writeFile(other, path, 'current')
    assert.equal((await link()).statusCode, 201)
    const docId = (await api('GET', `/projects/${id}/docs/resolve?path=${path}`, admin)).json().docId
    const conn = await t.collab.hocuspocus.openDirectConnection(id + '/' + docId)
    try {
      await t.store.writeFile(other, path, Buffer.from([0xe9]))
      for (const res of [await link(), await api('POST', `/projects/${id}/linked-files/refresh`, admin, { path })]) {
        assert.equal(res.statusCode, 400, res.body)
        assert.match(res.body, /UTF-8/)
        assert.equal(conn.document!.getText('content').toString(), 'current')
        assert.equal((await read(path))?.toString(), 'current')
      }
    } finally { await conn.disconnect() }
    await api('DELETE', `/projects/${id}/files/${path}`, admin)
  })

  test('automatic refresh checks source access and requires fresh consent for local edits', async () => {
    const put = (project: string, text: string) => api('PUT', `/projects/${project}/files/part.tex`, admin, text, 'text/plain')
    const status = async (cookie = admin) => (await api('GET', `/projects/${id}/linked-files/status?path=part.tex`, cookie)).json().status
    const sync = async (cookie = admin) => (await api('POST', `/projects/${id}/linked-files/sync`, cookie, { paths: ['part.tex'] })).json()[0]
    const replace = async (revision: string) => (await api('POST', `/projects/${id}/linked-files/refresh`, admin, { path: 'part.tex', revision })).json()
    await put(other, 'original')
    await api('POST', `/projects/${id}/linked-files`, admin, { path: 'part.tex', source: { kind: 'project_file', projectId: other, path: 'part.tex' } })
    assert.equal((await sync()).sync, 'current')
    assert.equal(await status(), 'current')
    assert.equal(await status(bob), 'unknown')
    await put(other, 'new')
    assert.equal(await status(), 'refresh')
    assert.equal((await read('part.tex'))!.toString(), 'original')
    assert.equal((await sync(bob)).sync, 'unavailable')
    assert.equal((await sync()).sync, 'updated')
    assert.equal((await read('part.tex'))!.toString(), 'new')
    await put(id, 'my edit')
    assert.equal(await status(), 'conflict')
    await put(other, 'another')
    const conflict = await sync()
    assert.equal(conflict.sync, 'conflict')
    assert.equal((await read('part.tex'))!.toString(), 'my edit')
    await put(id, 'more edits')
    const again = await replace(conflict.revision)
    assert.equal(again.sync, 'conflict')
    assert.equal((await replace(again.revision)).sync, 'updated')
    assert.equal((await read('part.tex'))!.toString(), 'another')
  })

  test('one sync batch checks each source project once, as the current user', async ctx => {
    const source = (await api('POST', '/projects', admin, { name: 'Batch source' })).json().id
    for (let i = 0; i < 3; i++) await api('PUT', `/projects/${source}/files/b${i}.tex`, admin, `batch ${i}`, 'text/plain')
    const paths = ['b0.tex', 'b1.tex', 'b2.tex']
    for (const p of paths) {
      assert.equal((await api('POST', `/projects/${id}/linked-files`, admin, {
        path: `batch/${p}`, source: { kind: 'project_file', projectId: source, path: p },
      })).statusCode, 201)
    }
    const requireAccess = ProjectService.prototype.requireAccess
    let sourceChecks = 0
    ctx.mock.method(ProjectService.prototype, 'requireAccess', function (this: ProjectService, projectId: string, ...rest: Parameters<ProjectService['requireAccess']> extends [string, ...infer R] ? R : never) {
      if (projectId === source) sourceChecks++
      return requireAccess.call(this, projectId, ...rest)
    })
    const synced = await api('POST', `/projects/${id}/linked-files/sync`, admin, { paths: paths.map(p => `batch/${p}`) })
    assert.equal(synced.statusCode, 200, synced.body)
    assert.deepEqual(synced.json().map((l: { sync: string }) => l.sync), ['current', 'current', 'current'])
    assert.equal(sourceChecks, 1)

    // A different person without source access is refused and cannot reuse
    // the admin's successful check.
    sourceChecks = 0
    const denied = await api('POST', `/projects/${id}/linked-files/sync`, bob, { paths: paths.map(p => `batch/${p}`) })
    assert.equal(denied.statusCode, 200, denied.body)
    assert.deepEqual(denied.json().map((l: { sync: string }) => l.sync), ['unavailable', 'unavailable', 'unavailable'])
    assert.equal(sourceChecks, 1)
  })

  test("another project's PDF: built, then copied", async () => {
    let suffix = ''
    // The fake compiler writes a PDF where the worker would.
    t.compiler.result = job => {
      const dir = path.join(t.outputsDir, job.projectId, job.buildId)
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, 'output.pdf'), `%PDF ${job.projectId}${suffix}`)
      return { buildId: job.buildId, status: 'success', outputFiles: ['output.pdf'], diagnostics: [], durationMs: 1 }
    }
    const res = await api('POST', `/projects/${id}/linked-files`, admin, { path: 'figures/other.pdf', source: { kind: 'project_output', projectId: other } })
    assert.equal(res.statusCode, 201, res.body)
    assert.equal((await read('figures/other.pdf'))!.toString(), `%PDF ${other}`)
    assert.ok(t.compiled.includes(other))

    suffix = ' second build'
    assert.equal((await api('POST', `/projects/${other}/compile`, admin, {})).statusCode, 200)
    const before = t.compiled.length
    const sync = await api('POST', `/projects/${id}/linked-files/sync`, admin, { paths: ['figures/other.pdf'] })
    assert.equal(sync.json()[0].sync, 'updated')
    assert.equal((await read('figures/other.pdf'))!.toString(), `%PDF ${other}${suffix}`)
    assert.equal(t.compiled.length, before, 'automatic checks never trigger compilation')

    t.compiler.result = job => ({ buildId: job.buildId, status: 'failure', outputFiles: ['output.log'], diagnostics: [], durationMs: 1 })
    const failed = await api('POST', `/projects/${id}/linked-files/refresh`, admin, { path: 'figures/other.pdf' })
    assert.equal(failed.statusCode, 400)
    assert.match(failed.json().error, /did not produce a PDF/)
  })

  test('viewers cannot add or refresh', async () => {
    const bobId = (await api('GET', '/auth/get-session', bob)).json().user.id
    assert.equal((await api('PATCH', `/projects/${id}/members/${bobId}`, admin, { role: 'viewer' })).statusCode, 204)
    const res = await api('POST', `/projects/${id}/linked-files`, bob, { path: 'x.csv', source: { kind: 'url', url: 'https://example.org/x' } })
    assert.equal(res.statusCode, 403)
    assert.equal((await api('POST', `/projects/${id}/linked-files/refresh`, bob, { path: 'a.png' })).statusCode, 403)
  })
})

describe('fetching linked URLs', () => {
  test('only public addresses count as public', () => {
    for (const a of ['127.0.0.1', '10.1.2.3', '172.20.0.5', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1']) {
      assert.equal(isPublicAddress(a), false, a)
    }
    for (const a of ['93.184.216.34', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) assert.equal(isPublicAddress(a), true, a)
    assert.equal(isPublicAddress('not-an-ip'), false)
  })

  test('local servers, other schemes and credentials are refused', async () => {
    const server = http.createServer((_req, res) => res.end('secret'))
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    try {
      await assert.rejects(fetchPublicUrl(`http://127.0.0.1:${port}/`), /private or local/)
      // A name that resolves to a local address is caught at the connection.
      await assert.rejects(fetchPublicUrl(`http://localhost:${port}/`), /private or local/)
      await assert.rejects(fetchPublicUrl(`http://[::1]:${port}/`), /private or local/)
      await assert.rejects(fetchPublicUrl('file:///etc/passwd'), /Only http and https/)
      await assert.rejects(fetchPublicUrl('https://user:pw@example.org/'), /user name or password/)
      await assert.rejects(fetchPublicUrl('nonsense'), /not a valid URL/)
    } finally {
      server.close()
    }
  })
})
