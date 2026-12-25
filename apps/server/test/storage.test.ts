import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { ConflictError, NotFoundError, BadRequestError } from '../src/errors.ts'
import { LocalProjectStore } from '../src/storage/local.ts'
import { S3ProjectStore } from '../src/storage/s3.ts'
import { S3Client, type S3Config } from '../src/storage/s3-client.ts'
import type { ProjectStore } from '../src/storage/types.ts'
import { startFakeS3 } from './fake-s3.ts'

let n = 0
const newId = () => `storetest${Date.now().toString(36)}${n++}`

/** The behaviour every driver must share; routes rely on it. */
function contract(name: string, setup: () => Promise<{ store: ProjectStore; mirror: string; teardown: () => Promise<void> }>) {
  describe(name, () => {
    let store: ProjectStore
    let mirror: string
    let teardown: () => Promise<void>
    before(async () => ({ store, mirror, teardown } = await setup()))
    after(() => teardown())

    test('rejects conflicting entries without leaving a project or overwriting existing data', async () => {
      const id = newId()
      await assert.rejects(store.createProject(id, new Map([['clash', 'file'], ['clash/a.tex', 'child']])), ConflictError)
      await assert.rejects(store.createProject(id, new Map([['a.tex', 'one'], ['./a.tex', 'two']])), ConflictError)
      await assert.rejects(store.listTree(id), NotFoundError)
      await store.createProject(id, new Map([['main.tex', 'keep']]))
      await assert.rejects(store.createProject(id, new Map([['main.tex', 'overwrite']])), ConflictError)
      assert.equal((await store.readFile(id, 'main.tex')).toString(), 'keep')
      await store.deleteProject(id)
    })

    test('creates, lists and reads a project', async () => {
      const id = newId()
      await store.createProject(id, new Map<string, string | Buffer>([['main.tex', 'hello'], ['sec/a.tex', Buffer.from('A')], ['fig.png', Buffer.from([0, 1, 2])]]), ['empty'])
      const tree = await store.listTree(id)
      assert.deepEqual(tree.files.map(f => [f.path, f.size, f.binary]), [['fig.png', 3, true], ['main.tex', 5, false], ['sec/a.tex', 1, false]])
      assert.deepEqual(tree.folders, ['empty', 'sec'])
      assert.equal((await store.readFile(id, 'sec/a.tex')).toString(), 'A')
      await assert.rejects(store.readFile(id, 'nope.tex'), NotFoundError)
      await assert.rejects(store.readFile(id, 'sec'), BadRequestError)
      await store.checkFile(id, 'main.tex')
      await store.checkFile(id, 'fig.png')
      await assert.rejects(store.checkFile(id, 'nope.tex'), NotFoundError)
      await assert.rejects(store.checkFile(id, 'sec'), BadRequestError)
      await assert.rejects(store.checkFile(id, '../escape.tex'), BadRequestError)
      await store.writeFile(id, 'empty.tex', '')
      await store.checkFile(id, 'empty.tex')
      await store.deleteProject(id)
      await assert.rejects(store.listTree(id), NotFoundError)
    })

    test('handles names with spaces, CJK and URL characters', async () => {
      const id = newId()
      const names = ['图 1 & a+b.png', 'my file (1).tex', 'ä/100%=#?.tex', "it's~*!.bib"]
      await store.createProject(id, new Map(names.map(p => [p, p])))
      assert.deepEqual((await store.listTree(id)).files.map(f => f.path).sort(), [...names].sort())
      for (const p of names) assert.equal((await store.readFile(id, p)).toString(), p)
      await store.move(id, 'ä', 'ö ü')
      assert.equal((await store.readFile(id, 'ö ü/100%=#?.tex')).toString(), 'ä/100%=#?.tex')
      await store.deleteProject(id)
    })

    test('an empty project still exists', async () => {
      const id = newId()
      await store.createProject(id, new Map())
      assert.deepEqual(await store.listTree(id), { files: [], folders: [] })
      await store.deleteProject(id)
    })

    test('lists many nested files in sorted order with unique versions', async () => {
      const id = newId()
      const files = new Map<string, string>()
      for (let i = 0; i < 120; i++) files.set(`d${i % 7}/sub${i % 3}/f${String(i).padStart(3, '0')}.tex`, `file ${i}`)
      await store.createProject(id, files, ['empty/a', 'empty/b'])
      const tree = await store.listTree(id)
      assert.equal(tree.files.length, 120)
      assert.deepEqual(tree.files.map(f => f.path), [...files.keys()].sort((a, b) => a.localeCompare(b)))
      assert.ok(tree.files.every(f => f.size > 0 && !f.binary && f.version))
      assert.deepEqual(tree.folders, [...new Set([...tree.folders])].sort(), 'folders are unique and sorted')
      assert.ok(tree.folders.includes('empty/a') && tree.folders.includes('empty/b'))
      await store.deleteProject(id)
    })

    test('a rewrite of the same size still shows in the listing', async () => {
      // Snapshots and the editor skip files whose listing entry is unchanged.
      const id = newId()
      await store.createProject(id, new Map([['main.tex', 'five']]))
      const entry = async () => {
        const f = (await store.listTree(id)).files[0]!
        return [f.size, f.modifiedAt, f.version]
      }
      const first = await entry()
      await store.writeFile(id, 'main.tex', 'FIVE')
      assert.notDeepEqual(await entry(), first)
      await store.deleteProject(id)
    })

    test('writes files, with createOnly and clashes', async () => {
      const id = newId()
      await store.createProject(id, new Map([['main.tex', 'v1']]))
      await store.writeFile(id, 'main.tex', 'v2')
      assert.equal((await store.readFile(id, 'main.tex')).toString(), 'v2')
      await assert.rejects(store.writeFile(id, 'main.tex', 'x', { createOnly: true }), ConflictError)
      await store.writeFile(id, 'deep/er/new.tex', 'n', { createOnly: true })
      assert.deepEqual((await store.listTree(id)).folders, ['deep', 'deep/er'])
      await assert.rejects(store.writeFile(id, 'deep', 'x'), ConflictError)
      await assert.rejects(store.writeFile(id, 'main.tex/inner.tex', 'x'), ConflictError)
      await store.deleteProject(id)
    })

    test('deleting the last file keeps its folder', async () => {
      const id = newId()
      await store.createProject(id, new Map([['a/b/only.tex', 'x']]))
      await store.deleteFile(id, 'a/b/only.tex')
      await store.deleteFile(id, 'a/b/missing.tex') // no error, like rm -f
      assert.deepEqual(await store.listTree(id), { files: [], folders: ['a', 'a/b'] })
      await assert.rejects(store.deleteFile(id, 'a'), BadRequestError)
      await store.deleteProject(id)
    })

    test('creates and deletes folders', async () => {
      const id = newId()
      await store.createProject(id, new Map([['main.tex', 'x'], ['figs/a.png', 'a'], ['figs/sub/b.png', 'b']]))
      await store.createFolder(id, 'new/inner')
      await assert.rejects(store.createFolder(id, 'figs'), ConflictError)
      await assert.rejects(store.createFolder(id, 'main.tex'), ConflictError)
      await assert.rejects(store.createFolder(id, 'main.tex/x'), ConflictError)
      await store.deleteFolder(id, 'figs')
      await assert.rejects(store.deleteFolder(id, 'figs'), NotFoundError)
      await assert.rejects(store.deleteFolder(id, 'main.tex'), BadRequestError)
      assert.deepEqual(await store.listTree(id).then(t => [t.files.map(f => f.path), t.folders]), [['main.tex'], ['new', 'new/inner']])
      await store.deleteProject(id)
    })

    test('moves files and folders without overwriting', async () => {
      const id = newId()
      await store.createProject(id, new Map([['main.tex', 'm'], ['ch/one.tex', '1'], ['ch/sub/two.tex', '2'], ['other.tex', 'o']]), ['ch/empty'])
      await store.move(id, 'other.tex', 'renamed/other.tex')
      await assert.rejects(store.move(id, 'main.tex', 'renamed/other.tex'), ConflictError)
      await assert.rejects(store.move(id, 'ch', 'ch/sub/x'), BadRequestError)
      await assert.rejects(store.move(id, 'missing', 'x'), NotFoundError)
      await store.move(id, 'ch', 'chapters')
      const tree = await store.listTree(id)
      assert.deepEqual(tree.files.map(f => f.path), ['chapters/one.tex', 'chapters/sub/two.tex', 'main.tex', 'renamed/other.tex'])
      assert.deepEqual(tree.folders, ['chapters', 'chapters/empty', 'chapters/sub', 'renamed'])
      assert.equal((await store.readFile(id, 'chapters/sub/two.tex')).toString(), '2')
      await store.deleteProject(id)
    })

    test('source files and folders exchange names without stale mirrors', async () => {
      const id = newId()
      await store.createProject(id, new Map([['foo', 'a']]))
      await store.syncForCompile(id)
      await store.deleteFile(id, 'foo')
      await store.writeFile(id, 'foo/bar.tex', 'b')
      await store.syncForCompile(id)
      assert.equal(await fs.readFile(path.join(mirror, id, 'foo/bar.tex'), 'utf8'), 'b')
      await store.deleteFolder(id, 'foo')
      await store.writeFile(id, 'foo', 'c')
      await store.syncForCompile(id)
      assert.equal(await fs.readFile(path.join(mirror, id, 'foo'), 'utf8'), 'c')
      await store.deleteProject(id)
    })

    test('nested empty directories can become a file and back across repeated syncs', async () => {
      const id = newId()
      const dest = path.join(mirror, id, 'item')
      await store.createProject(id, new Map([['main.tex', 'x']]), ['item/a/b', 'item/c'])
      await store.syncForCompile(id)
      assert.ok((await fs.stat(path.join(dest, 'a/b'))).isDirectory())
      for (const legacy of [false, true]) {
        if (legacy && store instanceof S3ProjectStore) {
          const file = path.join(mirror, '..', 'manifests', id + '.json')
          const entries = Object.entries(JSON.parse(await fs.readFile(file, 'utf8')))
          await fs.writeFile(file, JSON.stringify(Object.fromEntries(entries.filter(([k]) => !k.endsWith('/')))))
          await fs.writeFile(path.join(dest, 'untracked'), 'keep')
        }
        await store.deleteFolder(id, 'item')
        await store.writeFile(id, 'item', 'file')
        await store.syncForCompile(id)
        await store.syncForCompile(id)
        assert.equal(await fs.readFile(dest, 'utf8'), 'file')
        if (legacy && store instanceof S3ProjectStore) {
          const old = (await fs.readdir(mirror)).find(p => p.startsWith('.invalid-' + id + '-'))!
          assert.equal(await fs.readFile(path.join(mirror, old, 'files/untracked'), 'utf8'), 'keep')
        }
        await store.deleteFile(id, 'item')
        await store.createFolder(id, 'item/a/b')
        await store.syncForCompile(id)
        assert.ok((await fs.stat(path.join(dest, 'a/b'))).isDirectory())
      }
      await store.deleteProject(id)
    })

    test('keeps the compiler’s copy in step', async () => {
      const id = newId()
      await store.createProject(id, new Map([['main.tex', 'v1'], ['old.tex', 'o'], ['d/x.tex', 'x']]))
      // Something the driver didn't write must survive.
      await fs.mkdir(path.join(mirror, id), { recursive: true })
      await fs.writeFile(path.join(mirror, id, 'stray.txt'), 'keep')
      await store.syncForCompile(id)
      await store.writeFile(id, 'main.tex', 'v2')
      await store.deleteFile(id, 'old.tex')
      await store.deleteFolder(id, 'd')
      await store.syncForCompile(id)
      const read = (p: string) => fs.readFile(path.join(mirror, id, p), 'utf8').catch(() => null)
      assert.equal(await read('main.tex'), 'v2')
      assert.equal(await read('old.tex'), null)
      assert.equal(await read('d/x.tex'), null)
      if (store instanceof S3ProjectStore) {
        assert.equal(await read('stray.txt'), null)
        const old = (await fs.readdir(mirror)).find(p => p.startsWith('.invalid-' + id + '-'))!
        assert.equal(await fs.readFile(path.join(mirror, old, 'files', 'stray.txt'), 'utf8'), 'keep')
      } else assert.equal(await read('stray.txt'), 'keep')
      await store.deleteProject(id)
    })
  })
}

