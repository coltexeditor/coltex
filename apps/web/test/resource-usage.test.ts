import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chartPoint, resourceValue } from '../src/lib/resource-usage.ts'

const MB = 1024 ** 2
const host = { docker: true, cpus: 8 }
const point = {
  at: '2026-01-01T01:00:00Z', serverCpu: 0.5, compilerCpu: 12, builds: 0, failedBuilds: 0,
  serverMem: 512 * MB, compilerMem: 256 * MB, serverMemPct: 3.125, compilerMemPct: 25,
}
const at = Date.parse(point.at)

test('CPU uses cores for both live and historical readings without scaling Docker totals by host capacity', () => {
  const sample = { ...point, projectCpu: 156, compilerCorePct: 48 }
  assert.deepEqual(resourceValue(sample, 'cpu', host), 1.56)
  assert.deepEqual(chartPoint(sample, 'cpu', host), { at, usage: 1.56 })
  assert.deepEqual(chartPoint(sample, 'cpu', { ...host, docker: false }), { at, usage: 0.04 })
  assert.deepEqual(chartPoint(point, 'cpu', host), { at, usage: null })
  assert.deepEqual(chartPoint({ ...point, projectCpu: 0.01, compilerCorePct: 0 }, 'cpu', host), { at, usage: 0.0001 })
})

test('memory shows project MB once and preserves gaps even when compiler readings exist', () => {
  assert.deepEqual(chartPoint(point, 'memory', { ...host, docker: false }), { at, usage: 512 })
  assert.deepEqual(chartPoint(point, 'memory', host), { at, usage: null })
  assert.deepEqual(chartPoint({ ...point, projectMem: 840 * MB }, 'memory', host), { at, usage: 840 })
  assert.deepEqual(chartPoint({ ...point, projectMem: 0, compilerMem: null }, 'memory', host), { at, usage: 0 })
})
