import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as Y from 'yjs'
import {
  acceptChanges, applyTrackedEdits, changesMap, checkSuggestionUpdate, DecisionReplica, guardWithdrawal,
  prepareDecision, rejectChanges, separateUntracked, TEXT_KEY, undoDecision, type DecisionUndo,
} from '../src/index.ts'

function proposal() {
  const doc = new Y.Doc()
  doc.getText(TEXT_KEY).insert(0, 'a'.repeat(140000))
  const client = new Y.Doc()
  Y.applyUpdate(client, Y.encodeStateAsUpdate(doc))
  const replica = new DecisionReplica()
  let update!: Uint8Array
  client.once('update', bytes => { update = bytes })
  applyTrackedEdits(client, [{ fromA: 100000, toA: 100000, insert: 'test' }], 'reader', 1)
  const id = [...changesMap(client).keys()][0]!
  assert.equal(checkSuggestionUpdate(doc, update, 'reader', undefined, replica), null)
  return { doc, client, replica, id, update }
}

test('single-use decisions catch up ordinary writes and pure deletions before withdrawal', () => {
  for (const action of ['accept', 'withdraw']) {
    const { doc, replica, id, update } = proposal()
    Y.applyUpdate(doc, update)
    doc.getText(TEXT_KEY).insert(0, 'hello')
    doc.getText(TEXT_KEY).delete(12, 3)
    const before = doc.getText(TEXT_KEY).toString()
    const undo: DecisionUndo[] = []
    let reused = false
    const take = replica.take.bind(replica)
    replica.take = source => {
      const copy = take(source)
      reused = !!copy
      return copy
    }
    const plan = prepareDecision(doc, copy => {
      assert.equal(copy.getText(TEXT_KEY).toString(), before)
      if (action === 'accept') return acceptChanges(copy, [id], undefined, undo)
      const verify = guardWithdrawal(copy, [id])
      const ids = rejectChanges(copy, [id], undefined, undo)
      verify()
      return ids
    }, replica)
    assert.ok(reused)
    assert.equal(replica.take(doc), undefined)
    assert.deepEqual(plan.result, [id])
    assert.ok(changesMap(doc).has(id))
    assert.equal(Y.decodeUpdate(plan.update).ds.clients.has(doc.clientID), false)
    Y.applyUpdate(doc, plan.update)
    assert.equal(changesMap(doc).size, 0)
    assert.equal(doc.getText(TEXT_KEY).toString(), action === 'accept' ? before : before.replace('test', ''))
    undoDecision(doc, undo)
    assert.equal(doc.getText(TEXT_KEY).toString(), before)
    assert.ok(changesMap(doc).has(id))
  }
})

test('an unapplied suggestion or different content at the same clocks cannot enter a decision', () => {
  for (const conflict of [false, true]) {
    const { doc, replica, client, id } = proposal()
    if (conflict) {
      const other = new Y.Doc()
      Y.applyUpdate(other, Y.encodeStateAsUpdate(doc))
      other.clientID = client.clientID
      other.getText(TEXT_KEY).insert(100000, 'oops')
      changesMap(other).set(id, changesMap(client).get(id)!)
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(other))
      assert.ok(Y.equalSnapshots(Y.snapshot(doc), Y.snapshot(client)))
    }
    assert.equal(replica.take(new Y.Doc()), undefined)
    assert.equal(replica.take(doc), undefined)
    const plan = prepareDecision(doc, copy => copy.getText(TEXT_KEY).toString(), replica)
    assert.equal(plan.result, doc.getText(TEXT_KEY).toString())
    assert.equal(plan.result.includes('test'), false)
    Y.applyUpdate(doc, plan.update)
  }
})

test('a split inside an intact proposal preserves the untracked text on rejection', () => {
  const { doc, replica, update } = proposal()
  Y.applyUpdate(doc, update)
  let deltas = 0
  doc.getText(TEXT_KEY).observe(event => {
    const tracked = { get delta() { deltas++; return event.delta } } as Y.YTextEvent
    doc.transact(() => separateUntracked(doc, tracked))
  })
  doc.getText(TEXT_KEY).insert(0, 'B')
  assert.equal(deltas, 0)
  doc.getText(TEXT_KEY).insert(100003, 'X')
  assert.equal(deltas, 1)
  assert.equal(changesMap(doc).size, 2)
  const plan = prepareDecision(doc, copy => rejectChanges(copy, 'all'), replica)
  Y.applyUpdate(doc, plan.update)
  assert.equal(doc.getText(TEXT_KEY).toString(), 'B' + 'a'.repeat(100000) + 'X' + 'a'.repeat(40000))
})

