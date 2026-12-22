import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changeEntries } from '../src/lib/review-changes.ts'

test('replacement decisions pair both IDs without taking a different author or anchor', () => {
  const deleted = { id: 'before', type: 'delete' as const, text: 'old', userId: 'a', from: 5, to: 5, ts: 1 }
  const inserted = { ...deleted, id: 'after', type: 'insert' as const, text: 'new', to: 8, ts: 2 }
  for (const pair of [[deleted, inserted], [inserted, deleted]]) {
    const entries = changeEntries([
      { ...inserted, id: 'peer', userId: 'b' },
      { ...deleted, id: 'elsewhere', from: 7, to: 7 },
      ...pair,
    ])
    assert.deepEqual(entries.map(item => item.ids), [['peer'], ['elsewhere'], ['before', 'after']])
    const change = entries[2]!
    assert.deepEqual([change.deleted, change.inserted, change.from, change.to], ['old', 'new', 5, 8])
  }
})
