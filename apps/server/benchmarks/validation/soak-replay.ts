// Offline copies of synthetic soak exports only. Never import live user data.
import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import * as Y from 'yjs'
import { changesMap, commentsMap, TEXT_KEY } from '@coltex/review'
import { openPg, type ValEnv } from './lib.ts'

export function decodeReplay(raw: string) {
  const rows = raw.trim().split(/\r?\n/)
  if (rows.length !== 2) throw new Error('Expected both soak documents')
  function decode(name: string) {
    const row = rows.find(line => line.startsWith(name + '|'))
    const [, file, size, data, ...extra] = row?.split('|') ?? []
    if (file !== 'main.tex' || !data || extra.length) throw new Error('Bad soak row ' + name)
    const bytes = Buffer.from(data, 'base64')
    if (String(bytes.length) !== size || bytes.toString('base64') !== data) throw new Error('Damaged soak export')
    const doc = new Y.Doc()
    Y.applyUpdate(doc, bytes)
    const text = doc.getText(TEXT_KEY).toString()
    const changes = changesMap(doc)
    const threads = [...commentsMap(doc).keys()]
    const authors = new Set([...changes.values()].map(c => c.userId))
    if (doc.store.pendingDs || doc.store.pendingStructs || !text.startsWith('Soak line 0 with text') ||
        !Array.from({ length: 64 }, (_, i) => text.indexOf('Soak line ' + (1300 + i) + ' with text')).every(i => i >= 65000) ||
        (name === 'Soak_A_small' ? changes.size !== 100 || authors.size !== 1 || threads.length < 100 : changes.size || threads.length)) {
      throw new Error('Unexpected soak fixture ' + name)
    }
    const evidence = { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
      characters: text.length, changes: changes.size, threads: threads.length }
    return { doc, text, threads, evidence }
  }
  return { a: decode('Soak_A_small'), b: decode('Soak_B_large') }
}

export async function readReplay(file: string) {
  return decodeReplay(await readFile(file, 'utf8'))
}

// Projects and users were freshly created through the normal API. Keep all
// original text items and anchors. Only rebind the author to the new reviewer.
export async function installReplay(env: ValEnv, fixture: ReturnType<typeof decodeReplay>,
  targets: Record<'a' | 'b', { project: string; doc: string; reviewer: string }>, owner: string) {
  if (!env.project.startsWith('coltex-soak-replay-')) throw new Error('Expected fresh diagnostic stack')
  const db = await openPg(env)
  try {
    await db.query('begin')
    for (const key of ['a', 'b'] as const) {
      const { doc, threads } = fixture[key]
      const target = targets[key]
      const changes = changesMap(doc)
      doc.transact(() => {
        for (const [id, c] of [...changes]) changes.set(id, { ...c, userId: target.reviewer })
      })
      const result = await db.query("update project_docs set state=$1 where id=$2 and project_id=$3 and path='main.tex' and state is null",
        [Buffer.from(Y.encodeStateAsUpdate(doc)), target.doc, target.project])
      if (result.rowCount !== 1) throw new Error('Refusing to overwrite an initialized document')
      for (const [i, id] of threads.entries()) {
        await db.query('insert into comment_threads (id,project_id,doc_id,created_by) values ($1,$2,$3,$4)', [id, target.project, target.doc, owner])
        await db.query('insert into comment_messages (id,thread_id,user_id,content) values ($1,$2,$3,$4)',
          [randomUUID(), id, owner, i < 100 ? 'seed comment ' + i : 'soak comment ' + i])
      }
      doc.destroy()
    }
    await db.query('commit')
  } catch (err) {
    await db.query('rollback')
    throw err
  } finally { await db.end() }
}
