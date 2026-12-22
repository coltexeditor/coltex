import assert from 'node:assert/strict'
import { test } from 'node:test'
import { activeTab, closeTab, emptyTabs, moveBinaries, reconcile, reorder, visit } from '../src/lib/file-tabs.ts'

const main = { path: 'main.tex', docId: 'a' }
const refs = { path: 'chapters/refs.bib', docId: 'b' }
const figure = { path: 'chapters/figure.png' }
const tabs = visit(visit(visit(emptyTabs, main), refs), figure)

test('tab order and visit order are independent; closing never reopens a closed file', () => {
  const moved = reorder(visit(tabs, main), main.path, figure.path)
  assert.deepEqual(moved.open, [refs, figure, main])
  assert.equal(activeTab(moved), main)
  const closed = closeTab(closeTab(moved, refs.path), main.path)
  assert.equal(activeTab(closed), figure)
  assert.deepEqual(closed.recent, [main, figure, refs])
  assert.equal(activeTab(closeTab(closed, figure.path)), undefined)
})

test('a folder move follows document identity and binary paths; a deleted file is not its replacement', () => {
  const moved = moveBinaries(tabs, 'chapters', 'paper')
  const synced = reconcile(moved, [{ path: 'paper/figure.png', binary: true }], [{ id: 'other', path: 'main.tex' }, { id: 'b', path: 'paper/refs.bib' }])
  assert.deepEqual(synced.open.map(f => f.path), ['paper/refs.bib', 'paper/figure.png'])
  assert.equal(activeTab(synced)?.path, 'paper/figure.png')
  assert.equal(activeTab(reconcile(synced, [], [{ id: 'b', path: 'new.bib' }]))?.path, 'new.bib')
})
