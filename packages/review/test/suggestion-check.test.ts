import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as Y from 'yjs'
import {
  TEXT_KEY,
  acceptChanges,
  applyTrackedEdits,
  baseText,
  changesMap,
  checkSuggestionUpdate,
  commentsMap,
  rejectChanges,
  relPos,
  undoDecision,
  type DecisionUndo,
} from '../src/index.ts'

/** Differential check of the optimized path only. Independent expectations live in invariants.test.ts. */
function sequentialBase(doc: Y.Doc): string {
  const copy = new Y.Doc({ gc: false })
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc))
  rejectChanges(copy, 'all')
  const text = copy.getText(TEXT_KEY).toString()
  copy.destroy()
  return text
}

function clientOf(doc: Y.Doc): Y.Doc {
  const client = new Y.Doc()
  Y.applyUpdate(client, Y.encodeStateAsUpdate(doc))
  return client
}

function diffOf(doc: Y.Doc, client: Y.Doc): Uint8Array {
  return Y.encodeStateAsUpdate(client, Y.encodeStateVector(doc))
}

function makeDoc(text: string): Y.Doc {
  const doc = new Y.Doc()
  doc.getText(TEXT_KEY).insert(0, text)
  return doc
}

function snapshot(doc: Y.Doc) {
  return {
    text: doc.getText(TEXT_KEY).toString(),
    changes: JSON.stringify([...changesMap(doc).entries()]),
    comments: JSON.stringify([...commentsMap(doc).entries()]),
  }
}

function assertSame(doc: Y.Doc, update: Uint8Array, userId: string) {
  const before = snapshot(doc)
  const actual = checkSuggestionUpdate(doc, update, userId)
  assert.deepEqual(snapshot(doc), before, 'checking must never modify the server document')
  return actual
}

test('valid, untracked, comment and other-user tampering use explicit policy expectations', () => {
  const text = 'The quick brown fox jumps over the lazy dog.\n中文测试 — café\n'
  const doc = makeDoc(text)
  applyTrackedEdits(doc, [{ fromA: 4, toA: 9, insert: 'slow' }], 'editor', 1)
  applyTrackedEdits(doc, [{ fromA: 0, toA: 0, insert: 'Note: ' }], 'alice', 2)
  commentsMap(doc).set('thread-a', { start: relPos(doc.getText(TEXT_KEY), 0, 0), end: relPos(doc.getText(TEXT_KEY), 4, -1) })

  // Legal reviewer suggestion.
  const client = clientOf(doc)
  applyTrackedEdits(client, [{ fromA: 2, toA: 7, insert: 'very ' }], 'reviewer', 10)
  assert.equal(assertSame(doc, diffOf(doc, client), 'reviewer'), null)

  // Untracked edit to the base text is refused.
  const untracked = clientOf(doc)
  untracked.getText(TEXT_KEY).insert(0, 'X')
  assert.equal(assertSame(doc, diffOf(doc, untracked), 'reviewer'), 'Reviewers can only suggest changes; this edit was not tracked')

  // Deleting a tracked insertion's text is still legal because base text is unchanged.
  const deletingSuggestion = clientOf(doc)
  applyTrackedEdits(deletingSuggestion, [{ fromA: 0, toA: 6, insert: '' }], 'reviewer', 11)
  assert.equal(assertSame(doc, diffOf(doc, deletingSuggestion), 'reviewer'), null)

  // Comment anchor changes are refused.
  const anchors = clientOf(doc)
  commentsMap(anchors).set('thread-a', { start: relPos(anchors.getText(TEXT_KEY), 1, 0), end: relPos(anchors.getText(TEXT_KEY), 2, -1) })
  assert.equal(assertSame(doc, diffOf(doc, anchors), 'reviewer'), 'Reviewers cannot change comment anchors')
  const removingAnchor = clientOf(doc)
  commentsMap(removingAnchor).delete('thread-a')
  assert.equal(assertSame(doc, diffOf(doc, removingAnchor), 'reviewer'), 'Reviewers cannot change comment anchors')

  // Changing another person's record is refused even if the text stays tracked.
  const tamper = clientOf(doc)
  const editorRecord = [...changesMap(tamper).entries()].find(([, rec]) => rec.userId === 'editor')!
  changesMap(tamper).set(editorRecord[0], { ...editorRecord[1], ts: editorRecord[1].ts + 1 })
  assert.equal(assertSame(doc, diffOf(doc, tamper), 'reviewer'), 'Reviewers can only suggest changes in their own name')
  const forged = clientOf(doc)
  changesMap(forged).set('forged-by-editor', { type: 'insert', start: relPos(forged.getText(TEXT_KEY), 0, 0), end: relPos(forged.getText(TEXT_KEY), 1, -1), userId: 'editor', ts: 5 })
  assert.equal(assertSame(doc, diffOf(doc, forged), 'reviewer'), 'Reviewers can only suggest changes in their own name')

  // Modifying or deleting one's own record is allowed only when the base text still matches.
  const ownDelete = clientOf(doc)
  applyTrackedEdits(ownDelete, [{ fromA: 0, toA: 0, insert: 'Mine ' }], 'reviewer', 12)
  const ownId = [...changesMap(ownDelete).entries()].find(([, rec]) => rec.userId === 'reviewer')![0]
  changesMap(ownDelete).delete(ownId)
  assert.equal(assertSame(doc, diffOf(doc, ownDelete), 'reviewer'), 'Reviewers can only suggest changes; this edit was not tracked')
  doc.destroy()
  client.destroy()
  untracked.destroy()
  deletingSuggestion.destroy()
  anchors.destroy()
  removingAnchor.destroy()
  tamper.destroy()
  forged.destroy()
  ownDelete.destroy()
})