test('decision updates include every transaction but omit historical deletions', () => {
  const doc = new Y.Doc()
  const text = doc.getText(TEXT_KEY)
  text.insert(0, 'previous')
  text.delete(0, 8)
  const plan = prepareDecision(doc, copy => {
    const t = copy.getText(TEXT_KEY)
    t.insert(0, 'one')
    t.insert(3, ' two')
    t.delete(0, 1)
  })
  assert.equal(Y.decodeUpdate(plan.update).ds.clients.has(doc.clientID), false)
  Y.applyUpdate(doc, plan.update)
  assert.equal(text.toString(), 'ne two')
})

test('interleaved documents keep two single-use replicas and evict the oldest offer', () => {
  const pool = new DecisionReplica()
  const docs = [proposal(), proposal(), proposal()]
  for (const { doc, update } of docs) {
    assert.equal(checkSuggestionUpdate(doc, update, 'reader', undefined, pool), null)
    Y.applyUpdate(doc, update)
  }
  assert.equal(pool.take(docs[0]!.doc), undefined)
  for (const { doc } of docs.slice(1).reverse()) {
    const copy = pool.take(doc)
    assert.ok(copy)
    assert.deepEqual(Y.encodeStateAsUpdate(copy), Y.encodeStateAsUpdate(doc))
    assert.equal(pool.take(doc), undefined)
    copy.destroy()
  }
})

test('expired offers are destroyed even if the decision arrives after the timer', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { doc, update, replica } = proposal()
  Y.applyUpdate(doc, update)
  t.mock.timers.tick(5001)
  assert.equal(replica.take(doc), undefined)
  const fresh = prepareDecision(doc, d => d.getText(TEXT_KEY).toString(), replica)
  assert.equal(fresh.result, doc.getText(TEXT_KEY).toString())
})

test('a second validation uses an exact isolated source and still refuses plain writes', t => {
  for (const plain of [true, false]) {
    const { doc, update, client, replica } = proposal()
    Y.applyUpdate(doc, update)
    const take = t.mock.method(replica, 'take')
    let next!: Uint8Array
    client.once('update', u => { next = u })
    if (plain) client.getText(TEXT_KEY).insert(100, 'untracked')
    else applyTrackedEdits(client, [{ fromA: 100, toA: 100, insert: 'another' }], 'reader', 2)
    const before = Y.encodeStateAsUpdate(doc)
    const expected = checkSuggestionUpdate(doc, next, 'reader')
    assert.equal(checkSuggestionUpdate(doc, next, 'reader', undefined, replica), expected)
    assert.ok(take.mock.calls[0]?.result)
    assert.equal(!!expected, plain)
    assert.deepEqual(Y.encodeStateAsUpdate(doc), before)
    if (plain) assert.equal(replica.take(doc), undefined)
    else {
      Y.applyUpdate(doc, next)
      assert.equal(replica.take(doc), take.mock.calls[0].result)
    }
  }
})

test('validation falls back when a candidate has different bytes at identical clocks', t => {
  const { doc, client, replica, update } = proposal()
  Y.applyUpdate(doc, update)
  const wrong = new Y.Doc()
  wrong.clientID = doc.clientID
  wrong.getText(TEXT_KEY).insert(0, 'b'.repeat(140000))
  Y.applyUpdate(wrong, update)
  assert.ok(Y.equalSnapshots(Y.snapshot(doc), Y.snapshot(wrong)))
  t.mock.method(replica, 'take', () => wrong)
  let next!: Uint8Array
  client.once('update', u => { next = u })
  applyTrackedEdits(client, [{ fromA: 10, toA: 10, insert: 'ok' }], 'reader', 2)
  assert.equal(checkSuggestionUpdate(doc, next, 'reader', undefined, replica), null)
  assert.ok(wrong.isDestroyed)
  assert.equal(doc.getText(TEXT_KEY).toString().startsWith('aaa'), true)
})
