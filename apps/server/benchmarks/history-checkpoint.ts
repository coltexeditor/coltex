// Offline benchmark of hot first-page reads after a long commit history.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { SnapshotService, gitOk } from '../src/history/snapshots.ts'
import { LocalProjectStore } from '../src/storage/local.ts'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-history-bench-'))
try {
  const dir = path.join(root, 'history')
  const store = new LocalProjectStore(path.join(root, 'projects'))
  const snapshots = new SnapshotService(dir, store)
  const id = 'historyben01'
  const gitDir = path.join(dir, id + '.git')
  await store.createProject(id, new Map([['main.tex', 'x'.repeat(117000)]]))
  const meta = { kind: 'edit', authors: ['writer'], message: 'Checkpoint' }
  await gitOk(['init', '--bare', '--quiet', '--initial-branch=main', gitDir])
  const commits = Array.from({ length: 1000 }, (_, i) =>
    `commit refs/heads/main\ncommitter Test <t@example.invalid> ${1700000000 + i} +0000\ndata 4\ntest\nM 100644 inline main.tex\ndata 4\n${String(i).padStart(4,'0')}\n`)
  await gitOk(['fast-import', '--quiet', '--done'], { gitDir, input: commits.join('') + 'done\n' })
  const first = await snapshots.snapshot(id, meta)
  const times: number[] = []
  for (let i = 0; i < 30; i++) {
    const start = performance.now()
    assert.equal((await snapshots.snapshot(id, meta)).created, false)
    const page = await snapshots.log(id, { limit: 5 })
    assert.equal(page.versions[0]?.id, first.id)
    assert.equal(page.more, true)
    times.push(performance.now() - start)
  }
  await store.writeFile(id, 'main.tex', 'y'.repeat(117000))
  const next = await snapshots.snapshot(id, meta)
  assert.ok(next.created)
  assert.equal((await snapshots.log(id, { limit: 5 })).versions[0]?.id, next.id)
  times.sort((a,b) => a-b)
  console.log(JSON.stringify({ versions: 1000, medianMs: times[15], p95Ms: times[28] }))
} finally { await fs.rm(root, { recursive: true, force: true }) }
