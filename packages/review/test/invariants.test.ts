import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as Y from 'yjs'
import {
  applyTrackedEdits, baseText, checkSuggestionUpdate, rejectChanges, acceptChanges,
  resolveReview, undoDecision, TEXT_KEY, type DecisionUndo,
} from '../src/index.ts'

function reload(doc: Y.Doc) {
  const next = new Y.Doc()
  Y.applyUpdate(next, Y.encodeStateAsUpdate(doc))
  return next
}

function propose(doc: Y.Doc, fromA: number, toA: number, insert: string, userId: string, label = '') {
  const peer = reload(doc)
  const original = doc.getText(TEXT_KEY).toString()
  applyTrackedEdits(peer, [{ fromA, toA, insert }], userId, 1)
  const update = Y.encodeStateAsUpdate(peer, Y.encodeStateVector(doc))
  assert.equal(checkSuggestionUpdate(doc, update, userId), null, label)
  Y.applyUpdate(doc, update)
  assert.equal(doc.getText(TEXT_KEY).toString(), original.slice(0, fromA) + insert + original.slice(toA), label)
  peer.destroy()
}

test('restored prefix escapes merged insertions and partial rejection is reversible after reload', () => {
  const doc = new Y.Doc()
  doc.getText(TEXT_KEY).insert(0, 'a')
  propose(doc, 0, 0, 'X', 'a')
  propose(doc, 1, 2, 'Y', 'a')
  const copy = reload(doc)
  propose(doc, 1, 1, 'a', 'a')
  rejectChanges(doc, 'all')
  assert.equal(doc.getText(TEXT_KEY).toString(), 'a')
  const undo: DecisionUndo[] = []
  rejectChanges(copy, [resolveReview(copy).changes.find(c => c.type === 'delete')!.id], null, undo)
  const next = reload(copy)
  assert.equal(undoDecision(next, JSON.parse(JSON.stringify(undo))), 1)
  assert.deepEqual(resolveReview(next).changes.filter(c => c.type === 'insert').map(c => c.text), ['XY'])
  rejectChanges(next, 'all')
  assert.equal(next.getText(TEXT_KEY).toString(), 'a')
})

test('different authors keep independent proposals across nested typing and deletion', () => {
  for (const first of ['a', 'b']) {
    const doc = new Y.Doc()
    doc.getText(TEXT_KEY).insert(0, 'aXb')
    propose(doc, 1, 2, '', 'a')
    propose(doc, 0, 2, '', 'b')
    rejectChanges(doc, resolveReview(doc).changes.filter(c => c.userId === first).map(c => c.id))
    assert.equal(doc.getText(TEXT_KEY).toString(), first === 'a' ? 'X' : 'ab')
    rejectChanges(doc, 'all')
    assert.equal(doc.getText(TEXT_KEY).toString(), 'aXb')
    propose(doc, 1, 1, 'AB', 'a')
    propose(doc, 2, 2, '中🙂\n', 'b')
    rejectChanges(doc, resolveReview(doc).changes.filter(c => c.userId === first).map(c => c.id))
    acceptChanges(doc, 'all')
    assert.equal(doc.getText(TEXT_KEY).toString(), first === 'a' ? 'a中🙂\nXb' : 'aABXb')
  }
})

test('seeded edits agree with the original and a plain string model after reload', { timeout: 300000 }, () => {
  for (let seed = 1; seed <= Number(process.env.REVIEW_SEEDS ?? 120); seed++) {
    let n = seed
    const pick = (max: number) => Math.floor(((n = (Math.imul(1664525, n) + 1013904223) >>> 0) / 2 ** 32) * max)
    const initial = 'abXYa中\ncab'
    let model = initial
    const doc = new Y.Doc({ gc: !!(seed % 2) })
    doc.getText(TEXT_KEY).insert(0, initial)
    for (let j = 0; j < 16; j++) {
      const a = pick(model.length + 1)
      const b = Math.min(model.length, a + pick(5))
      const add = ['', 'a', 'ab', 'X', 'Y', '中', '\n'][pick(7)]!
      const user = seed % 3 && pick(2) ? 'b' : 'a'
      propose(doc, a, b, add, user, 'seed ' + seed + ' step ' + j)
      model = model.slice(0, a) + add + model.slice(b)
      assert.equal(doc.getText(TEXT_KEY).toString(), model)
    }
    const copy = reload(doc)
    const ids = resolveReview(copy).changes.filter(() => pick(2)).map(c => c.id)
    const undo: DecisionUndo[] = []
    rejectChanges(copy, seed % 2 ? ids : 'all', null, undo)
    assert.equal(undoDecision(copy, undo), undo.length, 'seed ' + seed)
    const ordered = (d: Y.Doc) => resolveReview(d).changes.sort((a, b) => a.id.localeCompare(b.id))
    assert.deepEqual(ordered(copy), ordered(doc), 'seed ' + seed)
    assert.equal(baseText(doc), initial, 'seed ' + seed)
    rejectChanges(copy, 'all')
    assert.equal(copy.getText(TEXT_KEY).toString(), initial, 'seed ' + seed)
    acceptChanges(doc, 'all')
    assert.equal(doc.getText(TEXT_KEY).toString(), model)
    doc.destroy()
    copy.destroy()
  }
})

test('undo restores the hidden order inside merged suggestions, including after reload', () => {
  for (const all of [false, true]) for (const nested of [false, true]) {
    const doc = new Y.Doc()
    doc.getText(TEXT_KEY).insert(0, nested ? 'abcde' : 'a')
    if (nested) propose(doc, 1, 5, '', 'first')
    propose(doc, 0, 0, 'Y', 'author')
    if (nested) propose(doc, 1, 1, 'X', 'other')
    propose(doc, 1, nested ? 3 : 2, '中🙂', 'author')
    const before = resolveReview(doc).changes
    const undo: DecisionUndo[] = []
    rejectChanges(doc, all ? 'all' : before.filter(c => c.type === 'insert').map(c => c.id), null, undo)
    const next = reload(doc)
    assert.equal(undoDecision(next, JSON.parse(JSON.stringify(undo))), undo.length)
    const byId = (d: Y.Doc) => resolveReview(d).changes.sort((a, b) => a.id.localeCompare(b.id))
    assert.deepEqual(byId(next), before.sort((a, b) => a.id.localeCompare(b.id)))
    for (const c of before.filter(c => c.type === 'delete')) {
      const copy = reload(next)
      rejectChanges(copy, [c.id])
      assert.equal(copy.getText(TEXT_KEY).toString(), 'Y' + c.text + '中🙂')
      assert.equal(baseText(copy), nested ? 'abcde' : 'a')
      copy.destroy()
    }
    doc.destroy()
    next.destroy()
  }
})
