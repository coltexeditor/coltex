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

/** The original, deliberately simple implementation kept as the semantic oracle. */
function oldBaseText(doc: Y.Doc): string {
  const copy = new Y.Doc({ gc: false })
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc))
  rejectChanges(copy, 'all')
  const text = copy.getText(TEXT_KEY).toString()
  copy.destroy()
  return text
}

function oldCheckSuggestionUpdate(doc: Y.Doc, update: Uint8Array, userId: string): string | null {
  const after = new Y.Doc({ gc: false })
  try {
    Y.applyUpdate(after, Y.encodeStateAsUpdate(doc))
    const commentsBefore = JSON.stringify(commentsMap(after).toJSON())
    const recordsBefore = new Map([...changesMap(after).entries()].map(([id, rec]) => [id, JSON.stringify(rec)]))
    Y.applyUpdate(after, update)
    if (JSON.stringify(commentsMap(after).toJSON()) !== commentsBefore) return 'Reviewers cannot change comment anchors'
    for (const [id, rec] of changesMap(after).entries()) {
      if (rec.userId !== userId && recordsBefore.get(id) !== JSON.stringify(rec)) return 'Reviewers can only suggest changes in their own name'
    }
    if (oldBaseText(after) !== oldBaseText(doc)) return 'Reviewers can only suggest changes; this edit was not tracked'
    return null
  } finally {
    after.destroy()
  }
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
  const reference = oldCheckSuggestionUpdate(doc, update, userId)
  const actual = checkSuggestionUpdate(doc, update, userId)
  assert.equal(actual, reference)
  assert.deepEqual(snapshot(doc), before, 'checking must never modify the server document')
  return actual
}

test('valid, untracked, comment and other-user tampering match the previous implementation', () => {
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
  assert.equal(checkSuggestionUpdate(doc, diffOf(doc, onCopy), 'reviewer'), oldCheckSuggestionUpdate(doc, diffOf(doc, onCopy), 'reviewer'))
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

test('deterministic mixed reviewer/editor sequences agree with the old implementation', () => {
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
    if (step % 10 === 0) assert.equal(baseText(doc), oldBaseText(doc))
  }
  doc.destroy()
})
