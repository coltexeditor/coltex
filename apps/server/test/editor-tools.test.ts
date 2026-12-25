import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import type { CompileResult } from '@coltex/shared'
import { CompileCoalescer } from '../src/routes/compile.ts'
import { cookieFrom, createTestApp } from './helpers.ts'

type TestApp = Awaited<ReturnType<typeof createTestApp>>

const result = (buildId: string): CompileResult => ({ buildId, status: 'success', outputFiles: [], diagnostics: [], durationMs: 1 })

describe('compile coalescing', () => {
  test('requests made during a build share the next one', async () => {
    const builds = new CompileCoalescer()
    const started: string[] = []
    let finish!: () => void
    const first = builds.run('p', 'k', async () => {
      started.push('b1')
      await new Promise<void>(r => (finish = r))
      return result('b1')
    })
    await new Promise(r => setImmediate(r))
    assert.deepEqual(started, ['b1'])

    const start = (id: string) => async () => {
      started.push(id)
      return result(id)
    }
    const a = builds.run('p', 'k', start('b2'))
    const b = builds.run('p', 'k', start('b3'))
    // Different options never share a build; another project is independent.
    const clean = builds.run('p', 'clean', start('c1'))
    const other = builds.run('q', 'k', start('q1'))
    assert.equal((await other).buildId, 'q1')
    assert.deepEqual(started, ['b1', 'q1'])

    finish()
    assert.equal((await first).buildId, 'b1')
    assert.equal((await a).buildId, 'b2')
    assert.equal((await b).buildId, 'b2')
    assert.equal((await clean).buildId, 'c1')
    assert.deepEqual(started, ['b1', 'q1', 'b2', 'c1'])
  })

  test('a failed build does not block the next one', async () => {
    const builds = new CompileCoalescer()
    const failed = builds.run('p', 'k', async () => {
      throw new Error('boom')
    })
    await assert.rejects(failed, /boom/)
    assert.equal((await builds.run('p', 'k', async () => result('ok'))).buildId, 'ok')
  })
})

