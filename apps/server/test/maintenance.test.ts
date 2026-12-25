import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { HocuspocusProvider } from '@hocuspocus/provider'
import * as Y from 'yjs'
import { cookieFrom, createTestApp } from './helpers.ts'

type TestApp = Awaited<ReturnType<typeof createTestApp>>

async function waitFor(check: () => boolean | Promise<boolean>, what: string, timeoutMs = 5000): Promise<void> {
  const start = Date.now()
  while (!(await check())) {
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${what}`)
    await new Promise(r => setTimeout(r, 25))
  }
}

describe('coordinated maintenance', () => {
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

  const phase = async () => (await t.app.inject({ url: '/api/maintenance' })).json().phase
  test('disconnecting the CLI during the warning cancels the scheduled freeze', async () => {
    const socketPath = path.join(t.dataDir, 'ctl')
    const control = await t.upgrade.listen(socketPath)
    const req = http.request({ socketPath, path: '/freeze', method: 'POST' })
    req.on('error', () => { /* Deliberately disconnect before the response. */ })
    try {
      req.end()
      await waitFor(() => t.upgrade.status.remainingMs !== undefined, 'countdown on the control socket')
      req.destroy()
      await waitFor(() => t.upgrade.phase === 'ready', 'cancelled freeze')
    } finally {
      req.destroy()
      control.close()
      if (t.upgrade.phase !== 'ready') await t.upgrade.command('cancel')
    }
  })

  test('a cancelled countdown leaves no late freeze or save confirmation', async () => {
    const pending = t.upgrade.command('freeze')
    const cancelled = assert.rejects(pending, { name: 'AbortError' })
    const status = (await t.app.inject({ url: '/api/maintenance' })).json()
    assert.equal(status.phase, 'preparing')
    assert.ok(status.remainingMs > 28000 && status.remainingMs <= 30000)
    await assert.rejects(t.upgrade.command('freeze'), /Unexpected/)
    await assert.rejects(t.upgrade.command('announce'), /Unexpected/)
    await t.upgrade.command('cancel')
    await cancelled
    assert.deepEqual(t.upgrade.status, { phase: 'ready' })
  })

  test('preparation permits edits, a missing confirmation aborts and resumes', async () => {
    const c = connect(ownerCookie, projectId + '/' + docId)
    await waitFor(() => c.provider.isSynced, 'initial sync')
    await t.upgrade.command('announce')
    assert.equal(await phase(), 'preparing')
    assert.ok(await readFile('main.tex'))
    await assert.rejects(t.upgrade.command('freeze', 200, 50), /Unconfirmed/)
    assert.equal(await phase(), 'ready')
    assert.equal((await t.app.inject({ method: 'POST', url: '/api/maintenance' })).statusCode, 404)
    c.provider.destroy()
  })

  test('waits for persistence of final text and fences HTTP and socket writes', async () => {
    const c = connect(ownerCookie, projectId + '/' + docId)
    const v = connect(viewerCookie, projectId + '/' + docId)
    await waitFor(() => c.provider.isSynced && v.provider.isSynced, 'initial sync')
    const original = c.text.toString()
    const messages: string[] = []
    c.provider.on('stateless', ({ payload }: { payload: string }) => messages.push(payload))
    const pending = t.upgrade.command('freeze', 8000, 350)
    await waitFor(() => messages.some(m => m.startsWith('coltex/countdown:')), 'countdown')
    assert.equal(await phase(), 'preparing')
    assert.ok(await readFile('main.tex'))
    await waitFor(() => messages.some(m => m.startsWith('coltex/pause:')), 'pause')
    assert.equal(t.upgrade.status.confirmed, undefined)
    const pause = messages.find(m => m.startsWith('coltex/pause:'))!
    c.text.insert(0, '% final\n')
    await waitFor(() => !c.provider.hasUnsyncedChanges, 'transport ack')
    c.provider.sendStateless('coltex/flush:1')
    await waitFor(() => messages.includes('coltex/saved:1'), 'save receipt')
    c.provider.sendStateless(pause.replace('pause:', 'paused:'))
    await pending
    assert.equal(await phase(), 'maintenance')
    await waitFor(() => messages.includes('coltex/confirmed'), 'confirmed after persistence')
    assert.equal(t.upgrade.status.confirmed, true)
    assert.equal((await t.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie: ownerCookie }, payload: { name: 'Extra' } })).statusCode, 503)
    for (const language of ['zh-CN', 'en']) {
      const headers = { accept: 'text/html', 'accept-language': language }
      const page = await t.app.inject({ url: '/?source=link', headers })
      assert.equal(page.statusCode, 503)
      assert.equal(page.headers['retry-after'], '3')
      assert.equal(page.headers['cache-control'], 'no-store')
      assert.match(String(page.headers['content-security-policy']), /script-src 'sha256-/)
      assert.ok(page.body.includes(language === 'en' ? 'System upgrade in progress' : '系统正在升级'))
      const api = await t.app.inject({ url: '/api/projects', headers })
      assert.equal(api.statusCode, 503)
      assert.equal(api.json().error, 'Upgrade in progress')
    }
    c.text.insert(0, 'blocked')
    await new Promise(resolve => setTimeout(resolve, 200))
    c.provider.destroy()
    v.provider.destroy()
    await t.upgrade.command('cancel')
    assert.equal(await readFile('main.tex'), '% final\n' + original)
  })
})
