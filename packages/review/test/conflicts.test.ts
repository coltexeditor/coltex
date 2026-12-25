import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as Y from 'yjs'
import { legacyUpdates } from './legacy-updates.ts'
import {
  acceptChanges, applyTrackedEdits, baseText, checkSuggestionUpdate, guardWithdrawal, changesMap, pinLegacyInsertions, prepareDecision, pruneEmptyInsertions, rejectChanges, relPos, resolveReview, separateUntracked,
  TEXT_KEY, undoDecision, type DecisionUndo,
} from '../src/index.ts'

function start(value: string) {
  const doc = new Y.Doc()
  doc.getText(TEXT_KEY).insert(0, value)
  return doc
}
function copy(doc: Y.Doc) {
  const other = new Y.Doc()
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc))
  return other
}
const text = (doc: Y.Doc) => doc.getText(TEXT_KEY).toString()
const edit = (doc: Y.Doc, fromA: number, toA: number, insert: string, author = 'reviewer') =>
  applyTrackedEdits(doc, [{ fromA, toA, insert }], author, 100)
const ids = (doc: Y.Doc, user: string) => resolveReview(doc).changes.filter(c => c.userId === user).map(c => c.id)
function decision(doc: Y.Doc, target: string[] | 'all', accept = false) {
  const undo: DecisionUndo[] = []
  ;(accept ? acceptChanges : rejectChanges)(doc, target, null, undo)
  return undo
}
function conflict(doc: Y.Doc, undo: DecisionUndo[]) {
  const before = Y.encodeStateAsUpdate(doc)
  assert.throws(() => undoDecision(doc, undo), /conflict/i)
  assert.deepEqual(Y.encodeStateAsUpdate(doc), before)
}
function proposed() {
  const doc = start('a')
  edit(doc, 0, 0, 'Y')
  edit(doc, 1, 2, 'Z')
  return doc
}

test('plain edits inside a proposal survive withdrawal, including after reload', () => {
  const d = start('a')
  edit(d, 0, 0, 'YZ')
  const peer = copy(d)
  peer.getText(TEXT_KEY).insert(1, 'Q')
  Y.applyUpdate(d, Y.encodeStateAsUpdate(peer))
  const doc = copy(d)
  assert.equal(baseText(doc), 'Qa')
  rejectChanges(doc, ids(doc, 'reviewer'))
  assert.equal(text(doc), 'Qa')
})

test('undoing acceptance cannot claim plain or tracked edits inside the accepted span', () => {
  for (const tracked of [false, true]) {
    const doc = start('a')
    edit(doc, 0, 0, 'YZ')
    const undo = decision(doc, 'all', true)
    if (tracked) edit(doc, 1, 1, 'Q', 'owner')
    else doc.getText(TEXT_KEY).insert(1, 'Q')
    conflict(doc, undo)
    assert.equal(text(doc), 'YQZa')
  }
})

test('a conflicting reinsert cannot leave a redelete behind', () => {
  const doc = proposed()
  const undo = decision(doc, 'all')
  edit(doc, 0, 0, 'Q', 'editor')
  conflict(doc, undo)
  assert.equal(text(doc), 'Qa')
})

test('out of order withdrawal can be retried after undoing the dependent decision', () => {
  const doc = proposed()
  const [i, d] = ids(doc, 'reviewer')
  const first = decision(doc, [i!])
  const second = decision(doc, [d!])
  conflict(doc, first)
  assert.equal(undoDecision(doc, second), 1)
  assert.equal(undoDecision(doc, first), 1)
  assert.equal(text(doc), 'YZ')
  assert.equal(baseText(doc), 'a')
})

function merged(value: string, a: number, b: number, c: number, d: number, reverse: boolean) {
  const x = start(value)
  const y = copy(x)
  edit(x, a, b, '', 'alice')
  edit(y, c, d, '', 'bob')
  const doc = reverse ? y : x
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(reverse ? x : y))
  return copy(doc)
}