test('cache hits after applied suggestions and invalidates on server edits, review decisions and new documents', () => {
  const doc = makeDoc('alpha beta gamma delta epsilon\n'.repeat(30))
  // First legal update populates/advances the cached base text for the server doc.
  for (let i = 0; i < 8; i++) {
    const client = clientOf(doc)
    applyTrackedEdits(client, [{ fromA: 3 + i, toA: 3 + i, insert: `r${i}` }], 'reviewer', 100 + i)
    const update = diffOf(doc, client)
    assert.equal(assertSame(doc, update, 'reviewer'), null)
    // Simulate Hocuspocus applying the accepted update to the live server document.
    Y.applyUpdate(doc, update)
    client.destroy()
  }
  // A rejected update must not corrupt the cache.
  const bad = clientOf(doc)
  bad.getText(TEXT_KEY).insert(0, 'BAD')
  assert.equal(assertSame(doc, diffOf(doc, bad), 'reviewer'), 'Reviewers can only suggest changes; this edit was not tracked')
  bad.destroy()

  // Direct server-side edit (metadata or text) changes the state vector and misses safely.
  commentsMap(doc).set('c1', { start: relPos(doc.getText(TEXT_KEY), 0, 0), end: relPos(doc.getText(TEXT_KEY), 1, -1) })
  const afterMetadata = clientOf(doc)
  applyTrackedEdits(afterMetadata, [{ fromA: 1, toA: 1, insert: 'ok' }], 'reviewer', 200)
  assert.equal(assertSame(doc, diffOf(doc, afterMetadata), 'reviewer'), null)
  afterMetadata.destroy()

  // Accepting, rejecting and undoing revisions on the server invalidates the cached base.
  const accepted: DecisionUndo[] = []
  acceptChanges(doc, 'all', undefined, accepted)
  const afterAccept = clientOf(doc)
  applyTrackedEdits(afterAccept, [{ fromA: 0, toA: 0, insert: 'new ' }], 'reviewer', 201)
  assert.equal(assertSame(doc, diffOf(doc, afterAccept), 'reviewer'), null)
  afterAccept.destroy()
  undoDecision(doc, accepted)
  const afterUndo = clientOf(doc)
  applyTrackedEdits(afterUndo, [{ fromA: 0, toA: 0, insert: 'undo ' }], 'reviewer', 202)
  assert.equal(assertSame(doc, diffOf(doc, afterUndo), 'reviewer'), null)
  afterUndo.destroy()
  rejectChanges(doc, 'all')
  const afterReject = clientOf(doc)
  applyTrackedEdits(afterReject, [{ fromA: 0, toA: 0, insert: 'rejected ' }], 'reviewer', 203)
  assert.equal(assertSame(doc, diffOf(doc, afterReject), 'reviewer'), null)
  afterReject.destroy()

  // A separate Y.Doc with identical content is a distinct cache entry and works the same.
  const copy = clientOf(doc)
  const onCopy = clientOf(copy)
  applyTrackedEdits(onCopy, [{ fromA: 1, toA: 1, insert: '+' }], 'reviewer', 204)
  assert.equal(assertSame(copy, diffOf(copy, onCopy), 'reviewer'), null)
  assert.equal(checkSuggestionUpdate(doc, diffOf(doc, onCopy), 'reviewer'), null)
  onCopy.destroy()
  copy.destroy()
  doc.destroy()
})

