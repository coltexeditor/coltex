import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as Y from 'yjs'
import { applyTrackedEdits, changesMap, commentsMap, relPos, TEXT_KEY } from '@coltex/review'
import { decodeReplay, installReplay } from '../benchmarks/validation/soak-replay.ts'
import { cpuProfile, receiptBreakdown, stages } from '../benchmarks/validation/replay-report.ts'
import { valEnv } from '../benchmarks/validation/lib.ts'

function row(a: boolean, other = false) {
  const doc = new Y.Doc()
  const text = doc.getText(TEXT_KEY)
  text.insert(0, Array.from({ length: 1400 }, (_, i) => 'Soak line ' + i + ' with text'.padEnd(70) + '\n').join(''))
  if (a) {
    for (let i = 0; i < 100; i++) {
      const at = 50000 + 50 * i
      applyTrackedEdits(doc, [{ fromA: at, toA: at, insert: ' proposal ' }], other && i === 1 ? 'other' : 'reader', 1)
      commentsMap(doc).set('comment' + i, { start: relPos(text, 0, 0), end: relPos(text, 8, -1) })
    }
  }
  const bytes = Buffer.from(Y.encodeStateAsUpdate(doc))
  doc.destroy()
  return [a ? 'Soak_A_small' : 'Soak_B_large', 'main.tex', bytes.length, bytes.toString('base64')].join('|')
}

test('replay preserves document identities, anchors and unmodified source evidence in either export order', () => {
  const a = row(true), b = row(false)
  const first = decodeReplay(a + '\n' + b), second = decodeReplay(b + '\r\n' + a + '\r\n')
  for (const key of ['a', 'b'] as const) {
    assert.deepEqual(first[key].evidence, second[key].evidence)
    assert.deepEqual(Y.encodeStateAsUpdate(first[key].doc), Y.encodeStateAsUpdate(second[key].doc))
    assert.equal(first[key].threads.length, key === 'a' ? 100 : 0)
    assert.equal(changesMap(first[key].doc).size, key === 'a' ? 100 : 0)
  }
})

test('replay refuses missing, duplicated, corrupt, mismatched and ambiguous author data', () => {
  const a = row(true), b = row(false)
  for (const invalid of [a, b, a + '\n' + a, a + '\n' + b.slice(0, -4), a + '\n' + b + '|',
    a.replace('|main.tex|', '|other.tex|') + '\n' + b, row(true, true) + '\n' + b]) {
    assert.throws(() => decodeReplay(invalid))
  }
})

test('replay refuses an ordinary validation stack before opening Postgres', async () => {
  const fixture = decodeReplay(row(true) + '\n' + row(false))
  const target = { project: 'test', doc: 'test', reviewer: 'test' }
  await assert.rejects(installReplay(valEnv({ project: 'coltex-validation' }), fixture, { a: target, b: target }, 'test'), /fresh diagnostic/)
})

test('replay reports missing intervals separately and weights timings by completed operations', () => {
  const sample = (phase: string, soak?: Record<string, number>) => ({
    phase, elapsedMs: 0, generator: { cpuCores: 0.2 }, workerStats: [{ cpuCores: 0.3 }],
    containers: { process: { soak } },
  })
  const metrics = { utilization: 0.8, delayMaxMs: 30, aWaitCount: 1, aWaitMs: 9, aWaitMaxMs: 9 }
  const stats = stages([sample('start'), sample('soak', metrics), sample('soak'),
    sample('soak', { ...metrics, aWaitCount: 3, aWaitMs: 3, aWaitMaxMs: 1 }), sample('release', metrics)])
  assert.equal(stats.intervals, 3)
  assert.equal(stats.missing, 1)
  assert.deepEqual(stats.missingByPhase, { start: 1, soak: 1 })
  assert.equal(stats.utilization, 0.8)
  assert.equal(stats.generatorCores, 0.5)
  assert.deepEqual(stats.stages.aWait, { count: 4, totalMs: 12, meanMs: 3, maxMs: 9 })
})

test('replay profiles exclude idle samples and downweight bursts and scheduling gaps', () => {
  const profile = cpuProfile({
    startTime: 0, endTime: 100000, cpu: { user: 20000, system: 10000 },
    nodes: ['(idle)', 'readSyncStep1', 'commit'].map((functionName, id) => ({ id, callFrame: { functionName } })),
    samples: [0, 1, 1, 1, 2], timeDeltas: [5000, 2, 3, -1, 40000],
  })
  assert.equal(profile.cores, 0.3)
  assert.equal(profile.weightedActiveUs, 2505)
  assert.equal(profile.percent.readSyncStep1, 0.2)
  assert.equal(profile.percent.commit, 99.8)
})

test('rolling logs count each probe once, including gaps and failures outside timeouts', () => {
  const ack = 'receipt 1 document a: Error: ack timeout'
  const receipt = 'receipt 2 document b: Error: receipt timeout'
  const failure = 'receipt 3 document a: Error: saved cell mismatch'
  assert.deepEqual(receiptBreakdown([ack, ack, receipt, failure, 'unrelated'], 4),
    { aAckTimeout: 1, bReceiptTimeout: 1, aOther: 1, unclassified: 1 })
  assert.throws(() => receiptBreakdown([ack, receipt.replace('2', '1')], 2), /Conflicting/)
  assert.throws(() => receiptBreakdown([ack], 0), /More failed/)
})
