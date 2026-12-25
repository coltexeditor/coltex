import { monitorEventLoopDelay, performance } from 'node:perf_hooks'

// Enabled only by the disposable soak stack. Report timings, never content.
const delay = process.env.COLTEX_SOAK_METRICS === '1' ? monitorEventLoopDelay({ resolution: 20 }) : undefined
delay?.enable()
let previous = performance.eventLoopUtilization()
let totals: Record<string, number> = {}

export function countSoakEvent(name: string) {
  if (delay) totals[name] = (totals[name] ?? 0) + 1
}

export function startTiming() {
  return delay ? performance.now() : 0
}

export function finishTiming(name: string, start: number) {
  if (!start) return
  const elapsed = performance.now() - start
  totals[name + 'Count'] = (totals[name + 'Count'] ?? 0) + 1
  totals[name + 'Ms'] = (totals[name + 'Ms'] ?? 0) + elapsed
  totals[name + 'MaxMs'] = Math.max(totals[name + 'MaxMs'] ?? 0, elapsed)
}

export function sampleReviewMemory() {
  if (delay) {
    totals.reviewRssMax = Math.max(totals.reviewRssMax ?? 0, process.memoryUsage.rss())
    totals.reviewHeapMax = Math.max(totals.reviewHeapMax ?? 0, process.memoryUsage().heapUsed)
  }
}

export function sampleSoakMetrics() {
  if (!delay) return undefined
  const next = performance.eventLoopUtilization()
  const result = { schema: 2, saveFailure: 0, saveRetry: 0, reviewCleanupFailure: 0, ...totals, utilization: performance.eventLoopUtilization(next, previous).utilization,
    delayP95Ms: delay.percentile(95) / 1e6, delayMaxMs: delay.max / 1e6 }
  previous = next
  delay.reset()
  totals = {}
  return result
}
