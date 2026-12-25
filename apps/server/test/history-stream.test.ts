import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { LocalProjectStore } from '../src/storage/local.ts'
import { SnapshotService, git, gitOk } from '../src/history/snapshots.ts'

function bytes(size: number, seed: number): Buffer {
  const b = Buffer.allocUnsafe(size)
  let s = seed >>> 0
  for (let i = 0; i < size; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    b[i] = s >>> 24
  }
  return b
}

function quotePath(p: string): string {
  return `"${p.replace(/[\\"]/g, c => `\\${c}`).replace(/\n/g, '\\n')}"`
}

async function referenceTree(store: LocalProjectStore, projectId: string, dir: string, order: string[]): Promise<string> {
  await gitOk(['init', '--quiet', '--bare', '--initial-branch=main', dir])
  const chunks: Buffer[] = [
    Buffer.from('commit refs/heads/main\ncommitter ColTex <coltex@localhost> 1 +0000\ndata 1\nx\ndeleteall\n'),
  ]
  for (const file of order) {
    const content = await store.readFile(projectId, file)
    chunks.push(Buffer.from(`M 100644 inline ${quotePath(file)}\ndata ${content.length}\n`), content, Buffer.from('\n'))
  }
  chunks.push(Buffer.from('done\n'))
  const res = await git(['fast-import', '--quiet', '--done'], { gitDir: dir, input: Buffer.concat(chunks) })
  assert.equal(res.code, 0, res.stderr)
  const id = (await gitOk(['rev-parse', 'main'], { gitDir: dir })).toString().trim()
  return (await gitOk(['rev-parse', `${id}^{tree}`], { gitDir: dir })).toString().trim()
}

test('streamed snapshots preserve paths, binary bytes, reuse blobs and match the buffered fast-import format', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-history-stream-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const store = new LocalProjectStore(path.join(root, 'projects'))
  const historyDir = path.join(root, 'history')
  const snapshots = new SnapshotService(historyDir, store)
  let reads = 0
  const readFile = store.readFile.bind(store)
  store.readFile = async (id, file) => {
    reads++
    return readFile(id, file)
  }

  const files = new Map<string, string | Buffer>([
    ['main.tex', 'Hello 中文\n'.repeat(5000)],
    ['dir with space/a "quote".tex', 'quoted path\n'],
    ['中文/笔记.tex', '特殊路径内容\n'],
    ['newline\nname.tex', 'newline path\n'],
    ['assets/noise.bin', bytes(2 * 1024 * 1024, 7)],
  ])
  const projectId = 'streamtest01'
  await store.createProject(projectId, files)

  const first = await snapshots.snapshot(projectId, { kind: 'initial', authors: ['u1'], message: 'Initial' })
  assert.equal(first.created, true)
  assert.equal(reads, files.size, 'initial snapshot reads every file exactly once')
  const listed = (await snapshots.listFiles(projectId, first.id)).map(f => f.path).sort()
  assert.deepEqual(listed, [...files.keys()].sort())
  assert.deepEqual(await snapshots.readFile(projectId, first.id, 'assets/noise.bin'), files.get('assets/noise.bin'))
  assert.equal((await snapshots.readFile(projectId, first.id, '中文/笔记.tex'))?.toString(), '特殊路径内容\n')
  assert.equal((await snapshots.readFile(projectId, first.id, 'newline\nname.tex'))?.toString(), 'newline path\n')

  const archive = await snapshots.archiveFiles(projectId, first.id)
  assert.equal(archive.length, files.size)
  for (const entry of archive) assert.deepEqual(await entry.read(), Buffer.from(files.get(entry.path)!))

  // The streamed commit has exactly the same tree hash as the old buffered input on the same files.
  const referenceDir = path.join(root, 'reference.git')
  const reference = await referenceTree(store, projectId, referenceDir, [...files.keys()].sort())
  const actual = (await gitOk(['rev-parse', `${first.id}^{tree}`], { gitDir: path.join(historyDir, `${projectId}.git`) })).toString().trim()
  assert.equal(actual, reference)

  // Unchanged snapshot reuses the index without reading files or creating a commit.
  reads = 0
  const unchanged = await snapshots.snapshot(projectId, { kind: 'edit', authors: ['u1'], message: 'No change' })
  assert.equal(unchanged.created, false)
  assert.equal(unchanged.id, first.id)
  assert.equal(reads, 0)

  // One changed file reads only that file and updates the reusable blob.
  const newNoise = bytes(2 * 1024 * 1024, 99)
  await store.writeFile(projectId, 'assets/noise.bin', newNoise)
  reads = 0
  const changed = await snapshots.snapshot(projectId, { kind: 'edit', authors: ['u2'], message: 'Edit' })
  assert.equal(changed.created, true)
  assert.equal(reads, 1)
  assert.deepEqual(await snapshots.readFile(projectId, changed.id, 'assets/noise.bin'), newNoise)
  assert.equal((await snapshots.readFile(projectId, changed.id, 'main.tex'))?.toString(), 'Hello 中文\n'.repeat(5000))
  assert.equal(await snapshots.readFile(projectId, first.id, 'assets/noise.bin')!.then(b => b?.equals(files.get('assets/noise.bin') as Buffer)), true)

  // Add, delete and rename in one snapshot.
  await store.writeFile(projectId, 'added/one.tex', 'new file\n')
  await store.deleteFile(projectId, 'dir with space/a "quote".tex')
  await store.move(projectId, '中文/笔记.tex', '中文/重命名.tex')
  reads = 0
  const batch = await snapshots.snapshot(projectId, { kind: 'edit', authors: ['u1'], message: 'Batch' })
  assert.equal(batch.created, true)
  assert.equal(reads, 2, 'reads the added file and the renamed path; unchanged files are reused' )
  const comparison = await snapshots.compare(projectId, changed.id, batch.id)
  const summary = comparison.map(c => `${c.status}:${c.path}:${c.from ?? ''}`).sort()
  assert.deepEqual(summary, [
    'added:added/one.tex:',
    'deleted:dir with space/a "quote".tex:',
    'renamed:中文/重命名.tex:中文/笔记.tex',
  ])
  assert.equal((await snapshots.readFile(projectId, batch.id, '中文/重命名.tex'))?.toString(), '特殊路径内容\n')
  assert.equal((await snapshots.readFile(projectId, batch.id, 'added/one.tex'))?.toString(), 'new file\n')
})

