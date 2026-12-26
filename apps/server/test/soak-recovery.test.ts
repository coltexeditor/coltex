import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SoakRecovery } from '../benchmarks/validation/soak-recovery.ts'

const probe = () => ({ kind: 'autosave' as const, writer: 0, start: performance.now(), slot: 2, document: 'a' as const })

test('late observation needs both stores in one sample and never exposes content', async () => {
  let calls = 0
  const recovery = new SoakRecovery(async () => {
    calls++
    if (calls === 1) throw new Error('unavailable')
    return { disk: calls === 3 ? 'old' : '--private', database: calls === 2 ? 'old' : '--private' }
  }, 5, 2000)
  const watch = recovery.follow(probe(), 'private', () => true)
  const early = recovery.snapshot()
  await watch.done
  assert.equal(calls, 4)
  assert.equal(early.details[0]!.outcome, 'pending')
  const end = recovery.snapshot()
  assert.equal(end.details[0]!.outcome, 'both')
  assert.ok(end.details[0]!.diskMs! <= end.details[0]!.databaseMs!)
  assert.deepEqual(end.counts, { autosave: 1, readErrors: 1, both: 1 })
  assert.ok(!JSON.stringify(end).includes('private'))
})

test('concurrent timeouts share reads, cap details, and never credit a reused slot', async () => {
  let current = true, reads = 0
  const recovery = new SoakRecovery(async () => {
    reads++
    return { disk: '--ok', database: '--ok' }
  })
  const jobs = Array.from({ length: 70 }, () => recovery.follow(probe(), 'ok', () => current).done)
  current = false
  await Promise.all(jobs)
  assert.equal(reads, 1)
  assert.equal(recovery.snapshot().details.length, 64)
  assert.deepEqual(recovery.snapshot().counts, { autosave: 70, superseded: 70 })
})

test('disk-only observations cannot count as recovered', async () => {
  const recovery = new SoakRecovery(async () => ({ disk: '--ok', database: 'old' }), 5, 40)
  await recovery.follow(probe(), 'ok', () => true).done
  const record = recovery.snapshot().details[0]!
  assert.equal(record.outcome, 'unconfirmed')
  assert.notEqual(record.diskMs, undefined)
  assert.equal(record.databaseMs, undefined)
})
