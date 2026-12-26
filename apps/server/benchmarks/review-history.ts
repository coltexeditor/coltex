// A bounded, in-memory analogue of the soak's fixed-cell writers. No database.
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import {
  acceptChanges, applyTrackedEdits, changesMap, checkSuggestionUpdate, commentsMap, DecisionReplica,
  guardWithdrawal, prepareDecision, rejectChanges,
  relPos, resolvePos, resolveReview, TEXT_KEY, type ResolvedChange,
} from '@coltex/review'

function timed(fn: () => unknown, n = 3) {
  const samples = Array.from({ length: n }, () => {
    const t = performance.now()
    fn()
    return performance.now() - t
  })
  return samples.sort((a, b) => a - b)[n >> 1]!
}

const format = process.env.REVIEW_FORMAT ?? 'legacy'
assert.ok(['legacy', 'modern', 'mixed'].includes(format), 'Invalid REVIEW_FORMAT')
const doc = new Y.Doc()
const text = doc.getText(TEXT_KEY)
text.insert(0, 'x'.repeat(102400))
let turns = 0
for (const [count, changes, comments] of [[1000,10,10], [15000,100,100], [45000,101,250], [100000,200,500], [200000,300,1000], [400000,300,1000]]) {
  // Stagger adjacent slots across four writers, as in run-soak.
  for (; turns < count; turns++) {
    const slot = 800 + (turns % 4 * 96 + Math.floor(turns / 4) % 96) * 90
    doc.transact(() => {
      text.delete(slot, 90)
      text.insert(slot, String(turns).padEnd(90, 'a'))
    })
  }
  // All suggestions follow the edited region. Keep their identities stable.
  for (let i = changesMap(doc).size; i < changes; i++) {
    const at = 50000 + i * 120
    const start = relPos(text, at, 0)
    // These eight characters belong to one unedited, contiguous Yjs run.
    const item = Y.createRelativePositionFromJSON(start).item!
    const tracked = format === 'modern' || (format === 'mixed' && i % 2 === 0)
    changesMap(doc).set(String(i), { type: 'insert', userId: 'reader', ts: i,
      start, end: relPos(text, at + 8, -1),
      ...(tracked ? { spans: [{ client: item.client, clock: item.clock, length: 8 }] } : {}) })
  }
  const anchor = { start: relPos(text, 0, 0), end: relPos(text, 10, -1) }
  for (let i = commentsMap(doc).size; i < comments; i++) commentsMap(doc).set(String(i), anchor)
  const encoded = Y.encodeStateAsUpdate(doc)
  let items = 0, deleted = 0
  for (let p = text._start; p; p = p.right) { items++; if (p.deleted) deleted++ }
  const reference = () => {
    const value = text.toString()
    const result: ResolvedChange[] = []
    changesMap(doc).forEach((r, id) => {
      assert.equal(r.type, 'insert')
      const from = resolvePos(text, r.start)!, to = resolvePos(text, r.end)!
      result.push({ id, type: 'insert', userId: r.userId, ts: r.ts, from, to, text: value.slice(from, to) })
    })
    return { changes: result, comments: [...commentsMap(doc)].map(([id, r]) =>
      ({ id, from: resolvePos(text, r.start)!, to: resolvePos(text, r.end)! })) }
  }
  assert.deepEqual(resolveReview(doc), reference())
  const baseline = timed(reference, count > 45000 ? 1 : 3)
  const resolve = timed(() => resolveReview(doc), 7)
  const copy = new Y.Doc()
  Y.applyUpdate(copy, encoded)
  assert.deepEqual(resolveReview(copy), resolveReview(doc))
  const at = text.length
  let proposal!: Uint8Array
  copy.once('update', bytes => { proposal = bytes })
  const edit = timed(() => applyTrackedEdits(copy, [{ fromA: at, toA: at, insert: 'r' }], 'reader', 1), 1)
  const live = new Y.Doc()
  Y.applyUpdate(live, encoded)
  const replica = new DecisionReplica()
  const validation = timed(() => assert.equal(checkSuggestionUpdate(live, proposal, 'reader', undefined, replica), null), 1)
  Y.applyUpdate(live, proposal)
  const id = [...changesMap(live).keys()].find(key => !changesMap(doc).has(key))!
  assert.ok(id)
  live.getText(TEXT_KEY).insert(0, 'writer')
  let decisionBytes = 0
  const accept = timed(() => {
    const plan = prepareDecision(live, d => acceptChanges(d, [id]), replica)
    decisionBytes = plan.update.length
    assert.deepEqual(plan.result, [id])
    assert.equal(Y.decodeUpdate(plan.update).ds.clients.has(doc.clientID), false)
  }, 1)
  const withdraw = timed(() => {
    const plan = prepareDecision(live, d => {
      const verify = guardWithdrawal(d, [id])
      rejectChanges(d, [id])
      verify()
    })
    Y.applyUpdate(live, plan.update)
  }, 1)
  assert.equal(live.getText(TEXT_KEY).toString(), 'writer' + text.toString())
  assert.equal(changesMap(live).has(id), false)
  live.destroy()
  copy.getText(TEXT_KEY).insert(0, 'untracked')
  assert.ok(checkSuggestionUpdate(doc, Y.encodeStateAsUpdate(copy, Y.encodeStateVector(doc)), 'reader'))
  assert.deepEqual(Y.encodeStateAsUpdate(doc), encoded)
  copy.destroy()
  const result = { format, count, items, deleted, changes, comments, bytes: encoded.length, baseline, resolve,
    speedup: baseline / resolve, edit, validation, accept, withdraw, decisionBytes, encode: timed(() => Y.encodeStateAsUpdate(doc)) }
  console.log(JSON.stringify(result, (_, n) => typeof n === 'number' ? +n.toFixed(3) : n))
  if (count === 45000 && process.argv.includes('--verify')) assert.ok(result.speedup >= 10, 'Expected at least 10x faster resolution')
  if (count >= Number(process.env.REVIEW_MAX_EDITS)) break
}
doc.destroy()