test('deletions and accepting suggestions invalidate the base even when the state vector is unchanged', () => {
  for (const gc of [true, false]) {
    for (const action of ['delete', 'accept']) {
      const doc = new Y.Doc({ gc })
      const text = doc.getText(TEXT_KEY)
      text.insert(0, 'abcdef')
      const suggest = (at: number) => {
        const client = clientOf(doc)
        applyTrackedEdits(client, [{ fromA: at, toA: at, insert: 'S' }], 'reviewer', 1)
        const update = diffOf(doc, client)
        client.destroy()
        assert.equal(assertSame(doc, update, 'reviewer'), null)
        Y.applyUpdate(doc, update)
      }
      suggest(1)
      const vector = Y.encodeStateVector(doc)
      if (action === 'delete') text.delete(text.length - 1, 1)
      else acceptChanges(doc, 'all')
      assert.deepEqual(Y.encodeStateVector(doc), vector)
      suggest(3)
      doc.destroy()
    }
  }
})

test('deterministic mixed reviewer/editor sequences leave the server untouched until admitted', () => {
  let seed = 0x5eed1234
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 0x100000000)
  const pick = <T,>(items: T[]) => items[Math.floor(rand() * items.length)]!
  const doc = makeDoc('\\section{Intro}\nLine one with 中文 and café.\nSecond line.\nThird line.\n'.repeat(8))
  applyTrackedEdits(doc, [{ fromA: 0, toA: 0, insert: '\\label{sec:intro}\n' }], 'editor', 1)
  commentsMap(doc).set('t0', { start: relPos(doc.getText(TEXT_KEY), 2, 0), end: relPos(doc.getText(TEXT_KEY), 8, -1) })
  const users = ['reviewer', 'alice', 'bob', 'editor']
  for (let step = 0; step < 70; step++) {
    const server = clientOf(doc)
    const len = server.getText(TEXT_KEY).length
    const op = pick(['tracked', 'tracked', 'untracked', 'comment', 'tamper', 'replace', 'multi'] as const)
    const userId = pick(users)
    if (op === 'tracked' || op === 'replace' || op === 'multi') {
      const at = Math.floor(rand() * Math.max(1, len - 1))
      const to = op === 'replace' ? Math.min(len, at + Math.floor(rand() * 6)) : at
      const edits = [{ fromA: at, toA: to, insert: op === 'multi' ? `[${step}]` : pick(['x', '中文', ' line\n', '']) }]
      if (op === 'multi') edits.push({ fromA: Math.min(len, at + 3), toA: Math.min(len, at + 5), insert: '替换' })
      applyTrackedEdits(server, edits, userId, 1000 + step)
    } else if (op === 'untracked') {
      const at = Math.floor(rand() * Math.max(1, len))
      server.getText(TEXT_KEY).insert(at, pick(['U', 'x', '\n', '中文']))
    } else if (op === 'comment') {
      if (rand() < 0.5) commentsMap(server).set(`t${step % 3}`, { start: relPos(server.getText(TEXT_KEY), 0, 0), end: relPos(server.getText(TEXT_KEY), 1, -1) })
      else commentsMap(server).delete(pick(['t0', `t${step % 3}`]))
    } else {
      const entries = [...changesMap(server).entries()]
      if (entries.length) {
        const [id, rec] = pick(entries)
        if (rand() < 0.5) changesMap(server).set(id, { ...rec, userId: pick(users), ts: rec.ts + 1 })
        else changesMap(server).delete(id)
      } else {
        server.getText(TEXT_KEY).insert(0, 'T')
      }
    }
    const update = diffOf(doc, server)
    const actual = assertSame(doc, update, userId)
    if (op === 'tracked' || op === 'multi' || op === 'replace') assert.equal(actual, null)
    if (op === 'untracked') assert.ok(actual)
    server.destroy()
    // Sometimes accept a valid update into the server document, as the relay would.
    if (actual === null && rand() < 0.55) Y.applyUpdate(doc, update)
    // Occasionally make a server-side review decision to change the revision set.
    if (rand() < 0.12) {
      if (changesMap(doc).size > 0 && rand() < 0.5) {
        const undo: DecisionUndo[] = []
        rejectChanges(doc, 'all', undefined, undo)
        if (rand() < 0.5) undoDecision(doc, undo)
      } else {
        applyTrackedEdits(doc, [{ fromA: 0, toA: 0, insert: `s${step} ` }], pick(users), 5000 + step)
      }
    }
    // Failed update must never leak into the server state.
    if (step % 10 === 0) assert.equal(baseText(doc), sequentialBase(doc))
  }
  doc.destroy()
})