test('local checkFile preserves read permission errors', async () => {
  if (process.getuid?.() === 0) return
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-store-perm-'))
  const store = new LocalProjectStore(root)
  try {
    const id = newId()
    await store.createProject(id, new Map([['secret.tex', 'hidden']]))
    const file = path.join(root, id, 'secret.tex')
    await fs.chmod(file, 0o000)
    await assert.rejects(store.checkFile(id, 'secret.tex'), (err: NodeJS.ErrnoException) => err.code === 'EACCES')
    await assert.rejects(store.readFile(id, 'secret.tex'), (err: NodeJS.ErrnoException) => err.code === 'EACCES')
    await fs.chmod(file, 0o644)
    await store.checkFile(id, 'secret.tex')
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('local createProject respects case and Unicode aliases on the actual filesystem', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-store-alias-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const store = new LocalProjectStore(root)
  for (const [a, b] of [['Chapter.tex', 'chapter.tex'], ['é.tex', 'e\u0301.tex']] as const) {
    const id = newId()
    await fs.writeFile(path.join(root, a), 'probe')
    const aliases = await fs.stat(path.join(root, b)).then(() => true, () => false)
    const files = new Map([[a, 'A'.repeat(100000)], [b, 'B']])
    if (aliases) {
      await assert.rejects(store.createProject(id, files), ConflictError)
      await assert.rejects(store.listTree(id), NotFoundError)
    } else {
      await store.createProject(id, files)
      for (const [p, text] of files) assert.equal((await store.readFile(id, p)).toString(), text)
    }
  }
})

test('local createProject waits for failed workers and removes partial files', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-store-fail-'))
  const store = new LocalProjectStore(root)
  try {
    const id = newId()
    const files = new Map([['x'.repeat(300), 'too long']])
    for (let i = 0; i < 50; i++) files.set(`${i}.tex`, 'y'.repeat(25000))
    await assert.rejects(store.createProject(id, files), { code: 'ENAMETOOLONG' })
    await assert.rejects(store.listTree(id), NotFoundError)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

contract('local store', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-store-'))
  return { store: new LocalProjectStore(root), mirror: root, teardown: () => fs.rm(root, { recursive: true, force: true }) }
})

async function s3Store(cfg: S3Config, prefix: string) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-s3mirror-'))
  const client = new S3Client(cfg)
  await client.checkBucket()
  const store = new S3ProjectStore({ client, prefix, mirrorDir: path.join(root, 'projects'), manifestDir: path.join(root, 'manifests') })
  return { store, mirror: path.join(root, 'projects'), root, client }
}

test('damaged S3 inventory rebuilds the mirror without retaining obsolete sources', async t => {
  const fake = await startFakeS3()
  t.after(() => fake.close())
  const { store, root, mirror } = await s3Store(
    { endpoint: fake.endpoint, region: 'us-east-1', bucket: 'test', accessKeyId: 'k', secretAccessKey: 's', pathStyle: true },
    'coltex',
  )
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const id = newId()
  await store.createProject(id, new Map([['main.tex', 'good'], ['obsolete.tex', 'old']]))
  await store.syncForCompile(id)
  await store.deleteFile(id, 'obsolete.tex')
  const inventory = path.join(root, 'manifests', id + '.json')
  for (const broken of [undefined, '{"incomplete', 'null', '[]', '{"file":42}']) {
    await fs.writeFile(path.join(mirror, id, 'obsolete.tex'), 'stale')
    if (broken === undefined) await fs.unlink(inventory)
    else await fs.writeFile(inventory, broken)
    await store.syncForCompile(id)
    await store.syncForCompile(id)
    assert.deepEqual(await fs.readdir(path.join(mirror, id)), ['main.tex'])
    assert.equal(await fs.readFile(path.join(mirror, id, 'main.tex'), 'utf8'), 'good')
    assert.deepEqual(Object.keys(JSON.parse(await fs.readFile(inventory, 'utf8'))), ['main.tex'])
  }
})

test('S3 creation drains pending puts and removes partial objects after a write error', async t => {
  const fake = await startFakeS3()
  t.after(() => fake.close())
  const { store, root, client } = await s3Store(
    { endpoint: fake.endpoint, region: 'us-east-1', bucket: 'test', accessKeyId: 'k', secretAccessKey: 's', pathStyle: true },
    'coltex',
  )
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const put = client.put.bind(client)
  let started = 0
  let finished = 0
  t.mock.method(client, 'put', async (key: string, data: string | Buffer) => {
    if (key.endsWith('.tex')) {
      started++
      if (key.endsWith('/0.tex')) throw new Error('write failed')
      await put(key, data)
      finished++
    } else await put(key, data)
  })
  const files = new Map(Array.from({ length: 50 }, (_, i) => [`${i}.tex`, 'text']))
  await assert.rejects(store.createProject(newId(), files, ['empty']), /write failed/)
  assert.ok(started > 1 && started <= 8)
  assert.equal(finished, started - 1)
  assert.equal(fake.objects.size, 0)
})

contract('S3 store (fake server)', async () => {
  const fake = await startFakeS3()
  const { store, mirror, root } = await s3Store(
    { endpoint: fake.endpoint, region: 'us-east-1', bucket: 'test', accessKeyId: 'k', secretAccessKey: 's', pathStyle: true },
    'coltex',
  )
  return {
    store,
    mirror,
    teardown: async () => {
      await fake.close()
      assert.deepEqual([...fake.objects.keys()], [], 'every test deletes its project')
      await fs.rm(root, { recursive: true, force: true })
    },
  }
})

// A real service: S3_TEST_ENDPOINT=http://localhost:8333 S3_TEST_BUCKET=… S3_TEST_ACCESS_KEY_ID=… S3_TEST_SECRET_ACCESS_KEY=…
if (process.env.S3_TEST_ENDPOINT) {
  contract(`S3 store (${process.env.S3_TEST_ENDPOINT})`, async () => {
    const { store, mirror, root } = await s3Store(
      {
        endpoint: process.env.S3_TEST_ENDPOINT!,
        region: process.env.S3_TEST_REGION ?? 'us-east-1',
        bucket: process.env.S3_TEST_BUCKET ?? 'coltex-test',
        accessKeyId: process.env.S3_TEST_ACCESS_KEY_ID ?? '',
        secretAccessKey: process.env.S3_TEST_SECRET_ACCESS_KEY ?? '',
        pathStyle: process.env.S3_TEST_PATH_STYLE !== 'false',
      },
      `test-${Date.now().toString(36)}`,
    )
    return { store, mirror, teardown: () => fs.rm(root, { recursive: true, force: true }) }
  })
}

test('an interrupted S3 folder copy drains and preserves the source for retry', async t => {
  const fake = await startFakeS3()
  t.after(() => fake.close())
  const { store, client, root } = await s3Store(
    { endpoint: fake.endpoint, region: 'us-east-1', bucket: 'test', accessKeyId: 'k', secretAccessKey: 's', pathStyle: true },
    'coltex',
  )
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const id = newId()
  await store.createProject(id, new Map([['old/a.tex', 'A'], ['old/b.tex', 'B']]))
  const copy = client.copy.bind(client)
  const hook = t.mock.method(client, 'copy', async (src: string, dest: string) => {
    if (src.endsWith('b.tex')) throw new Error('interrupted')
    await copy(src, dest)
  })
  await assert.rejects(store.move(id, 'old', 'new'), /interrupted/)
  hook.mock.restore()
  await store.move(id, 'old', 'new')
  assert.equal((await store.readFile(id, 'new/a.tex')).toString(), 'A')
  assert.equal((await store.readFile(id, 'new/b.tex')).toString(), 'B')
})

test('an absent object version cannot prove cache validity', async t => {
  const fake = await startFakeS3()
  t.after(() => fake.close())
  const { store, client, root, mirror } = await s3Store(
    { endpoint: fake.endpoint, region: 'us-east-1', bucket: 'test', accessKeyId: 'k', secretAccessKey: 's', pathStyle: true },
    'coltex',
  )
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const list = client.list.bind(client)
  t.mock.method(client, 'list', async (...args: Parameters<typeof list>) =>
    (await list(...args)).map(row => ({ ...row, etag: '' })))
  const id = newId()
  await store.createProject(id, new Map([['main.tex', 'old']]))
  await store.syncForCompile(id)
  await store.writeFile(id, 'main.tex', 'new')
  await store.syncForCompile(id)
  assert.equal(await fs.readFile(path.join(mirror, id, 'main.tex'), 'utf8'), 'new')
})

test('S3 rollback keeps independently changed objects and continues after one failed check', async t => {
  const fake = await startFakeS3()
  t.after(() => fake.close())
  const { store, client, root } = await s3Store(
    { endpoint: fake.endpoint, region: 'us-east-1', bucket: 'test', accessKeyId: 'k', secretAccessKey: 's', pathStyle: true },
    'coltex',
  )
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const id = newId()
  await store.createProject(id, new Map([['old/a', 'A'], ['old/b', 'B'], ['old/c', 'C']]))
  const list = client.list.bind(client)
  let copied = false
  t.mock.method(client, 'list', async (prefix: string) => {
    const rows = await list(prefix)
    if (prefix.endsWith('/new/') && rows.length) {
      copied = true
      throw new Error('copy verification failed')
    }
    return rows
  })
  const head = client.head.bind(client)
  let checked = 0
  t.mock.method(client, 'head', async (key: string) => {
    if (copied && key.includes('/new/')) {
      if (++checked === 1) throw new Error('unavailable')
      if (checked === 2) return { size: 1, etag: 'changed' }
    }
    return head(key)
  })
  const get = t.mock.method(client, 'get')
  const del = t.mock.method(client, 'delete')
  await assert.rejects(store.move(id, 'old', 'new'), /copy verification failed/)
  assert.equal(checked, 3)
  assert.equal(get.mock.callCount(), 0)
  assert.equal(del.mock.callCount(), 1)
})
