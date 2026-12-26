import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as Y from 'yjs'
import { TEXT_KEY, changesMap, commentsMap, relPos, resolvePos, resolveReview, type RelPos } from '../src/index.ts'

test('batch positions agree with Yjs across concurrent changes, tombstones, undo and reload', () => {
  const doc = new Y.Doc()
  const text = doc.getText(TEXT_KEY)
  text.insert(0, '中文 👋 hello\n'.repeat(20))
  const other = doc.getText('other')
  other.insert(0, 'foreign')
  const positions: RelPos[] = [{}, { item: { client: 1, clock: 999999 } }, relPos(other, 2, 0)]
  for (let i = 0; i <= text.length; i++) for (const assoc of [-1, 0, 1]) positions.push(relPos(text, i, assoc))
  positions.forEach((start, i) => commentsMap(doc).set(String(i), { start, end: start }))
  const verify = (d: Y.Doc) => {
    const t = d.getText(TEXT_KEY)
    const before = Y.encodeStateAsUpdate(d)
    const expected = positions.flatMap((p, i) => {
      const at = resolvePos(t, p)
      return at === null ? [] : [{ id: String(i), from: at, to: at }]
    }).sort((a, b) => a.from - b.from)
    assert.deepEqual(resolveReview(d).comments, expected)
    assert.deepEqual(Y.encodeStateAsUpdate(d), before)
  }
  verify(doc)
  const undo = new Y.UndoManager(text)
  const peer = new Y.Doc()
  Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc))
  peer.getText(TEXT_KEY).insert(8, 'remote')
  text.delete(3, 100)
  verify(doc)
  undo.undo()
  verify(doc)
  undo.redo()
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer))
  verify(doc)
  const reload = new Y.Doc()
  Y.applyUpdate(reload, Y.encodeStateAsUpdate(doc))
  verify(reload)
  for (const d of [doc, peer, reload]) d.destroy()
})

test('sorted positions and text match the scalar resolver on a fragmented document', () => {
  const d = new Y.Doc()
  const text = d.getText(TEXT_KEY)
  text.insert(0, 'abcde'.repeat(2000))
  let seed = 257
  const pick = (n: number) => (seed = (seed * 16807) % 2147483647) % n
  for (let i = 0; i < 2000; i++) {
    const n = pick(9900)
    if (i % 5 === 0) changesMap(d).set(String(i), { type: 'insert', userId: 'a', ts: i,
      start: relPos(text, n, 0), end: relPos(text, n + pick(50), -1) })
    text.delete(n, 7)
    text.insert(n, 'replace')
  }
  const value = text.toString()
  const expected = [...changesMap(d)].flatMap(([id, rec]) => {
    assert.equal(rec.type, 'insert')
    const from = resolvePos(text, rec.start)!, to = resolvePos(text, rec.end)!
    return to > from ? [{ id, from, to, type: rec.type, text: value.slice(from, to), userId: 'a', ts: rec.ts }] : []
  }).sort((a, b) => a.from - b.from || a.to - b.to)
  assert.deepEqual(resolveReview(d).changes, expected)
  d.destroy()
})

test('multi-author batches split nested proposals at each edit, including reload and withdrawal', async () => {
  const { applyTrackedEdits, changesMap, checkSuggestionUpdate, baseText, rejectChanges } = await import('../src/index.ts')
  const doc = new Y.Doc()
  const original = '0123456789'.repeat(1000)
  const text = doc.getText(TEXT_KEY)
  text.insert(0, original)
  for (let i = 0; i < 3000; i++) {
    text.insert(i % 500, 'deleted')
    text.delete(i % 500, 7)
  }
  for (let i = 0; i < 100; i++) {
    const at = 1000 + i * 40
    applyTrackedEdits(doc, [{ fromA: at, toA: at, insert: 'ABCD' }], 'alice', i)
  }
  const peer = new Y.Doc()
  Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc))
  let update!: Uint8Array
  peer.once('update', u => { update = u })
  applyTrackedEdits(peer, [1002, 1802, 4962].map(at => ({ fromA: at, toA: at, insert: '中' })), 'bob', 100)
  assert.equal(checkSuggestionUpdate(doc, update, 'bob'), null)
  Y.applyUpdate(doc, update)
  const cold = new Y.Doc()
  Y.applyUpdate(cold, Y.encodeStateAsUpdate(doc))
  const visible = resolveReview(cold).changes
  assert.equal(visible.filter(r => r.userId === 'alice').length, 103)
  assert.deepEqual(visible.filter(r => r.userId === 'bob').map(r => r.text), ['中', '中', '中'])
  assert.equal(baseText(cold), original)
  rejectChanges(cold, visible.filter(r => r.userId === 'alice').map(r => r.id))
  assert.equal(changesMap(cold).size, 3)
  assert.equal(cold.getText(TEXT_KEY).toString().split('中').length, 4)
  rejectChanges(cold, 'all')
  assert.equal(cold.getText(TEXT_KEY).toString(), original)
})
