import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { ProjectTree } from '@coltex/shared'
import { NotFoundError } from '../src/errors.ts'
import { StorageTotals } from '../src/storage/totals.ts'

const tree = (files: number[]): ProjectTree => ({
  files: files.map((size, i) => ({ path: `f${i}.tex`, size, binary: false, modifiedAt: 0 })),
  folders: [],
})

describe('admin storage totals', () => {
  test('scans once, shares concurrent first requests and respects the concurrency limit', async () => {
    let listCalls = 0
    const listTreeCalls: string[] = []
    let active = 0
    let peak = 0
    const totals = new StorageTotals({
      listProjects: async () => {
        listCalls++
        return Array.from({ length: 12 }, (_, i) => ({ id: `p${i}` }))
      },
      store: {
        listTree: async id => {
          listTreeCalls.push(id)
          active++
          peak = Math.max(peak, active)
          await new Promise(r => setTimeout(r, 3))
          active--
          return tree([1, 2, 3])
        },
      },
      concurrency: 4,
      ttlMs: 60_000,
    })
    const results = await Promise.all(Array.from({ length: 5 }, () => totals.get()))
    assert.equal(listCalls, 1)
    assert.equal(listTreeCalls.length, 12)
    assert.ok(peak > 1 && peak <= 4, `peak concurrency ${peak}`)
    for (const result of results) assert.deepEqual(result, { bytes: 72, files: 36 })
    // Fresh calls reuse the snapshot without listing trees again.
    assert.deepEqual(await totals.get(), { bytes: 72, files: 36 })
    assert.equal(listTreeCalls.length, 12)
  })

  test('an expired snapshot is served while one background refresh runs', async () => {
    let now = 1000
    let scans = 0
    let release!: () => void
    const gate = new Promise<void>(r => (release = r))
    const totals = new StorageTotals({
      listProjects: async () => {
        scans++
        return [{ id: 'p' }, { id: 'p2' }]
      },
      store: {
        listTree: async id => {
          if (scans > 1) await gate
          return tree(id === 'p' ? [10] : [20])
        },
      },
      ttlMs: 100,
      now: () => now,
    })
    assert.deepEqual(await totals.get(), { bytes: 30, files: 2 })
    now = 1200
    // First expired caller gets the cached value immediately and starts refreshing.
    const stale = await totals.get()
    assert.deepEqual(stale, { bytes: 30, files: 2 })
    const pending = totals.refresh()
    const again = await totals.get()
    assert.deepEqual(again, { bytes: 30, files: 2 }, 'still serving the last success while scanning')
    release()
    assert.deepEqual(await pending, { bytes: 30, files: 2 })
    // The refreshed snapshot is fresh now and no new scan is started.
    assert.deepEqual(await totals.get(), { bytes: 30, files: 2 })
    assert.equal(scans, 2)
  })

  test('a disappearing file retries its tree without caching a missing project as zero', async () => {
    let failures = 0
    let size = 10
    const totals = new StorageTotals({
      listProjects: async () => [{ id: 'p' }],
      store: {
        listTree: async () => {
          if (failures > 0) {
            failures--
            throw new NotFoundError('File disappeared')
          }
          return tree([size])
        },
      },
    })
    assert.deepEqual(await totals.get(), { bytes: 10, files: 1 })
    size = 9
    failures = 1
    assert.deepEqual(await totals.refresh(), { bytes: 9, files: 1 })
    failures = 2
    await totals.refresh()
    assert.equal(failures, 0)
    assert.deepEqual(await totals.get(), { bytes: 9, files: 1 })
    size = 8
    assert.deepEqual(await totals.refresh(), { bytes: 8, files: 1 })
  })

  test('a failed or incomplete scan is not cached and succeeds on the next request', async () => {
    let listCalls = 0
    let fail = true
    const totals = new StorageTotals({
      listProjects: async () => {
        listCalls++
        return fail ? [{ id: 'p' }, { id: 'missing' }] : [{ id: 'p' }]
      },
      store: {
        listTree: async id => {
          if (id === 'missing') throw new NotFoundError('Project missing has no files')
          if (fail) throw new Error('storage unavailable')
          return tree([5])
        },
      },
    })
    // First call returns partial without caching; the next call retries and succeeds.
    assert.deepEqual(await totals.get(), { bytes: 0, files: 0 })
    fail = false
    assert.deepEqual(await totals.get(), { bytes: 5, files: 1 })
    assert.equal(listCalls, 2)
    // A failure after a cached success keeps the last good value and allows a retry.
    let failAgain = false
    let now = 0
    let size = 7
    const cached = new StorageTotals({
      listProjects: async () => [{ id: 'p' }],
      store: {
        listTree: async () => {
          if (failAgain) throw new Error('temporary')
          return tree([size])
        },
      },
      ttlMs: 50,
      now: () => now,
    })
    assert.deepEqual(await cached.get(), { bytes: 7, files: 1 })
    now = 100
    failAgain = true
    assert.deepEqual(await cached.get(), { bytes: 7, files: 1 })
    assert.deepEqual(await cached.refresh(), { bytes: 0, files: 0 })
    failAgain = false
    size = 9
    assert.deepEqual(await cached.get(), { bytes: 7, files: 1 }, 'still the last success while retrying')
    assert.deepEqual(await cached.refresh(), { bytes: 9, files: 1 })
    assert.deepEqual(await cached.get(), { bytes: 9, files: 1 }, 'the next success replaces the snapshot')
  })
})
