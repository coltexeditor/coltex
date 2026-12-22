import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseCounter, projectTotals, sampleCounter } from '../src/project-resources.ts'

test('stale counters, resets, missing reports and the first CPU interval leave gaps', () => {
  const a = parseCounter('db 80 600000 1024', 82)!
  const b = parseCounter('db 90 2600000 2048', 92)!
  assert.equal(parseCounter('db 80 600000 1024', 96), undefined)
  assert.equal(parseCounter('db 80 -5 NaN', 80), undefined)
  assert.equal(sampleCounter(b, a)?.cpu, 20)
  assert.equal(sampleCounter(b)?.cpu, null)
  assert.equal(sampleCounter({ ...b, name: 'replaced' }, a)?.cpu, null)
  assert.equal(sampleCounter({ ...b, usec: 0 }, a)?.cpu, null)
  assert.equal(sampleCounter(a, a)?.cpu, null)
})

test('project totals require four services and use one core as the common unit', () => {
  const one = { name: 'one', used: 40, limit: 400, cpu: 50, cpus: 2 }
  const two = { name: 'two', used: 60, limit: 400, cpu: 20, cpus: 1 }
  const server = { used: 100, cpu: 10 }
  const db = { used: 30, cpu: 5 }
  const cache = { used: 10, cpu: 1 }
  assert.deepEqual(projectTotals([server, db, cache], [one, two]), {
    projectCpu: 136, projectMem: 240, compilerCpus: 3, compilerCorePct: 120,
  })
  assert.equal(projectTotals([server, db, undefined], [one]).projectMem, null)
  assert.equal(projectTotals([server, db, cache], []).projectMem, null)
  assert.equal(projectTotals([server, db, cache], [one, { ...two, cpu: null }]).projectCpu, null)
  assert.equal(projectTotals([server, db, { ...cache, cpu: null }], [one]).projectCpu, null)
})
