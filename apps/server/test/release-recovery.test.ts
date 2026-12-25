import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
import * as Y from 'yjs'
import { contentHash, SaveJournal } from '../src/collab/journal.ts'
import type { DocService } from '../src/collab/docs.ts'
import type { CollabServer } from '../src/collab/server.ts'
import type { ProjectStore } from '../src/storage/types.ts'
import { Maintenance } from '../src/maintenance.ts'
import { isPublicAddress } from '../src/projects/url-fetch.ts'
import { Changeset } from '../src/ai/changeset.ts'
import { searchFiles } from '../src/ai/tools.ts'

const project = 'aaaa22223333'
const id = 'abcde12345678901'
const pending = project + '-' + id + '.pending'

async function fixture(t: TestContext, original: Buffer) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'journal-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const doc = new Y.Doc()
  doc.getText('content').insert(0, 'saved')
  const state = Y.encodeStateAsUpdate(doc)
  doc.destroy()
  const result = { disk: original, saves: 0 }
  const docs = {
    get: async () => ({ projectId: project, path: 'main.tex' }),
    saveState: async () => { result.saves++ },
  } as unknown as DocService
  const store = {
    readFile: async () => result.disk,
    writeFile: async (_pid: string, _name: string, text: string) => { result.disk = Buffer.from(text) },
  } as unknown as ProjectStore
  const journal = new SaveJournal(dir)
  return { dir, state, result, journal, recover: () => journal.recover(docs, store) }
}

for (const legacy of [false, true]) {
  test('recovery preserves original non-UTF-8 bytes with ' + (legacy ? 'a lossy hash' : 'a raw hash'), async t => {
    const bytes = Buffer.from([0xff, 0x61])
    const f = await fixture(t, bytes)
    await f.journal.stage(project, id, contentHash(legacy ? bytes.toString() : bytes), f.state)
    await f.recover()
    await f.recover()
    const folders = await fs.readdir(f.dir)
    assert.equal(folders.length, 1)
    assert.match(folders[0]!, /^orphan-/)
    const folder = path.join(f.dir, folders[0]!)
    assert.deepEqual(await fs.readFile(path.join(folder, id + '.original')), bytes)
    if (legacy) assert.deepEqual((await fs.readFile(path.join(folder, pending))).subarray(32), Buffer.from(f.state))
    assert.deepEqual(f.result.disk, legacy ? bytes : Buffer.from('saved'))
    assert.equal(f.result.saves, legacy ? 0 : 1)
  })
}

test('storage failures defer batch expansion without exposing a partial project', async t => {
  const f = await fixture(t, Buffer.from('initial'))
  await f.journal.batch(project, [{ id, previous: contentHash('initial'), state: f.state }], async () => {}, () => {})
  for (const code of ['EROFS', 'ENOSPC', 'EDQUOT']) {
    const rename = t.mock.method(fs, 'rename', async () => { throw Object.assign(new Error(code), { code }) })
    await f.recover()
    rename.mock.restore()
    assert.throws(() => f.journal.checkProject(project), /storage recovery/)
    f.journal.checkProject('otherproject')
    assert.equal(f.result.saves, 0)
  }
  await f.recover()
  f.journal.checkProject(project)
  assert.equal(f.result.saves, 1)
  assert.equal(f.result.disk.toString(), 'saved')
  assert.deepEqual(await fs.readdir(f.dir), [])
})

test('an unrelated storage edit still stops replay and retains the journal', async t => {
  const f = await fixture(t, Buffer.from('external'))
  await f.journal.stage(project, id, contentHash('previous'), f.state)
  await assert.rejects(f.recover, /conflicts/)
  assert.equal(f.result.disk.toString(), 'external')
  assert.deepEqual(await fs.readdir(f.dir), [pending])
})

test('repair retries remain frozen even across a failed flush', async t => {
  const { dir } = await fixture(t, Buffer.alloc(0))
  const paused: boolean[] = []
  let fail = false
  const maintenance = new Maintenance({
    collab: { pauseEditing: () => () => true, notifyUpgrade() {} } as unknown as CollabServer,
    busy: () => false, pause: p => paused.push(p),
    flush: async () => { if (fail) throw new Error('blocked') },
  }, path.join(dir, 'marker'))
  await maintenance.command('freeze', 100, 0)
  fail = true
  await assert.rejects(maintenance.command('refreeze'), /blocked/)
  assert.deepEqual(maintenance.status, { phase: 'maintenance' })
  fail = false
  await maintenance.command('refreeze')
  assert.deepEqual(maintenance.status, { phase: 'maintenance', confirmed: true })
  assert.deepEqual(paused, [true, true, true])
})

test('linked files reject special IPv6 address forms and retain proxy support', () => {
  for (const addr of ['::ffff:0:127.0.0.1', '64:ff9b:1::127.0.0.1', '2002:7f00:0001::', '::7f00:1']) {
    assert.equal(isPublicAddress(addr), false, addr)
  }
  assert.ok(isPublicAddress('198.18.0.1'))
})

test('assistant search skips only bad encodings and still reports matches and skipped paths', async () => {
  const cs = new Changeset(project, {
    async readFile(_id: string, p: string) {
      if (p === 'io.tex') throw new Error('I/O failure')
      return p === 'legacy.bib' ? Buffer.from([0xe9]) : Buffer.from('needle')
    },
  } as unknown as ProjectStore)
  const read = (p: string) => cs.read(p)
  for (const regex of [false, true]) {
    const result = await searchFiles(['legacy.bib', 'main.tex'], read, { query: 'needle', regex })
    assert.match(result, /main.tex:1: needle/)
    assert.match(result, /Skipped 1 non-UTF-8 .*legacy.bib/)
    await assert.rejects(searchFiles(['io.tex'], read, { query: 'needle', regex }), /I\/O failure/)
  }
  await assert.rejects(read('legacy.bib'), /not UTF-8/)
})

test('regular expression search reports syntax errors and bounds worker input', async () => {
  const search = (query: string) => searchFiles(['main.tex'], async () => 'abc\nxyz', { query, regex: true })
  assert.equal(await search('^x'), 'main.tex:2: xyz')
  await assert.rejects(search('['), /Invalid regular expression/)
  await assert.rejects(search('x'.repeat(1025)), /too long/)
})