test('insert-only checks match sequential rejection for split Unicode, overlap, embeds and long histories', () => {
  for (const kind of ['ordinary', 'overlap', 'split', 'embed', 'deleted']) {
    const doc = makeDoc('x'.repeat(5000) + '🌍' + 'y'.repeat(2000))
    const text = doc.getText(TEXT_KEY)
    for (let i = 0; i < 3000; i++) {
      text.delete(i % 2000, 2)
      text.insert(i % 2000, 'ab')
    }
    function track(from: number, to: number, id: string) {
      changesMap(doc).set(id, { type: 'insert', start: relPos(text, from, 0), end: relPos(text, to, -1), userId: 'other', ts: 1 })
    }
    for (let i = 0; i < 60; i++) track(3000 + i * 20, 3010 + i * 20, String(i))
    if (kind === 'overlap') track(3002, 3034, 'overlap')
    if (kind === 'split') track(5001, 5004, 'split')
    if (kind === 'embed') text.insertEmbed(200, { math: 1 })
    if (kind === 'deleted') text.delete(2999, 30)
    assert.equal(baseText(doc), sequentialBase(doc), kind)
    const client = clientOf(doc)
    const end = client.getText(TEXT_KEY).length
    applyTrackedEdits(client, [{ fromA: end, toA: end, insert: 'legitimate' }], 'reviewer', 2)
    assertSame(doc, diffOf(doc, client), 'reviewer')
    client.getText(TEXT_KEY).insert(0, 'untracked')
    assert.ok(assertSame(doc, diffOf(doc, client), 'reviewer'))
    doc.destroy()
    client.destroy()
  }
})

test('adjacent replacements survive reload, partial rejection, undo and bulk decisions', () => {
  for (const order of [[20, 30], [30, 20]]) {
    const doc = makeDoc('abc')
    for (const [i, clientID] of order.entries()) {
      const client = clientOf(doc)
      client.clientID = clientID
      applyTrackedEdits(client, [{ fromA: i, toA: i + 1, insert: i ? 'Y' : 'X' }], 'reviewer', i)
      const update = diffOf(doc, client)
      assert.equal(checkSuggestionUpdate(doc, update, 'reviewer'), null)
      Y.applyUpdate(doc, update)
      client.destroy()
    }
    for (const source of [doc, clientOf(doc)]) {
      const text = source.getText(TEXT_KEY)
      assert.equal(text.toString(), 'XYc')
      assert.equal(baseText(source), 'abc')
      const del = [...changesMap(source)].find(([, r]) => r.type === 'delete' && r.text === 'b')![0]
      const batch: DecisionUndo[] = []
      rejectChanges(source, [del], undefined, batch)
      assert.equal(baseText(source), 'abc')
      const partial = clientOf(source)
      rejectChanges(partial, 'all')
      assert.equal(partial.getText(TEXT_KEY).toString(), 'abc')
      assert.equal(undoDecision(source, batch), 1)
      assert.equal(text.toString(), 'XYc')
      const undo: DecisionUndo[] = []
      rejectChanges(source, 'all', undefined, undo)
      assert.equal(text.toString(), 'abc')
      undoDecision(source, undo)
      assert.equal(text.toString(), 'XYc')
      assert.equal(baseText(source), 'abc')
      partial.destroy()
      source.destroy()
    }
  }
})

test('text added within a foreign proposal must have its own attribution', () => {
  const doc = makeDoc('abc')
  applyTrackedEdits(doc, [{ fromA: 1, toA: 1, insert: 'XY' }], 'editor', 1)
  const untracked = clientOf(doc)
  untracked.getText(TEXT_KEY).insert(2, 'more')
  assert.match(checkSuggestionUpdate(doc, diffOf(doc, untracked), 'reviewer')!, /not tracked/)
  const valid = clientOf(doc)
  applyTrackedEdits(valid, [{ fromA: 2, toA: 2, insert: 'more' }], 'reviewer', 2)
  assert.equal(checkSuggestionUpdate(doc, diffOf(doc, valid), 'reviewer'), null)
})

