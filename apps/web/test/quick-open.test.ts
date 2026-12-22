import assert from 'node:assert/strict'
import test from 'node:test'
import { quickOpenQuery } from '../src/lib/quick-open.ts'

const paths = new Set(['main.tex', 'notes:2', 'sections/part one.tex'])
const query = (input: string) => quickOpenQuery(input, paths)

test('quick open keeps the search term separate from the line and supports the current document', () => {
  assert.deepEqual(query(' :42 '), { mode: 'files', search: '', line: 42 })
  assert.deepEqual(query('sections/part one.tex:9'), { mode: 'files', search: 'sections/part one.tex', line: 9 })
  assert.deepEqual(query('part#L22'), { mode: 'files', search: 'part', line: 22 })
  for (const search of ['main.tex', 'notes:2', 'main.tex:0', 'main.tex:-1', 'x:9999999999', 'x:']) {
    assert.deepEqual(query(search), { mode: 'files', search })
  }
})

test('a leading > switches to commands without interpreting the rest as a file', () => {
  assert.deepEqual(query('>'), { mode: 'commands', search: '' })
  assert.deepEqual(query(' >  编译 '), { mode: 'commands', search: '编译' })
  assert.deepEqual(query('>main.tex:4'), { mode: 'commands', search: 'main.tex:4' })
})
