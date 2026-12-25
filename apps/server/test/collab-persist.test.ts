import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import path from 'node:path'
import fs from 'node:fs/promises'
import { SaveJournal, contentHash } from '../src/collab/journal.ts'
import { DocService } from '../src/collab/docs.ts'
import { TEXT_KEY, commentsMap, relPos } from '@coltex/review'
import { cookieFrom, createTestApp } from './helpers.ts'

type TestApp = Awaited<ReturnType<typeof createTestApp>>

describe('collaboration persistence', () => {
  let t: TestApp
  let cookie = ''
  let ownerId = ''

  before(async () => {
    t = await createTestApp()
    const setup = await t.app.inject({ method: 'POST', url: '/api/setup', payload: { name: 'Owner', email: 'owner@lab.test', password: 'Correct-horse-1' } })
    cookie = cookieFrom(setup)
    ownerId = (await t.app.inject({ method: 'GET', url: '/api/auth/get-session', headers: { cookie } })).json().user.id
  })
  after(async () => {
    await t?.close()
  })

  async function openProject(name: string, initial: string) {
    const id = (await t.app.inject({ method: 'POST', url: '/api/projects', headers: { cookie }, payload: { name } })).json().id as string
    await t.store.writeFile(id, 'main.tex', initial)
    const docId = await t.collab.resolveDoc(id, 'main.tex')
    const connection = await (t.collab as unknown as { hocuspocus: { openDirectConnection(name: string): Promise<{ document: import('yjs').Doc; disconnect(): Promise<void> }> } }).hocuspocus.openDirectConnection(`${id}/${docId}`)
    await t.collab.flushProject(id)
    return { id, docId, connection, doc: connection.document }
  }

  function instrument() {
    const docs = (t.collab as unknown as { opts: { docs: { get(id: string): Promise<unknown>; saveState(id: string, state: Uint8Array): Promise<void> } } }).opts.docs
    const origRead = t.store.readFile.bind(t.store)
    const origWrite = t.store.writeFile.bind(t.store)
    const origVersion = t.store.fileVersion?.bind(t.store)
    const origGet = docs.get.bind(docs)
    const origSave = docs.saveState.bind(docs)
    const counts = { reads: 0, readBytes: 0, writes: 0, writeBytes: 0, versions: 0, stateGets: 0, stateSaves: 0 }
    ;(t.store as { readFile: typeof t.store.readFile }).readFile = async (...args) => {
      const data = await origRead(...args)
      counts.reads++
      counts.readBytes += data.length
      return data
    }
    ;(t.store as { writeFile: typeof t.store.writeFile }).writeFile = async (...args) => {
      counts.writes++
      counts.writeBytes += Buffer.byteLength(args[2])
      return origWrite(...args)
    }
    if (origVersion) {
      ;(t.store as { fileVersion: NonNullable<typeof t.store.fileVersion> }).fileVersion = async (...args) => {
        counts.versions++
        return origVersion(...args)
      }
    }
    ;(docs as { get: typeof docs.get }).get = async id => {
      counts.stateGets++
      return origGet(id)
    }
    ;(docs as { saveState: typeof docs.saveState }).saveState = async (id, state) => {
      counts.stateSaves++
      return origSave(id, state)
    }
    const reset = () => { for (const k of Object.keys(counts)) (counts as Record<string, number>)[k] = 0 }
    const restore = () => {
      ;(t.store as { readFile: typeof t.store.readFile }).readFile = origRead
      ;(t.store as { writeFile: typeof t.store.writeFile }).writeFile = origWrite
      if (origVersion) (t.store as { fileVersion: NonNullable<typeof t.store.fileVersion> }).fileVersion = origVersion
      ;(docs as { get: typeof docs.get }).get = origGet
      ;(docs as { saveState: typeof docs.saveState }).saveState = origSave
    }
    return { counts, reset, restore }
  }

  test('redo restores the original item ids on either side of the file write', async () => {
    for (const written of [false, true]) for (const committed of [false, true]) {
      const original = 'initial text'
      const { id, docId, doc, connection } = await openProject('Interrupted save', original)
      const client = new Y.Doc()
      Y.applyUpdate(client, Y.encodeStateAsUpdate(doc))
      await connection.disconnect()
      client.getText(TEXT_KEY).insert(0, 'new ')
      const journal = new SaveJournal(path.join(t.dataDir, 'pending-saves'))
      const docs = new DocService(t.db)
      await journal.stage(id, docId, contentHash(original), Y.encodeStateAsUpdate(client))
      if (committed) await docs.saveState(docId, Y.encodeStateAsUpdate(client))
      if (written) await t.store.writeFile(id, 'main.tex', 'new ' + original)
      await journal.recover(docs, t.store)
      await journal.recover(docs, t.store)
      const restarted = new Y.Doc()
      Y.applyUpdate(restarted, (await docs.get(docId))!.state!)
      assert.equal(restarted.getText(TEXT_KEY).toString(), 'new ' + original)
      Y.applyUpdate(restarted, Y.encodeStateAsUpdate(client))
      assert.equal(restarted.getText(TEXT_KEY).toString(), 'new ' + original)
      assert.equal((await t.store.readFile(id, 'main.tex')).toString(), 'new ' + original)
      client.destroy()
      restarted.destroy()
    }
  })

  test('an interrupted review batch recovers all or none of its files', async () => {
    const { id, docId, connection } = await openProject('Review batch', 'a')
    await connection.disconnect()
    await t.store.writeFile(id, 'two.tex', 'b')
    const other = await t.collab.resolveDoc(id, 'two.tex')
    const dir = path.join(t.dataDir, 'pending-saves')
    const docs = new DocService(t.db)
    const journal = new SaveJournal(dir)
    const entries = [docId, other].map((key, i) => {
      const doc = new Y.Doc()
      doc.getText(TEXT_KEY).insert(0, i ? 'B' : 'A')
      return { id: key, previous: contentHash(i ? 'b' : 'a'), state: Y.encodeStateAsUpdate(doc) }
    })
    await assert.rejects(journal.batch(id, entries, async () => { throw new Error('conflict') }, assert.fail), /conflict/)
    await new SaveJournal(dir).recover(docs, t.store)
    assert.equal((await t.store.readFile(id, 'main.tex')).toString(), 'a')
    assert.equal((await t.store.readFile(id, 'two.tex')).toString(), 'b')
    await journal.batch(id, entries, async () => {}, () => {})
    await t.store.writeFile(id, 'main.tex', 'A')
    for (let n = 0; n < 2; n++) await new SaveJournal(dir).recover(docs, t.store)
    assert.equal((await t.store.readFile(id, 'main.tex')).toString(), 'A')
    assert.equal((await t.store.readFile(id, 'two.tex')).toString(), 'B')
    for (const entry of entries) assert.deepEqual(Buffer.from((await docs.get(entry.id))!.state!), Buffer.from(entry.state))
  })

  test('orphaned redo records remain recoverable without blocking upgrades', async () => {
    const dir = path.join(t.dataDir, 'pending-saves')
    const journal = new SaveJournal(dir)
    const name = 'Abcd12345678-abcdefghijklmnop.pending'
    await journal.stage('Abcd12345678', 'abcdefghijklmnop', contentHash('old'), Buffer.from('saved'))
    const bytes = await fs.readFile(path.join(dir, name))
    await journal.recover(new DocService(t.db), t.store)
    await journal.recover(new DocService(t.db), t.store)
    const files = await fs.readdir(dir)
    assert.ok(!files.includes(name))
    const orphan = files.find(n => n.startsWith('orphan-'))!
    assert.deepEqual(await fs.readFile(path.join(dir, orphan, name)), bytes)
  })

  test('a committed save cannot retire a redo record over a conflicting external file', async () => {
    const { id, docId, doc, connection } = await openProject('Conflict', 'original')
    const state = Y.encodeStateAsUpdate(doc)
    await connection.disconnect()
    const dir = path.join(t.dataDir, 'pending-saves')
    const journal = new SaveJournal(dir)
    const docs = new DocService(t.db)
    await docs.saveState(docId, state)
    await journal.stage(id, docId, contentHash('previous'), state)
    await t.store.writeFile(id, 'main.tex', 'third party')
    await assert.rejects(journal.recover(docs, t.store), /conflicts/)
    assert.ok((await fs.readdir(dir)).includes(id + '-' + docId + '.pending'))
    assert.equal((await t.store.readFile(id, 'main.tex')).toString(), 'third party')
    await t.store.writeFile(id, 'main.tex', 'previous')
    await journal.recover(docs, t.store)
    assert.equal((await t.store.readFile(id, 'main.tex')).toString(), 'original')
  })

  test('text saves skip full disk reads and metadata-only saves use verified storage versions', async () => {
    const { id, docId, connection, doc } = await openProject('Persist metadata', 'Line one\n' + 'content '.repeat(20000))
    const probe = instrument()
    try {
      const ytext = doc.getText(TEXT_KEY)
      // Text change: live content is authoritative, so no full-file read is needed.
      doc.transact(() => ytext.insert(0, 'B'))
      await t.collab.flushProject(id)
      assert.equal(probe.counts.reads, 0)
      assert.equal(probe.counts.writes, 1)
      assert.equal(probe.counts.stateSaves, 1)
      assert.equal((await t.store.readFile(id, 'main.tex')).toString(), 'B' + 'Line one\n' + 'content '.repeat(20000))

      // A metadata-only change establishes the disk snapshot after the text write.
      probe.reset()
      commentsMap(doc).set('c1', { start: relPos(ytext, 0, 0), end: relPos(ytext, 1, -1) })
      await t.collab.flushProject(id)
      assert.equal(probe.counts.reads, 1)
      assert.equal(probe.counts.writes, 0)
      assert.equal(probe.counts.stateSaves, 1)

      // The next metadata-only save verifies the version and skips file reads/writes entirely.
      probe.reset()
      commentsMap(doc).set('c2', { start: relPos(ytext, 0, 0), end: relPos(ytext, 1, -1) })
      await t.collab.flushProject(id)
      assert.equal(probe.counts.reads, 0)
      assert.equal(probe.counts.writes, 0)
      assert.equal(probe.counts.versions, 1)
      assert.equal(probe.counts.stateSaves, 1)

      // An external same-size overwrite invalidates the snapshot and live text wins again.
      const external = 'X' + 'Line one\n' + 'content '.repeat(20000)
      await t.store.writeFile(id, 'main.tex', external)
      probe.reset()
      commentsMap(doc).set('c3', { start: relPos(ytext, 0, 0), end: relPos(ytext, 1, -1) })
      await t.collab.flushProject(id)
      assert.equal(probe.counts.reads, 1)
      assert.equal(probe.counts.writes, 1)
      assert.equal((await t.store.readFile(id, 'main.tex')).toString(), ytext.toString())
      assert.equal((await (t.collab as unknown as { opts: { docs: { get(id: string): Promise<{ state: Uint8Array | null }> } } }).opts.docs.get(docId)).state != null, true)

      // Empty flush does no work at all.
      probe.reset()
      await t.collab.flushProject(id)
      assert.deepEqual(probe.counts, { reads: 0, readBytes: 0, writes: 0, writeBytes: 0, versions: 0, stateGets: 0, stateSaves: 0 })
    } finally {
      probe.restore()
      await connection.disconnect()
    }
  })

  test('external disk changes are overwritten on the next text save and server writes reconcile without duplicate writes', async () => {
    const { id, docId, connection, doc } = await openProject('Persist external', 'base text')
    const probe = instrument()
    try {
      const ytext = doc.getText(TEXT_KEY)
      await t.store.writeFile(id, 'main.tex', 'external change')
      probe.reset()
      doc.transact(() => ytext.insert(ytext.length, '!'))
      await t.collab.flushProject(id)
      assert.equal(probe.counts.reads, 0)
      assert.equal(probe.counts.writes, 1)
      assert.equal((await t.store.readFile(id, 'main.tex')).toString(), 'base text!')

      // Server afterWrite writes disk first, then syncs the live document; the
      // following flush must only persist state, not rewrite the disk.
      await t.store.writeFile(id, 'main.tex', 'from server')
      probe.reset()
      await t.collab.afterWrite(id, 'main.tex', 'from server')
      await t.collab.flushProject(id)
      assert.equal(probe.counts.writes, 0)
      assert.equal((await t.store.readFile(id, 'main.tex')).toString(), 'from server')
      assert.equal((await (t.collab as unknown as { opts: { docs: { get(id: string): Promise<{ state: Uint8Array | null }> } } }).opts.docs.get(docId)).state != null, true)

      // Failed saves remain dirty and retry cleanly on the next flush.
      const originalWrite = t.store.writeFile.bind(t.store)
      let fail = true
      ;(t.store as { writeFile: typeof t.store.writeFile }).writeFile = async (...args) => {
        if (fail) {
          fail = false
          throw new Error('disk unavailable')
        }
        return originalWrite(...args)
      }
      try {
        doc.transact(() => ytext.insert(0, 'RETRY '))
        await assert.rejects(t.collab.flushProject(id), /disk unavailable/)
        await t.collab.flushProject(id)
      } finally {
        ;(t.store as { writeFile: typeof t.store.writeFile }).writeFile = originalWrite
      }
      assert.match((await t.store.readFile(id, 'main.tex')).toString(), /^RETRY /)
    } finally {
      probe.restore()
      await connection.disconnect()
      void ownerId
    }
  })

  test('edits during metadata reads stay pending until the next consistent snapshot', async ctx => {
    const { id, docId, connection, doc } = await openProject('Concurrent save', 'base')
    const docs = new DocService(t.db)
    const text = doc.getText(TEXT_KEY)
    const read = t.store.readFile.bind(t.store)
    const check = async (expected: string) => {
      assert.equal((await read(id, 'main.tex')).toString(), expected)
      const stored = new Y.Doc()
      Y.applyUpdate(stored, (await docs.get(docId))!.state!)
      assert.equal(stored.getText(TEXT_KEY).toString(), expected)
      assert.ok(commentsMap(stored).has('thread'))
      stored.destroy()
    }
    try {
      text.insert(0, 'A')
      await t.collab.flushProject(id)
      commentsMap(doc).set('thread', { start: relPos(text, 0, 0), end: relPos(text, 1, -1) })
      ctx.mock.method(t.store, 'readFile', async (projectId: string, path: string) => {
        const data = await read(projectId, path)
        text.insert(0, 'B')
        return data
      }, { times: 1 })
      await t.collab.flushProject(id)
      assert.equal(text.toString(), 'BAbase')
      await check('Abase')
      await t.collab.flushProject(id)
      await check('BAbase')
    } finally {
      await connection.disconnect()
    }
  })

  test('a text flush cannot recreate an externally deleted file and can retry after restoration', async () => {
    const { id, connection, doc } = await openProject('Missing source', 'base')
    try {
      await t.store.deleteFile(id, 'main.tex')
      doc.getText(TEXT_KEY).insert(0, 'A')
      await assert.rejects(t.collab.flushProject(id), /not found/i)
      await assert.rejects(t.store.readFile(id, 'main.tex'), /not found/i)
    } finally {
      await t.store.writeFile(id, 'main.tex', 'base')
      await t.collab.flushProject(id)
      await connection.disconnect()
    }
    assert.equal((await t.store.readFile(id, 'main.tex')).toString(), 'Abase')
  })

  test('renaming an open document keeps saving to its new path', async () => {
    const { id, connection, doc } = await openProject('Persist rename', 'before rename')
    try {
      const moved = await t.app.inject({ method: 'POST', url: `/api/projects/${id}/move`, headers: { cookie }, payload: { from: 'main.tex', to: 'renamed.tex' } })
      assert.equal(moved.statusCode, 204)
      const ytext = doc.getText(TEXT_KEY)
      doc.transact(() => ytext.insert(ytext.length, ' after'))
      await t.collab.flushProject(id)
      assert.equal((await t.store.readFile(id, 'renamed.tex')).toString(), 'before rename after')
      await assert.rejects(t.store.readFile(id, 'main.tex'))
    } finally {
      await connection.disconnect()
    }
  })
})
