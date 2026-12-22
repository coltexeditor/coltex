import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chartPoint, memoryUsage } from '../src/lib/resource-usage.ts'

const MB = 1024 ** 2
const host = { memTotal: 16384 * MB, memAvailable: 4096 * MB, docker: true, cpus: 4, loadAvg: [1], platform: 'Linux' }
const process = { rss: 40 * MB, heapTotal: 20 * MB, heapUsed: 10 * MB }
const server = { id: 'server' as const, name: 'app', used: 512 * MB, limit: null }
const compiler = { id: 'compiler' as const, name: 'worker', used: 256 * MB, limit: 1024 * MB }

test('the host fallback does not turn into a server quota and worker quotas must cover all workers', () => {
  const current = memoryUsage({ host, process, live: null, containers: [server, compiler, { ...compiler, name: 'worker2' }] })
  assert.equal(current.server.host, host.memTotal)
  assert.equal(current.server.limit, null)
  assert.equal(current.server.used, server.used)
  assert.deepEqual(current.compiler, { used: 512 * MB, limit: 2048 * MB })
  const mixed = memoryUsage({ host, process, live: null, containers: [
    { ...server, limit: host.memTotal }, compiler, { ...compiler, name: 'worker2', limit: null },
  ] })
  assert.equal(mixed.server.limit, host.memTotal)
  assert.deepEqual(mixed.compiler, { used: 512 * MB, limit: null })
  const missing = memoryUsage({ host, process, live: null, containers: [] })
  assert.equal(missing.server.used, process.rss)
  assert.deepEqual(missing.compiler, { used: null, limit: null })
})

test('memory history compares actual MB, preserves gaps and never uses per-service percentages', () => {
  const point = { at: '2026-01-01T01:00:00Z', serverCpu: 0.5, compilerCpu: 12, builds: 0, failedBuilds: 0,
    serverMem: 512 * MB, compilerMem: 256 * MB, serverMemPct: 3.125, compilerMemPct: 25 }
  const at = Date.parse(point.at)
  assert.deepEqual(chartPoint(point, 'memory'), { at, primary: 512, compiler: 256 })
  assert.deepEqual(chartPoint(point, 'cpu', true), { at, primary: null, compiler: null })
  assert.deepEqual(chartPoint({ ...point, projectCpu: 156, compilerCorePct: 48 }, 'cpu', true), { at, primary: 156, compiler: 48 })
  assert.deepEqual(chartPoint({ ...point, projectMem: 840 * MB }, 'memory', true), { at, primary: 840, compiler: 256 })
  assert.deepEqual(chartPoint(point, 'cpu'), { at, primary: 0.5, compiler: 12 })
  assert.deepEqual(chartPoint({ ...point, serverMem: 0, compilerMem: null }, 'memory'), { at, primary: 0, compiler: null })
})