test('overlapping deletions restore original characters once, even after partial decisions', () => {
  for (const [value, a, b, c, d] of [
    ['a', 0, 1, 0, 1], ['abcd', 0, 2, 1, 3], ['aaaa', 0, 1, 1, 2],
    ['a中🙂b', 0, 5, 1, 4], ['abcd', 1, 3, 0, 4],
  ] as const) for (const reverse of [true, false]) {
    const original = merged(value, a, b, c, d, reverse)
    assert.equal(baseText(original), value)
    for (const accept of [false, true]) {
      const doc = copy(original)
      const undo = decision(doc, ids(doc, 'alice'), accept)
      const result = copy(doc)
      rejectChanges(result, 'all')
      assert.equal(text(result), accept ? value.slice(0, a) + value.slice(b) : value)
      assert.equal(undoDecision(doc, undo), 1)
      assert.equal(text(doc), text(original))
      assert.equal(baseText(doc), value)
    }
    const undo = decision(original, 'all')
    assert.equal(text(original), value)
    assert.equal(undoDecision(original, undo), 2)
    assert.equal(baseText(original), value)
  }
})

test('invalid deletion anchors do not discard the record or mutate other suggestions', () => {
  for (const missing of [false, true]) {
    const doc = start('abcd')
    edit(doc, 1, 3, 'Z')
    const map = changesMap(doc)
    for (const [id, rec] of map) if (rec.type === 'delete') {
      const at = missing ? { item: { client: 0, clock: 999 }, assoc: 0 } : relPos(doc.getText(TEXT_KEY), 0, 0)
      map.set(id, { ...rec, at })
    }
    const before = Y.encodeStateAsUpdate(doc)
    assert.throws(() => rejectChanges(doc, 'all'), /conflict/i)
    assert.deepEqual(Y.encodeStateAsUpdate(doc), before)
  }
})

test('the same spelling at a different Yjs identity does not authorize undo', () => {
  const doc = start('abc')
  edit(doc, 0, 2, '')
  const undo = decision(doc, 'all')
  const t = doc.getText(TEXT_KEY)
  t.delete(1, 1)
  t.insert(1, 'b')
  conflict(doc, undo)
})

test('tracked replacement branches keep the accepted contribution and undo either partial decision', () => {
  const value = 'abcde'
  for (let a = 0; a < value.length; a++) for (let b = a + 1; b <= value.length; b++) {
    for (let c = 0; c < value.length; c++) for (let d = c + 1; d <= value.length; d++) {
      const doc = start(value)
      const peer = copy(doc)
      edit(doc, a, b, 'X', 'alice')
      edit(peer, c, d, '中🙂', 'bob')
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer))
      for (const accept of [false, true]) {
        const next = copy(doc)
        const undo = decision(next, ids(next, 'alice'), accept)
        assert.equal(baseText(next), accept ? value.slice(0, a) + 'X' + value.slice(b) : value)
        assert.equal(undoDecision(next, undo), 2)
        assert.equal(text(next), text(doc))
        assert.equal(baseText(next), value)
      }
    }
  }
})

test('typing back a contested deletion never restores the original twice', () => {
  const doc = merged('abc', 0, 2, 0, 1, false)
  edit(doc, 0, 0, 'a', 'alice')
  rejectChanges(doc, 'all')
  assert.equal(text(doc), 'abc')
})

test('legacy records stay readable, ambiguous deletion overlaps stop without changes', () => {
  for (const overlap of [false, true]) {
    const doc = merged('abcd', 0, 2, overlap ? 1 : 2, 3, false)
    for (const [id, rec] of changesMap(doc)) {
      const { spans, ...legacy } = rec
      assert.ok(spans)
      changesMap(doc).set(id, legacy)
    }
    if (overlap) {
      const before = Y.encodeStateAsUpdate(doc)
      assert.throws(() => rejectChanges(doc, 'all'), /conflict/i)
      assert.deepEqual(Y.encodeStateAsUpdate(doc), before)
    } else {
      rejectChanges(doc, 'all')
      assert.equal(text(doc), 'abcd')
    }
  }
})