test('only plain text suggestions with independent deletion ownership are allowed', () => {
  const doc = makeDoc('hello')
  applyTrackedEdits(doc, [{ fromA: 1, toA: 2, insert: '' }], 'first', 1)
  for (const change of [
    (d: Y.Doc) => d.getText(TEXT_KEY).insertEmbed(0, { value: 1 }),
    (d: Y.Doc) => d.getText(TEXT_KEY).format(0, 1, { bold: true }),
    (d: Y.Doc) => d.getMap('extra').set('key', true),
    (d: Y.Doc) => changesMap(d).set('duplicate', { ...[...changesMap(d).values()][0]!, userId: 'second' }),
  ]) {
    const peer = clientOf(doc)
    change(peer)
    assert.ok(assertSame(doc, diffOf(doc, peer), 'second'))
    assert.equal(baseText(doc), 'hello')
  }
})

test('independent reviewer deletions merge in either arrival order', () => {
  for (const [text, length, offset] of [['a', 1, 0], ['abcd', 2, 1], ['aa', 1, 1]] as const) {
    const initial = makeDoc(text)
    const edits = [0, offset].map((start, i) => {
      const peer = clientOf(initial)
      applyTrackedEdits(peer, [{ fromA: start, toA: start + length, insert: '' }], String(i), i + 1)
      return peer
    })
    for (const [first, last] of [[0, 1], [1, 0]] as const) {
      const doc = clientOf(edits[first]!)
      const update = diffOf(doc, edits[last]!)
      assert.equal(checkSuggestionUpdate(doc, update, String(last), () => true), null)
      Y.applyUpdate(doc, update)
      assert.equal(changesMap(doc).size, 2)
      assert.equal(baseText(doc), text)
      const undo: DecisionUndo[] = []
      rejectChanges(doc, [[...changesMap(edits[first]!).keys()][0]!], undefined, undo)
      const start = last * offset
      assert.equal(doc.getText(TEXT_KEY).toString(), text.slice(0, start) + text.slice(start + length))
      assert.equal(undoDecision(doc, undo), 1)
      assert.equal(doc.getText(TEXT_KEY).toString(), text.slice(offset + length))
      rejectChanges(doc, 'all')
      assert.equal(doc.getText(TEXT_KEY).toString(), text)
      doc.destroy()
    }
    edits.forEach(peer => peer.destroy())
    initial.destroy()
  }
})

test('independent offline reviewer deletes of the same or overlapping characters survive decisions', () => {
  for (const [length, offset] of [[1, 1], [2, 2]] as const) {
    const doc = makeDoc('abcdef')
    const peer = clientOf(doc)
    applyTrackedEdits(doc, [{ fromA: 1, toA: 1 + length, insert: '' }], 'first', 1)
    applyTrackedEdits(peer, [{ fromA: offset, toA: offset + length, insert: '' }], 'second', 2)
    const update = diffOf(doc, peer)
    assert.ok(checkSuggestionUpdate(doc, update, 'second', () => false))
    const [claim] = changesMap(doc).keys()
    const [proposed] = changesMap(peer).keys()
    const item = changesMap(peer)._map.get(proposed!)!.id
    assert.equal(checkSuggestionUpdate(doc, update, 'second', (_, start, end, id, record) =>
      end > start && id === claim && record.client === item.client && record.clock === item.clock), null)
    assert.equal(assertSame(doc, update, 'second'), null)
    Y.applyUpdate(doc, update)
    assert.equal(baseText(doc), 'abcdef')
    for (const id of changesMap(doc).keys()) {
      const copy = clientOf(doc)
      const undo: DecisionUndo[] = []
      rejectChanges(copy, [id], undefined, undo)
      assert.equal(copy.getText(TEXT_KEY).length, 6 - length)
      assert.equal(undoDecision(copy, undo), 1)
      assert.equal(copy.getText(TEXT_KEY).toString(), doc.getText(TEXT_KEY).toString())
      rejectChanges(copy, 'all')
      assert.equal(copy.getText(TEXT_KEY).toString(), 'abcdef')
      copy.destroy()
    }
    doc.destroy()
    peer.destroy()
  }
})
