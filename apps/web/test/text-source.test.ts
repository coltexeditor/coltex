import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Text } from '@codemirror/state'
import { textDigest, textSourceString } from '../src/lib/text-source.ts'

test('textSourceString materializes a CodeMirror document lazily and caches it per snapshot', () => {
  let conversions = 0
  const snapshot = { toString() { conversions++; return 'abc\n中文' } } as unknown as Text
  assert.equal(conversions, 0)
  assert.equal(textSourceString(snapshot), 'abc\n中文')
  assert.equal(conversions, 1)
  assert.equal(textSourceString(snapshot), 'abc\n中文')
  assert.equal(conversions, 1)
  assert.equal(textSourceString('plain'), 'plain')
})

test('textDigest stays stable for equal content and changes with edits', () => {
  const a = { toString: () => 'same\ncontent' } as unknown as Text
  const b = { toString: () => 'same\ncontent' } as unknown as Text
  const c = { toString: () => 'same\ncontenu' } as unknown as Text
  const d = { toString: () => 'same\ncontent ' } as unknown as Text
  assert.equal(textDigest(a), textDigest(b))
  assert.notEqual(textDigest(a), textDigest(c))
  assert.notEqual(textDigest(a), textDigest(d))
  assert.notEqual(textDigest(a), textDigest('same\nconten'))
  assert.match(textDigest(''), /^0:/)
})
