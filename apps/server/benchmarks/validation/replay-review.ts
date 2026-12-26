// Run one local, trusted review revision per process against an offline
// synthetic export. Exercise the client separately from the mixed server run.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { registerHooks } from 'node:module'
import * as Y from 'yjs'

const [, , ref, file] = process.argv
assert(ref && /^[0-9a-f]{7,40}$/.test(ref) && file, 'Supply a local commit and synthetic soak export')
const revision = execFileSync('git', ['rev-parse', '--verify', ref + '^{commit}'], { encoding: 'utf8' }).trim()
const url = import.meta.resolve('@coltex/review')
const source = execFileSync('git', ['show', revision + ':packages/review/src/index.ts'], { encoding: 'utf8' })
let loaded = false
registerHooks({
  load(path, context, next) {
    if (path !== url) return next(path, context)
    loaded = true
    return { shortCircuit: true, format: 'module-typescript', source }
  },
})
const review = await import('@coltex/review')
assert(loaded, 'Unexpected review module')
const { readReplay } = await import('./soak-replay.ts')
const { a, b } = await readReplay(file)
const state = Y.encodeStateAsUpdate(a.doc)
const author = [...review.changesMap(a.doc).values()][0]!.userId
const at = a.text.indexOf('Soak line 1300 with text')
assert(at > 65000)
const prior = new Set(review.changesMap(a.doc).keys())
a.doc.destroy()
b.doc.destroy()

function run(foreign: boolean, cache: boolean) {
  const user = foreign ? author + '-peer' : author
  const client = new Y.Doc(), server = new Y.Doc()
  const replica = cache ? new review.DecisionReplica() : undefined
  const times: Record<string, number> = {}
  function measure<T>(name: string, operation: () => T) {
    const start = performance.now()
    const result = operation()
    times[name] = performance.now() - start
    return result
  }
  try {
    for (const doc of [client, server]) Y.applyUpdate(doc, state)
    for (const [index, offset] of [at, at + 128].entries()) {
      let update!: Uint8Array
      client.once('update', bytes => { update = bytes })
      measure('edit' + index, () => review.applyTrackedEdits(client,
        [{ fromA: offset, toA: offset, insert: ' probe ' }], user, index))
      const before = Y.encodeStateAsUpdate(server)
      assert.equal(measure('validate' + index, () =>
        review.checkSuggestionUpdate(server, update, user, undefined, replica)), null)
      assert.deepEqual(Y.encodeStateAsUpdate(server), before)
      Y.applyUpdate(server, update)
    }
    const ids = [...review.changesMap(server).keys()].filter(id => !prior.has(id))
    assert.equal(ids.length, 2)
    assert.equal(server.getText(review.TEXT_KEY).toString(), client.getText(review.TEXT_KEY).toString())
    const plan = measure('withdraw', () => review.prepareDecision(server, copy => {
      const verify = review.guardWithdrawal(copy, ids)
      const rejected = review.rejectChanges(copy, ids)
      verify()
      return rejected
    }, replica))
    assert.deepEqual(new Set(plan.result), new Set(ids))
    Y.applyUpdate(server, plan.update)
    assert.equal(server.getText(review.TEXT_KEY).toString(), a.text)
    assert.equal(review.changesMap(server).size, a.evidence.changes)
    assert.equal(review.commentsMap(server).size, a.evidence.threads)
    return times
  } finally {
    client.destroy()
    server.destroy()
  }
}

const results = []
for (const [foreign, cache] of [[false, false], [false, true], [true, true]] as const) {
  run(foreign, cache)
  const samples = Array.from({ length: 5 }, () => run(foreign, cache))
  const medianMs = Object.fromEntries(Object.keys(samples[0]!).map(key => {
    const values = samples.map(sample => sample[key]!).sort((x, y) => x - y)
    return [key, Math.round(values[2]! * 100) / 100]
  }))
  results.push({ foreign, cache, medianMs, samples })
}
console.log(JSON.stringify({ revision, fixture: a.evidence, results }, null, 2))
