import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { TEXT_KEY, applyTrackedEdits, changesMap, checkSuggestionUpdate, commentsMap, rejectChanges, relPos } from '@coltex/review'
const med = (xs: number[]) => [...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)]
const p95 = (xs: number[]) => [...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*0.95)-1]
function oldBaseText(doc: Y.Doc): string {
  const copy = new Y.Doc({ gc: false }); Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc)); rejectChanges(copy, 'all')
  const text = copy.getText(TEXT_KEY).toString(); copy.destroy(); return text
}
function oldCheck(doc: Y.Doc, update: Uint8Array, userId: string): string | null {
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
  } finally { after.destroy() }
}
let text = ''
for (let i = 0; text.length < 100 * 1024; i++) text += `Line ${i} lorem ipsum dolor sit amet consectetur adipiscing elit ${i % 97}.\n`
const makeDoc = (count: number) => {
  const doc = new Y.Doc(); const yt = doc.getText(TEXT_KEY); yt.insert(0, text)
  const step = Math.max(1, Math.floor(text.length / (count + 2)))
  for (let i = 0; i < count; i++) {
    const at = Math.min(text.length - 4, (i + 1) * step)
    if (i % 2 === 0) changesMap(doc).set(`chg${i}`, { type: 'insert', start: relPos(yt, at, 0), end: relPos(yt, at + 3, -1), userId: 'editor', ts: Date.now() + i })
    else changesMap(doc).set(`chg${i}`, { type: 'delete', at: relPos(yt, at, 0), text: text.slice(at, at + 3), userId: 'editor', ts: Date.now() + i })
  }
  return doc
}
const updateFor = (doc: Y.Doc, tracked: boolean, at = 12) => {
  const client = new Y.Doc(); Y.applyUpdate(client, Y.encodeStateAsUpdate(doc))
  if (tracked) applyTrackedEdits(client, [{ fromA: at, toA: at, insert: 'X' }], 'reviewer', Date.now())
  else client.getText(TEXT_KEY).insert(at, 'X')
  const update = Y.encodeStateAsUpdate(client, Y.encodeStateVector(doc))
  client.destroy()
  return update
}
const out = []
for (const count of [0, 100, 500, 1000]) {
  const doc = makeDoc(count)
  // Sequence of valid updates applied to the server doc, as Hocuspocus does after beforeSync.
  const updates: Uint8Array[] = []
  const sim = new Y.Doc(); Y.applyUpdate(sim, Y.encodeStateAsUpdate(doc))
  for (let i = 0; i < 20; i++) {
    const u = updateFor(sim, true, 12 + i)
    updates.push(u)
    Y.applyUpdate(sim, u)
  }
  const expected = sim.getText(TEXT_KEY).toString()
  sim.destroy()
  const oldTimes: number[] = [], newTimes: number[] = []
  const initial = Y.encodeStateAsUpdate(doc)
  function measure(check: typeof oldCheck) {
    const server = new Y.Doc()
    Y.applyUpdate(server, initial)
    const start = performance.now()
    for (const update of updates) {
      const error = check(server, update, 'reviewer')
      if (error) throw new Error(error)
      Y.applyUpdate(server, update)
    }
    const elapsed = performance.now() - start
    assert.equal(server.getText(TEXT_KEY).toString(), expected)
    server.destroy()
    return elapsed
  }
  for (let round = 0; round < 11; round++) {
    if (round % 2 === 0) oldTimes.push(measure(oldCheck))
    newTimes.push(measure(checkSuggestionUpdate))
    if (round % 2 !== 0) oldTimes.push(measure(oldCheck))
  }
  // Repeated check against one unchanged server state (cache still misses because doc did not advance).
  const fixed = makeDoc(count)
  const u0 = updateFor(fixed, true)
  const oldFixed: number[] = [], newFixed: number[] = []
  for (let i = 0; i < 15; i++) {
    let t = performance.now(); oldCheck(fixed, u0, 'reviewer'); oldFixed.push(performance.now()-t)
    t = performance.now(); checkSuggestionUpdate(fixed, u0, 'reviewer'); newFixed.push(performance.now()-t)
  }
  // Invalid update timing
  const bad = updateFor(fixed, false)
  assert.ok(oldCheck(fixed, bad, 'reviewer'))
  assert.equal(checkSuggestionUpdate(fixed, bad, 'reviewer'), oldCheck(fixed, bad, 'reviewer'))
  const oldBad: number[] = [], newBad: number[] = []
  for (let i = 0; i < 9; i++) {
    let t = performance.now(); oldCheck(fixed, bad, 'reviewer'); oldBad.push(performance.now()-t)
    t = performance.now(); checkSuggestionUpdate(fixed, bad, 'reviewer'); newBad.push(performance.now()-t)
  }
  out.push({
    count,
    applied20: { old: +med(oldTimes).toFixed(2), new: +med(newTimes).toFixed(2), speedup: +(med(oldTimes)/med(newTimes)).toFixed(2) },
    unchangedDoc: { oldP50: +med(oldFixed).toFixed(2), newP50: +med(newFixed).toFixed(2), newP95: +p95(newFixed).toFixed(2) },
    invalid: { oldP50: +med(oldBad).toFixed(2), newP50: +med(newBad).toFixed(2) },
  })
  fixed.destroy(); doc.destroy()
}
console.log(JSON.stringify(out, null, 2))