test('a failed streamed snapshot leaves the previous version intact and can be retried', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-history-fail-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const store = new LocalProjectStore(path.join(root, 'projects'))
  const snapshots = new SnapshotService(path.join(root, 'history'), store)
  const projectId = 'streamfail01'
  await store.createProject(projectId, new Map<string, string | Buffer>([
    ['a.bin', bytes(1024 * 1024, 1)],
    ['b.bin', bytes(1024 * 1024, 2)],
    ['c.bin', bytes(1024 * 1024, 3)],
  ]))

  const original = store.readFile.bind(store)
  let failAt = -1
  let calls = 0
  store.readFile = async (id, file) => {
    if (failAt > 0 && ++calls === failAt) throw new Error(`simulated read failure at ${file}`)
    return original(id, file)
  }
  // Initial snapshot failure must not create a head.
  failAt = 2
  await assert.rejects(() => snapshots.snapshot(projectId, { kind: 'initial', authors: ['u1'], message: 'Fail' }), /simulated read failure/)
  assert.equal(await snapshots.head(projectId), undefined)
  failAt = -1
  const first = await snapshots.snapshot(projectId, { kind: 'initial', authors: ['u1'], message: 'Initial' })
  assert.equal(first.created, true)

  // Change every file, then fail halfway through a new snapshot.
  for (const name of ['a.bin', 'b.bin', 'c.bin']) await store.writeFile(projectId, name, bytes(1024 * 1024, name.charCodeAt(0)))
  const repo = path.join(root, 'history', projectId + '.git')
  const pack = path.join(repo, 'objects', 'pack')
  const foreign = path.join(pack, 'tmp_pack_foreign')
  await fs.writeFile(foreign, 'other writer')
  const before = (await fs.readdir(repo, { recursive: true })).sort()
  failAt = 3
  for (let attempt = 0; attempt < 3; attempt++) {
    calls = 0
    await assert.rejects(() => snapshots.snapshot(projectId, { kind: 'edit', authors: ['u1'], message: 'Broken' }), /simulated read failure/)
    assert.equal(await snapshots.head(projectId), first.id, 'failed snapshot must not move the branch')
    assert.deepEqual((await fs.readdir(repo, { recursive: true })).sort(), before)
  }
  assert.equal(await fs.readFile(foreign, 'utf8'), 'other writer')
  assert.deepEqual(await snapshots.readFile(projectId, first.id, 'a.bin'), bytes(1024 * 1024, 1))
  failAt = -1
  const retry = await snapshots.snapshot(projectId, { kind: 'edit', authors: ['u1'], message: 'Retry' })
  assert.equal(retry.created, true)
  assert.deepEqual(await fs.readdir(pack), ['tmp_pack_foreign'])
  assert.ok(!(await fs.readdir(repo)).some(name => name.startsWith('import-')))
  assert.equal(await snapshots.readFile(projectId, retry.id, 'a.bin')!.then(b => b!.equals(bytes(1024 * 1024, 'a'.charCodeAt(0)))), true)
  const versions = (await snapshots.log(projectId, { limit: 10 })).versions
  assert.deepEqual(versions.map(v => v.message), ['Retry', 'Initial'])
})

test('a packed snapshot publishes all objects before a queued incremental snapshot', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-history-pack-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const store = new LocalProjectStore(path.join(root, 'projects'))
  const snapshots = new SnapshotService(path.join(root, 'history'), store)
  const id = 'streampack01'
  await store.createProject(id, new Map(Array.from({ length: 150 }, (_, i) => [i + '.tex', 'Test ' + i])))
  const [first, second] = await Promise.all([
    snapshots.snapshot(id, { kind: 'initial', authors: [], message: 'Packed' }),
    snapshots.snapshot(id, { kind: 'edit', authors: [], message: 'Same' }),
  ])
  assert.equal(first.created, true)
  assert.deepEqual(second, { id: first.id, created: false })
  await store.writeFile(id, '1.tex', 'New text')
  const next = await snapshots.snapshot(id, { kind: 'edit', authors: [], message: 'Changed' })
  assert.equal((await snapshots.readFile(id, next.id, '149.tex'))?.toString(), 'Test 149')
  assert.equal((await snapshots.readFile(id, next.id, '1.tex'))?.toString(), 'New text')
  const gitDir = path.join(root, 'history', id + '.git')
  await gitOk(['fsck', '--full', '--strict'], { gitDir })
  assert.ok(!(await fs.readdir(gitDir)).some(name => name.startsWith('import-')))
})