test('mixed legacy insertions and invalid anchors cannot be silently decided or pruned', () => {
  for (const kind of ['legacy-mixed', 'legacy-broken', 'broken']) {
    for (const accept of [true, false]) {
      const doc = start('a')
      edit(doc, 0, 0, 'YZ')
      const [id, rec] = [...changesMap(doc)][0]!
      assert.ok(rec.type === 'insert')
      const { spans, ...old } = rec
      if (kind === 'legacy-mixed') {
        changesMap(doc).set(id, old)
        const other = copy(doc)
        other.getText(TEXT_KEY).insert(1, 'Q')
        Y.applyUpdate(doc, Y.encodeStateAsUpdate(other))
      } else {
        changesMap(doc).set(id, { ...(kind === 'broken' ? rec : old), start: { item: { client: 0, clock: 999 } } })
      }
      const loaded = copy(doc)
      pinLegacyInsertions(loaded)
      const before = Y.encodeStateAsUpdate(loaded)
      assert.throws(() => decision(loaded, 'all', accept), /conflict/i)
      pruneEmptyInsertions(loaded)
      assert.deepEqual(Y.encodeStateAsUpdate(loaded), before)
    }
  }
})

test('a legacy proposal arriving after load keeps its identity on decision copies', () => {
  const doc = start('a')
  const peer = copy(doc)
  edit(peer, 0, 0, 'YZ')
  for (const [id, { spans, ...old }] of changesMap(peer)) changesMap(peer).set(id, old)
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer))
  pinLegacyInsertions(doc)
  const owner = copy(doc)
  owner.getText(TEXT_KEY).insert(1, 'Q')
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(owner))
  assert.equal(baseText(doc), 'Qa')
  const plan = prepareDecision(doc, d => rejectChanges(d, 'all'))
  Y.applyUpdate(doc, plan.update)
  assert.equal(text(doc), 'Qa')
})

test('a rewritten legacy record cannot claim ordinary typing from the same client', () => {
  for (const left of [true, false]) {
    const source = start('a')
    const t = source.getText(TEXT_KEY)
    const record = (n: number) => changesMap(source).set('old', { type: 'insert', userId: 'reviewer', ts: n,
      start: relPos(t, 0, 0), end: relPos(t, n, -1) })
    t.insert(0, 'YZ')
    record(2)
    t.insert(1, 'Q')
    t.insert(left ? 0 : 3, 'W')
    record(4)
    const d = copy(source)
    pinLegacyInsertions(d)
    for (const accept of [true, false]) assert.throws(() => decision(d, ['old'], accept), /conflict/i)
    const old = changesMap(d).get('old')
    edit(d, 4, 4, '!')
    assert.equal(changesMap(d).get('old'), old)
    assert.equal(changesMap(d).size, 2)
    assert.throws(() => decision(copy(d), ['old']), /conflict/i)
    assert.equal(text(d), left ? 'WYQZ!a' : 'YQZW!a')
  }
})

test('legacy endpoint damage survives cleanup while a genuinely erased suggestion is pruned', () => {
  for (const erased of [false, true]) {
    const doc = start('a')
    const t = doc.getText(TEXT_KEY)
    t.insert(0, 'YZ')
    const startPos = relPos(t, 0, 0)
    changesMap(doc).set('old', { type: 'insert', start: startPos, end: erased ? relPos(t, 2, -1) : startPos,
      userId: 'reviewer', ts: 1 })
    if (erased) t.delete(0, 2)
    const d = copy(doc)
    pinLegacyInsertions(d)
    if (!erased) for (const accept of [true, false]) assert.throws(() => decision(d, ['old'], accept), /conflict/i)
    pruneEmptyInsertions(d)
    assert.equal(changesMap(d).has('old'), !erased)
  }
})

for (const [name, bytes] of Object.entries(legacyUpdates)) {
  test('legacy ' + name + ' permits independent decisions, reload and new suggestions', () => {
    const doc = new Y.Doc()
    Y.applyUpdate(doc, Buffer.from(bytes, 'base64'))
    const original = Y.encodeStateAsUpdate(doc)
    pinLegacyInsertions(doc)
    const proposed = text(doc)
    const [a, b] = ids(doc, 'reviewer')
    assert.equal(baseText(doc), 'a')
    assert.deepEqual(Y.encodeStateAsUpdate(doc), original)
    const peer = copy(doc)
    edit(peer, 0, 0, '!')
    assert.equal(checkSuggestionUpdate(doc, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(doc)), 'reviewer'), null)
    for (const accept of [true, false]) {
      const d = copy(doc)
      const undo = decision(d, [a!], accept)
      assert.equal(text(d), accept ? proposed : b ? 'aB' : 'a')
      undoDecision(d, undo)
      assert.equal(text(d), proposed)
      assert.equal(baseText(d), 'a')
      if (b) {
        const other = copy(doc)
        decision(other, [b], accept)
        const cold = copy(other)
        assert.equal(baseText(cold), accept ? 'aB' : 'a')
        decision(cold, [a!])
        assert.equal(text(cold), accept ? 'aB' : 'a')
      }
    }
  })
}

