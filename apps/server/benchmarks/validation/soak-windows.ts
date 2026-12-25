import { createHistogram, monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { round, stats } from './lib.ts'

// Fixed-size cumulative histograms (microseconds). Only raw observations
// from the last five minutes are needed for exact rolling windows.
function histogram() {
  const values = createHistogram({ highest: 3_600_000_000, figures: 3 })
  let sum = 0, max = 0
  return {
    record(ms: number) {
      values.record(Math.max(1, Math.round(ms * 1000)))
      sum += ms
      max = Math.max(max, ms)
    },
    read() {
      const n = values.count
      const percentile = (p: number) => n ? round(values.percentile(p) / 1000) : null
      return { n, p50: percentile(50), p95: percentile(95), p99: percentile(99),
        max: n ? round(max) : null, mean: n ? round(sum / n) : null }
    },
  }
}

export class SoakSeries {
  private readonly total = histogram()
  private readonly blocks = new Map<number, ReturnType<typeof histogram>>()
  private points: { t: number; ms: number }[] = []
  n = 0

  add(ms: number, elapsed: number) {
    const index = Math.floor(elapsed / 1_800_000)
    let block = this.blocks.get(index)
    if (!block) this.blocks.set(index, block = histogram())
    block.record(ms)
    this.total.record(ms)
    this.n++
    this.points.push({ t: elapsed, ms })
  }

  read(elapsed: number) {
    this.points = this.points.filter(p => elapsed - p.t < 300_000)
    return { ...this.total.read(), last60s: stats(this.points.filter(p => elapsed - p.t < 60_000).map(p => p.ms)),
      last300s: stats(this.points.map(p => p.ms)) }
  }

  halfHours() {
    return [...this.blocks].map(([index, block]) => ({ startMinute: index * 30, ...block.read() }))
  }
}

export function generatorMonitor() {
  const delay = monitorEventLoopDelay({ resolution: 20 })
  delay.enable()
  let previous = performance.eventLoopUtilization()
  let cpu = process.cpuUsage()
  let last = performance.now()
  return () => {
    const now = performance.now(), next = performance.eventLoopUtilization(), used = process.cpuUsage()
    const result = { rss: process.memoryUsage().rss, utilization: performance.eventLoopUtilization(next, previous).utilization,
      cpuCores: (used.user + used.system - cpu.user - cpu.system) / (1000 * (now - last)),
      delayP95Ms: delay.percentile(95) / 1e6, delayMaxMs: delay.max / 1e6 }
    delay.reset()
    previous = next
    last = now
    cpu = used
    return result
  }
}
