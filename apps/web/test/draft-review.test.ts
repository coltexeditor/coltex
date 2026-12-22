import assert from 'node:assert/strict'
import { test } from 'node:test'
import { aiReference } from '../src/lib/ai-reference.ts'
import { applyHunks, computeHunks, wordChanges } from '../src/lib/hunks.ts'

test('nearby lines can be accepted independently with the original line endings', () => {
  const base = 'old\r\nkeep\r\nlast'
  const next = 'first\r\nkeep\r\nnew\r\n'
  const { hunks, ops } = computeHunks(base, next, 0)
  assert.deepEqual(hunks.map(h => h.oldStart), [1, 3])
  assert.equal(applyHunks(ops, new Set()), base)
  assert.equal(applyHunks(ops, new Set([0])), 'first\r\nkeep\r\nlast')
  assert.equal(applyHunks(ops, new Set([1])), 'old\r\nkeep\r\nnew\r\n')
  assert.equal(applyHunks(ops, new Set([0, 1])), next)
})

test('whole-file history retains all context and anchors additions at the next line', () => {
  const base = 'start\nend\n'
  const next = 'start\ninserted\nend\n'
  const { hunks } = computeHunks(base, next, Infinity)
  assert.equal(hunks.length, 1)
  assert.equal(hunks[0]!.oldStart, 2)
  assert.deepEqual(hunks[0]!.lines.map(l => l.text), ['start', 'inserted', 'end'])
  assert.equal(computeHunks(base, base, Infinity).hunks.length, 0)
  assert.equal(computeHunks('', next).hunks[0]!.oldStart, 1)
  assert.equal(computeHunks(base, '').hunks[0]!.newStart, 1)
})

test('word emphasis preserves punctuation, spaces and LaTeX exactly', () => {
  const { hunks } = computeHunks('Use  \\cite{smith} here.', 'Use  \\cite{jones} here.')
  const lines = hunks[0]!.lines
  const spans = wordChanges(lines)
  for (const line of lines) assert.equal(spans.get(line)?.map(s => s.text).join(''), line.text)
  assert.deepEqual(lines.map(l => spans.get(l)?.filter(s => s.changed).map(s => s.text)), [['smith'], ['jones']])
})

test('AI file references only link exact project paths and positive line numbers', () => {
  const paths = new Set(['main.tex', 'sections/my chapter.tex'])
  assert.deepEqual(aiReference('main.tex:45', paths), { path: 'main.tex', line: 45 })
  assert.deepEqual(aiReference('sections/my chapter.tex#L4-L7', paths), { path: 'sections/my chapter.tex', line: 4 })
  assert.deepEqual(aiReference('main.tex', paths), { path: 'main.tex' })
  for (const input of ['my chapter.tex', 'main.tex:0', '../main.tex:4', 'https://example.com/main.tex', 'missing.tex']) {
    assert.equal(aiReference(input, paths), undefined)
  }
})