describe('compile options, sources, spelling', () => {
  let t: TestApp
  let admin = ''
  let bob = ''
  let id = ''

  before(async () => {
    t = await createTestApp()
    admin = cookieFrom(
      await t.app.inject({ method: 'POST', url: '/api/setup', payload: { name: 'Admin', email: 'admin@lab.test', password: 'Correct-horse-1' } }),
    )
    id = (await t.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie: admin }, payload: { name: 'P' } })).json().id
    const invite = (
      await t.app.inject({ method: 'POST', url: '/api/admin/invites', headers: { cookie: admin }, payload: { email: 'bob@lab.test' } })
    ).json()
    bob = cookieFrom(
      await t.app.inject({
        method: 'POST',
        url: `/api/invites/${invite.token}/accept`,
        payload: { name: 'Bob', email: 'bob@lab.test', password: 'Bob-password-1' },
      }),
    )
  })
  after(async () => {
    await t?.close()
  })

  test('compile options reach the compiler', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/projects/${id}/compile`,
      headers: { cookie: admin },
      payload: { draft: true, stopOnFirstError: true },
    })
    assert.equal(res.statusCode, 200)
    const job = t.compileJobs.at(-1)!
    assert.equal(job.draft, true)
    assert.equal(job.stopOnFirstError, true)
    assert.equal(job.clean, false)
    // Options left out take their defaults.
    assert.equal((await t.app.inject({ method: 'POST', url: `/api/projects/${id}/compile`, headers: { cookie: admin }, payload: {} })).statusCode, 200)
    assert.equal(t.compileJobs.at(-1)!.draft, false)
  })

  test('sources returns the .tex files only, and only to members', async () => {
    const put = (path: string, body: string) =>
      t.app.inject({ method: 'PUT', url: `/api/projects/${id}/files/${path}`, headers: { cookie: admin, 'content-type': 'text/plain' }, payload: body })
    await put('chapters/intro.tex', 'Hello world')
    await put('refs.bib', '@article{x,}')
    const res = await t.app.inject({ method: 'GET', url: `/api/projects/${id}/sources`, headers: { cookie: admin } })
    assert.equal(res.statusCode, 200)
    const paths = (res.json().files as { path: string; content: string }[]).map(f => f.path).sort()
    assert.deepEqual(paths, ['chapters/intro.tex', 'main.tex'])
    assert.equal((await t.app.inject({ method: 'GET', url: `/api/projects/${id}/sources`, headers: { cookie: bob } })).statusCode, 404)
  })

  test('a temporary compile target is scoped to its request and must be a project source', async ctx => {
    const compile = (rootFile?: string) => t.app.inject({
      method: 'POST', url: `/api/projects/${id}/compile`, headers: { cookie: admin }, payload: { rootFile },
    })
    const target = 'submission/root.tex'
    ctx.after(async () => {
      await t.app.inject({ method: 'DELETE', url: `/api/projects/${id}/files/${target}`, headers: { cookie: admin } })
    })
    await t.app.inject({
      method: 'PUT', url: `/api/projects/${id}/files/${target}`,
      headers: { cookie: admin, 'content-type': 'text/plain' }, payload: '\\documentclass{article}',
    })
    const result = await compile(target)
    assert.equal(result.statusCode, 200)
    assert.equal(result.json().rootFile, target)
    assert.equal(t.compileJobs.at(-1)!.rootFile, target)
    assert.equal((await compile()).json().rootFile, 'main.tex')
    const count = t.compileJobs.length
    assert.equal((await compile('missing.tex')).statusCode, 404)
    assert.equal((await compile('refs.bib')).statusCode, 400)
    assert.equal((await compile('../main.tex')).statusCode, 400)
    assert.equal(t.compileJobs.length, count)
  })

  test('metadata batches enforce access, paths and read budgets, and tolerate stale trees', async () => {
    const batch = (paths: string[], cookie = admin) =>
      t.app.inject({ method: 'POST', url: `/api/projects/${id}/sources/batch`, headers: { cookie }, payload: { paths } })
    const paths = ['chapters/intro.tex', 'missing.tex', 'refs.bib', 'refs.bib']
    assert.equal((await batch(paths, bob)).statusCode, 404)
    assert.equal((await batch(['../other.tex'])).statusCode, 400)
    assert.equal((await batch(['image.png'])).statusCode, 400)
    assert.equal((await batch(Array(33).fill('main.tex'))).statusCode, 400)
    assert.deepEqual((await batch(paths)).json().files, [
      { path: 'chapters/intro.tex', content: 'Hello world' }, { path: 'refs.bib', content: '@article{x,}' },
    ])
    const url = `/api/projects/${id}/files/big.bib`
    const res = await t.app.inject({ method: 'PUT', url, headers: { cookie: admin, 'content-type': 'text/plain' }, payload: 'x'.repeat(524289) })
    assert.equal(res.statusCode, 204)
    assert.deepEqual((await batch(['big.bib', 'refs.bib'])).json().files, [{ path: 'refs.bib', content: '@article{x,}' }])
    await t.app.inject({ method: 'DELETE', url, headers: { cookie: admin } })
  })

  test('mixed encoding sources never expose replacement characters or break bulk edits', async ctx => {
    const root = '/api/projects/' + id
    const headers = { cookie: admin }
    const bad = Buffer.from([0x61, 0xe9])
    const paths = ['valid.tex', 'latin.tex', 'latin.bib']
    ctx.after(async () => { for (const path of paths) await t.store.deleteFile(id, path) })
    for (const path of paths) await t.store.writeFile(id, path, path === 'valid.tex' ? 'a正文' : bad)
    for (const url of ['/sources/batch', '/sources?include=text', '/sources']) {
      const res = await t.app.inject({ url: root + url, headers, ...(url.endsWith('batch') ? { method: 'POST' as const, payload: { paths } } : {}) })
      assert.equal(res.statusCode, 200)
      assert.deepEqual(res.json().skippedEncoding, url === '/sources' ? ['latin.tex'] : ['latin.bib', 'latin.tex'])
      assert.ok(res.json().files.some((f: any) => f.content === 'a正文'))
      assert.ok(!res.json().files.some((f: any) => f.path.startsWith('latin.')))
    }
    const res = await t.app.inject({ method: 'POST', url: root + '/replace', headers,
      payload: { files: paths.map(path => ({ path, edits: [{ from: 0, to: 1, expected: 'a', insert: 'b' }] })) } })
    assert.deepEqual(res.json(), { replaced: 1, skipped: paths.slice(1) })
    await t.collab.flushProject(id)
    assert.equal((await t.store.readFile(id, paths[0]!)).toString(), 'b正文')
    for (const path of paths.slice(1)) assert.deepEqual(await t.store.readFile(id, path), bad)
  })

  test('sources can include every searchable text file', async () => {
    const res = await t.app.inject({ method: 'GET', url: `/api/projects/${id}/sources?include=text`, headers: { cookie: admin } })
    const paths = (res.json().files as { path: string }[]).map(f => f.path).sort()
    assert.deepEqual(paths, ['chapters/intro.tex', 'main.tex', 'refs.bib'])
  })

  test('source versions skip unchanged reads and reflect external, live and tree changes', async ctx => {
    const base = `/api/projects/${id}`
    const get = (query: string) => t.app.inject({ method: 'GET', url: `${base}/sources${query}`, headers: { cookie: admin } })
    const put = (path: string, body: string) =>
      t.app.inject({ method: 'PUT', url: `${base}/files/${path}`, headers: { cookie: admin, 'content-type': 'text/plain' }, payload: body })
    const del = (path: string) => t.app.inject({ method: 'DELETE', url: `${base}/files/${path}`, headers: { cookie: admin } })
    const created = ['cache-live.tex', 'cache-ext.tex', 'cache-file.tex']
    ctx.after(async () => {
      for (const path of [...created, 'cache-added.tex', 'cache-moved.tex']) await del(path)
    })
    assert.equal((await put('cache-live.tex', 'base\n')).statusCode, 204)
    assert.equal((await put('cache-ext.tex', 'external\n')).statusCode, 204)
    assert.equal((await put('cache-file.tex', 'one\n')).statusCode, 204)

    const first = await get('?include=text')
    assert.equal(first.statusCode, 200, first.body)
    const v0 = first.json().version as string
    assert.ok(v0)
    assert.ok((first.json().files as { path: string }[]).some(f => f.path === 'cache-file.tex'))

    // The same version returns no files and does not read storage.
    const origRead = t.store.readFile.bind(t.store)
    let reads = 0
    ;(t.store as { readFile: typeof t.store.readFile }).readFile = async (...args) => {
      reads++
      return origRead(...args)
    }
    try {
      const unchanged = await get(`?include=text&version=${encodeURIComponent(v0)}`)
      assert.deepEqual(unchanged.json(), { files: [], version: v0, notModified: true })
      assert.equal(reads, 0)
    } finally {
      ;(t.store as { readFile: typeof t.store.readFile }).readFile = origRead
    }

    // The tex variant has its own version.
    const tex = await get('?include=tex')
    assert.ok(tex.json().version)
    assert.notEqual(tex.json().version, v0)

    // A disk write outside collaboration (external modification) invalidates the corpus.
    await t.store.writeFile(id, 'cache-ext.tex', 'external changed\n')
    const external = await get(`?include=text&version=${encodeURIComponent(v0)}`)
    const v1 = external.json().version as string
    assert.notEqual(v1, v0)
    assert.equal(external.json().notModified, undefined)
    assert.match(external.json().files.find((f: { path: string }) => f.path === 'cache-ext.tex').content, /external changed/)

    // An edit in the live collaborative document is flushed and included.
    const liveDocId = (await t.app.inject({ method: 'GET', url: `${base}/docs/resolve?path=cache-live.tex`, headers: { cookie: admin } })).json().docId as string
    const adminId = (await t.app.inject({ method: 'GET', url: '/api/auth/get-session', headers: { cookie: admin } })).json().user.id as string
    await t.collab.editDoc(id, liveDocId, { userId: adminId, internal: true }, doc => {
      const ytext = doc.getText('content')
      ytext.delete(0, ytext.length)
      ytext.insert(0, 'live changed\n')
    })
    const live = await get(`?include=text&version=${encodeURIComponent(v1)}`)
    const v2 = live.json().version as string
    assert.notEqual(v2, v1)
    assert.equal(live.json().files.find((f: { path: string }) => f.path === 'cache-live.tex').content, 'live changed\n')

    // Adding, moving and deleting files each produce a new version.
    assert.equal((await put('cache-added.tex', 'added\n')).statusCode, 204)
    const added = await get(`?include=text&version=${encodeURIComponent(v2)}`)
    const v3 = added.json().version as string
    assert.notEqual(v3, v2)
    assert.ok(added.json().files.some((f: { path: string }) => f.path === 'cache-added.tex'))
    const moved = await t.app.inject({ method: 'POST', url: `${base}/move`, headers: { cookie: admin }, payload: { from: 'cache-added.tex', to: 'cache-moved.tex' } })
    assert.equal(moved.statusCode, 204)
    const afterMove = await get(`?include=text&version=${encodeURIComponent(v3)}`)
    const v4 = afterMove.json().version as string
    assert.notEqual(v4, v3)
    assert.ok(afterMove.json().files.some((f: { path: string }) => f.path === 'cache-moved.tex'))
    assert.ok(!afterMove.json().files.some((f: { path: string }) => f.path === 'cache-added.tex'))
    assert.equal((await del('cache-moved.tex')).statusCode, 204)
    const afterDelete = await get(`?include=text&version=${encodeURIComponent(v4)}`)
    assert.notEqual(afterDelete.json().version, v4)
    assert.ok(!afterDelete.json().files.some((f: { path: string }) => f.path === 'cache-moved.tex'))
  })

  test('without storage versions, search rereads sources and replacement checks the full text', async ctx => {
    const base = `/api/projects/${id}`
    const path = 'lookahead.tex'
    const headers = { cookie: admin }
    const listTree = t.store.listTree.bind(t.store)
    ctx.mock.method(t.store, 'listTree', async (projectId: string) => {
      const tree = await listTree(projectId)
      for (const file of tree.files) if (file.path === path) delete file.version
      return tree
    })
    const search = async () => {
      const res = await t.app.inject({ method: 'GET', url: `${base}/sources?include=text`, headers })
      assert.equal(res.statusCode, 200, res.body)
      assert.equal(res.json().version, undefined)
      const file = res.json().files.find((f: { path: string }) => f.path === path)
      assert.ok(file.revision)
      return file
    }
    const replace = async (revision: string) => {
      const edits = [{ from: 0, to: 3, expected: 'foo', insert: 'new' }]
      const payload = { files: [{ path, revision, edits }] }
      return (await t.app.inject({ method: 'POST', url: `${base}/replace`, headers, payload })).json()
    }
    await t.store.writeFile(id, path, 'foo cat')
    const first = await search()
    await t.store.writeFile(id, path, 'foo dog')
    // The slice still says "foo", but /foo(?= cat)/ no longer matches.
    assert.deepEqual(await replace(first.revision), { replaced: 0, skipped: [path] })
    const fresh = await search()
    assert.equal(fresh.content, 'foo dog')
    assert.deepEqual(await replace(fresh.revision), { replaced: 1, skipped: [] })
    assert.equal((await search()).content, 'new dog')
    await t.app.inject({ method: 'DELETE', url: `${base}/files/${path}`, headers })
  })

  test('project-wide replace edits checked ranges and skips files that changed', async () => {
    const put = (path: string, body: string) =>
      t.app.inject({ method: 'PUT', url: `/api/projects/${id}/files/${path}`, headers: { cookie: admin, 'content-type': 'text/plain' }, payload: body })
    const read = async (path: string) => (await t.app.inject({ method: 'GET', url: `/api/projects/${id}/files/${path}`, headers: { cookie: admin } })).body
    const replace = (payload: Record<string, unknown>, cookie = admin) =>
      t.app.inject({ method: 'POST', url: `/api/projects/${id}/replace`, headers: { cookie }, payload })
    await put('a.tex', 'colour and colour again')
    await put('b.tex', 'one colour')
    const res = await replace({
      files: [
        { path: 'a.tex', edits: [{ from: 0, to: 6, expected: 'colour', insert: 'color' }, { from: 11, to: 17, expected: 'colour', insert: 'color' }] },
        // Stale: b.tex doesn't have this text there any more.
        { path: 'b.tex', edits: [{ from: 0, to: 6, expected: 'colour', insert: 'color' }] },
        { path: 'missing.tex', edits: [{ from: 0, to: 1, expected: 'x', insert: 'y' }] },
      ],
    })
    assert.equal(res.statusCode, 200)
    assert.deepEqual(res.json(), { replaced: 2, skipped: ['b.tex', 'missing.tex'] })
    await t.collab.flushProject(id)
    assert.equal(await read('a.tex'), 'color and color again')
    assert.equal(await read('b.tex'), 'one colour')
    // Overlapping edits are refused as a whole.
    const overlap = await replace({
      files: [{ path: 'b.tex', edits: [{ from: 4, to: 10, expected: 'colour', insert: 'x' }, { from: 5, to: 7, expected: 'ol', insert: 'y' }] }],
    })
    assert.deepEqual(overlap.json(), { replaced: 0, skipped: ['b.tex'] })
    assert.equal((await replace({ files: [{ path: 'b.tex', edits: [{ from: 4, to: 10, expected: 'colour', insert: 'x' }] }] }, bob)).statusCode, 404)
  })

  test('the spell-check language is a project setting for editors', async () => {
    const get = async () => (await t.app.inject({ method: 'GET', url: `/api/projects/${id}`, headers: { cookie: admin } })).json().project
    assert.equal((await get()).spellCheckLanguage, 'en_US')
    const patch = (payload: Record<string, unknown>, cookie = admin) => t.app.inject({ method: 'PATCH', url: `/api/projects/${id}`, headers: { cookie }, payload })
    assert.equal((await patch({ spellCheckLanguage: 'de' })).statusCode, 200)
    assert.equal((await get()).spellCheckLanguage, 'de')
    assert.equal((await patch({ spellCheckLanguage: '' })).statusCode, 200)
    assert.equal((await get()).spellCheckLanguage, '')
    assert.equal((await patch({ spellCheckLanguage: 'xx_YY' })).statusCode, 400)
    assert.equal((await patch({ spellCheckLanguage: 'en_GB' }, bob)).statusCode, 404)
  })

  test('editors rename a project, trimmed', async () => {
    const patch = (payload: Record<string, unknown>, cookie = admin) => t.app.inject({ method: 'PATCH', url: `/api/projects/${id}`, headers: { cookie }, payload })
    const renamed = await patch({ name: '  Thesis draft  ' })
    assert.equal(renamed.statusCode, 200)
    assert.equal(renamed.json().name, 'Thesis draft')
    assert.equal((await patch({ name: '   ' })).statusCode, 400)
    assert.equal((await patch({ name: 'x'.repeat(201) })).statusCode, 400)
    assert.equal((await patch({ name: 'Not mine' }, bob)).statusCode, 404)
  })

  test('the language, theme and avatar colour are kept with each account', async () => {
    const prefs = (method: 'GET' | 'PUT', cookie: string, payload?: object) =>
      t.app.inject({ method, url: '/api/me/preferences', headers: { cookie }, ...(payload ? { payload } : {}) })
    assert.deepEqual((await prefs('GET', admin)).json(), { theme: null, locale: null, avatarHue: null })
    assert.deepEqual((await prefs('PUT', admin, { theme: 'plum' })).json(), { theme: 'plum', locale: null, avatarHue: null })
    // An explicit choice persists even when other preferences change.
    assert.deepEqual((await prefs('PUT', admin, { locale: 'zh-TW' })).json(), { theme: 'plum', locale: 'zh-TW', avatarHue: null })
    assert.deepEqual((await prefs('PUT', admin, { avatarHue: 145 })).json(), { theme: 'plum', locale: 'zh-TW', avatarHue: 145 })
    assert.deepEqual((await prefs('PUT', admin, { theme: 'forest' })).json(), { theme: 'forest', locale: 'zh-TW', avatarHue: 145 })
    assert.deepEqual((await prefs('GET', bob)).json(), { theme: null, locale: null, avatarHue: null })
    assert.equal((await prefs('PUT', admin, { locale: 'invalid' })).statusCode, 400)
    assert.equal((await prefs('GET', admin)).json().locale, 'zh-TW')
    assert.deepEqual((await prefs('PUT', admin, { locale: null })).json(), { theme: 'forest', locale: null, avatarHue: 145 })
    assert.equal((await t.app.inject({ method: 'PUT', url: '/api/me/preferences', payload: { locale: 'en' } })).statusCode, 401)
    assert.equal((await prefs('PUT', admin, { theme: 'sepia' })).statusCode, 400)
    assert.equal((await prefs('PUT', admin, { avatarHue: 360 })).statusCode, 400)
    assert.equal((await t.app.inject({ method: 'GET', url: '/api/me/preferences' })).statusCode, 401)

    // Everyone sees the colours people chose, to draw their avatars and cursors.
    const hues = async (cookie: string) => (await t.app.inject({ method: 'GET', url: '/api/users/avatar-hues', headers: { cookie } })).json()
    const adminId = (await t.app.inject({ method: 'GET', url: '/api/auth/get-session', headers: { cookie: admin } })).json().user.id
    assert.deepEqual(await hues(bob), { [adminId]: 145 })
    const photo = (pixels: string | null) => t.app.inject({ method: 'PUT', url: '/api/me/avatar', headers: { cookie: admin }, payload: { pixels } })
    assert.equal((await photo('invalid')).statusCode, 400)
    const avatar = await photo(Buffer.alloc(128 * 128 * 4, 255).toString('base64'))
    assert.equal(avatar.statusCode, 200)
    const url = '/api/users/' + adminId + '/avatars/' + avatar.json().photo
    assert.equal((await t.app.inject({ method: 'GET', url })).statusCode, 401)
    const read = () => t.app.inject({ method: 'GET', url, headers: { cookie: bob } })
    assert.equal((await read()).headers['content-type'], 'image/png')
    assert.equal((await photo(null)).statusCode, 200)
    assert.equal((await read()).statusCode, 404)
    assert.deepEqual(await hues(bob), { [adminId]: 145 })
    await prefs('PUT', admin, { avatarHue: null })
    assert.deepEqual(await hues(bob), {})
  })

  test('each user has their own dictionary', async () => {
    const dict = (method: 'GET' | 'POST' | 'DELETE', cookie: string, word?: string) =>
      t.app.inject({ method, url: '/api/me/dictionary', headers: { cookie }, ...(word === undefined ? {} : { payload: { word } }) })
    assert.deepEqual((await dict('GET', admin)).json(), { words: [] })
    assert.equal((await dict('POST', admin, 'Yjs')).statusCode, 204)
    assert.equal((await dict('POST', admin, 'Hocuspocus')).statusCode, 204)
    assert.equal((await dict('POST', admin, 'Yjs')).statusCode, 204) // already there: no error, no duplicate
    assert.equal((await dict('POST', admin, 'two words')).statusCode, 400)
    assert.deepEqual((await dict('GET', admin)).json(), { words: ['Hocuspocus', 'Yjs'] })
    assert.deepEqual((await dict('GET', bob)).json(), { words: [] })
    assert.equal((await dict('DELETE', admin, 'Yjs')).statusCode, 204)
    assert.deepEqual((await dict('GET', admin)).json(), { words: ['Hocuspocus'] })
    assert.equal((await t.app.inject({ method: 'GET', url: '/api/me/dictionary' })).statusCode, 401)

    // An imported list: new words added, known ones kept once, non-words skipped.
    const imported = await t.app.inject({
      method: 'POST',
      url: '/api/me/dictionary/import',
      headers: { cookie: admin },
      payload: { words: ['Hocuspocus', ' Zotero ', 'two words', '', 'BibLaTeX', 'BibLaTeX'] },
    })
    assert.deepEqual(imported.json(), { added: 2, skipped: 2 })
    assert.deepEqual((await dict('GET', admin)).json(), { words: ['BibLaTeX', 'Hocuspocus', 'Zotero'] })
    assert.equal((await t.app.inject({ method: 'DELETE', url: '/api/me/dictionary/all', headers: { cookie: admin } })).statusCode, 204)
    assert.deepEqual((await dict('GET', admin)).json(), { words: [] })
  })
})