for (const kind of ['cross', 'reverse', 'unrelated']) {
  test('collapsed ' + kind + ' tombstones cannot erase an old proposal', () => {
    const doc = start('a')
    const t = doc.getText(TEXT_KEY)
    t.insert(0, 'X')
    if (kind === 'cross') {
      const peer = copy(doc)
      peer.getText(TEXT_KEY).insert(1, 'Y')
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer))
    } else {
      if (kind === 'unrelated') doc.getMap('other').set('x', 1)
      t.insert(1, 'Y')
    }
    const startPos = relPos(t, kind === 'reverse' ? 1 : 0, 0)
    const end = relPos(t, kind === 'reverse' ? 1 : 2, -1)
    t.delete(0, 2)
    changesMap(doc).set('old', { type: 'insert', start: startPos, end, userId: 'reviewer', ts: 1 })
    const d = copy(doc)
    const before = Y.encodeStateAsUpdate(d)
    pruneEmptyInsertions(d)
    for (const accept of [true, false]) assert.throws(() => decision(d, ['old'], accept), /conflict/i)
    assert.deepEqual(Y.encodeStateAsUpdate(d), before)
  })
}

test('an independent withdrawal protects every character of an ambiguous legacy range', () => {
  const doc = start('a')
  const t = doc.getText(TEXT_KEY)
  t.insert(0, 'YZ')
  changesMap(doc).set('old', { type: 'insert', start: relPos(t, 0, 0), end: relPos(t, 2, -1), userId: 'reviewer', ts: 1 })
  t.insert(1, 'Q')
  edit(doc, 4, 4, 'B')
  const other = ids(doc, 'reviewer').find(id => id !== 'old')!
  assert.ok(other)
  assert.throws(() => baseText(doc), /conflict/i)
  const verify = guardWithdrawal(doc, [other])
  decision(doc, [other])
  verify()
  assert.equal(text(doc), 'YQZa')
  assert.throws(() => decision(doc, ['old']), /conflict/i)
  t.delete(1, 1)
  t.insert(1, 'Q')
  assert.throws(verify, /conflict/i)
})

test('a genuinely erased old suggestion extended on either edge can be pruned', () => {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, Buffer.from(legacyUpdates.both, 'base64'))
  doc.getText(TEXT_KEY).delete(0, 3)
  const cold = copy(doc)
  pruneEmptyInsertions(cold)
  assert.equal(changesMap(cold).size, 0)
})

for (const [key, at] of [['left', 2], ['right', 1], ['both', 1]] as const) {
  test('foreign tracked typing splits legacy ' + key + ' across reload and undo', () => {
    const doc = new Y.Doc()
    Y.applyUpdate(doc, Buffer.from(legacyUpdates[key], 'base64'))
    const peer = copy(doc)
    edit(peer, at, at, 'Q', 'second')
    assert.equal(checkSuggestionUpdate(doc, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(doc)), 'second'), null)
    const cold = copy(peer)
    assert.equal(baseText(cold), 'a')
    const selected = ids(cold, 'reviewer')
    assert.equal(selected.length, 2)
    const undo = decision(cold, selected)
    assert.equal(text(cold), 'Qa')
    undoDecision(cold, undo)
    assert.equal(baseText(copy(cold)), 'a')
  })
}

test('independent observers splitting the same ordinary edit converge', () => {
  const initial = start('a')
  edit(initial, 0, 0, 'ABC')
  const a = copy(initial)
  a.getText(TEXT_KEY).insert(1, 'Q')
  const b = copy(a)
  separateUntracked(a)
  separateUntracked(b)
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
  assert.equal(changesMap(a).size, 2)
  assert.equal(baseText(a), 'Qa')
})
