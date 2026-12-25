import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SoakSeries } from '../benchmarks/validation/soak-windows.ts'

test('soak rolling windows expire independently of cumulative and half-hour latency', () => {
  const series = new SoakSeries()
  assert.equal(series.read(0).p95, null)
  series.add(1, 0)
  series.add(2, 1_740_000)
  series.add(400, 1_800_000)
  const at = series.read(1_800_000)
  assert.equal(at.n, 3)
  assert.equal(at.last60s.n, 1)
  assert.equal(at.last60s.p95, 400)
  assert.equal(at.last300s.n, 2)
  assert.deepEqual(series.halfHours().map(x => [x.startMinute, x.n]), [[0, 2], [30, 1]])
  assert.equal(series.read(2_100_000).last300s.n, 0)
  assert.equal(series.read(2_100_000).max, 400)
})
