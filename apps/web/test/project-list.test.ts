import assert from 'node:assert/strict'
import test from 'node:test'
import type { ProjectSummary } from '@coltex/shared'
import { filterProjects, projectOrder, selectRange } from '../src/lib/project-list.ts'

function paper(id: string, ownerName: string, day: number): ProjectSummary {
  return {
    id, name: `Paper ${id}`, ownerName, ownerId: ownerName, updatedAt: `2026-12-${day}T12:00:00Z`,
    rootFile: 'main.tex', autoRoot: true, engine: 'auto', spellCheckLanguage: '', createdAt: '2026-12-01T12:00:00Z',
    role: 'editor', memberCount: 2, archived: false, trashed: false, tagIds: id === '2' ? ['t'] : [],
  }
}

const papers = [paper('10', 'Ben', 11), paper('2', 'Ada', 12), paper('3', 'Ada', 11)]
const tags = [{ id: 't', name: 'First draft', color: '#112233', projectIds: ['2'] }]
const results = (sort: string | null, query = '') => filterProjects(papers, tags, query, projectOrder(sort), 'en').map(p => p.id)

test('sorting is numeric, falls back to newest first and does not mutate the shared list', () => {
  assert.deepEqual(results('+name'), ['2', '3', '10'])
  assert.deepEqual(results('-name'), ['10', '3', '2'])
  assert.deepEqual(results('-ownerName'), ['10', '2', '3'])
  assert.deepEqual(results('+updatedAt'), ['3', '10', '2'])
  assert.deepEqual(results('bad'), results(null))
  assert.deepEqual(results(null), ['2', '3', '10'])
  assert.deepEqual(papers.map(p => p.id), ['10', '2', '3'])
})

test('search terms match across the project name, owner and personal tags', () => {
  assert.deepEqual(results(null, '  DRAFT  ada Paper '), ['2'])
  assert.deepEqual(results(null, 'Ben draft'), [])
  assert.deepEqual(results(null, '   '), results(null))
})

test('range selection follows visible order in either direction, ignoring missing anchors', () => {
  const before = new Set(['3'])
  assert.deepEqual(selectRange(papers, before, '10', '3'), new Set(['3', '2', '10']))
  assert.deepEqual(selectRange(papers, before, '3', '10'), new Set())
  assert.deepEqual(selectRange(papers, before, '10', 'missing'), new Set(['3', '10']))
  assert.deepEqual(selectRange(papers, before, 'missing', '3'), before)
  assert.deepEqual(before, new Set(['3']))
})
