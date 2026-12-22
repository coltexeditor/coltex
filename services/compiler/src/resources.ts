import os from 'node:os'
import type { Redis } from 'ioredis'
import { containerCpus, containerCpuUsec, containerMemory, type ContainerMemory } from '@coltex/shared/cgroup'
import { COMPILER_RESOURCES_KEY } from '@coltex/shared'

/** How often each worker reports its container's CPU and memory for the admin overview. */
const REPORT_MS = 5000

/**
 * Publish this worker's container CPU and memory to Valkey, where the server
 * reads them (the server has no Docker socket, by design). CPU is the share of
 * the container's CPUs used since the previous report. Entries carry a
 * timestamp so stopped workers drop out.
 */
export function reportResources(connection: Redis, adjustSlots: (memory: ContainerMemory) => number): () => void {
  const field = os.hostname()
  let sending = false
  let stopped = false
  let last: { usec: number; at: number } | undefined
  const report = async () => {
    const memory = await containerMemory()
    if (!memory) return
    // One memory sample per interval for both the scheduler and the admin overview.
    const slots = adjustSlots(memory)
    // Keep adapting to memory pressure even during a Valkey outage, but
    // never queue a backlog of obsolete resource reports.
    if (stopped || sending || connection.status !== 'ready') return
    const usec = await containerCpuUsec()
    const cpus = await containerCpus()
    const at = Date.now()
    let cpu: number | null = null
    if (usec !== undefined && last && at > last.at) cpu = Math.min(100, Math.max(0, ((usec - last.usec) / 1000 / (at - last.at) / cpus) * 100))
    if (usec !== undefined) last = { usec, at }
    // The full edition has the package manuals the assistant can read (texlive_doc).
    const manuals = process.env.COLTEX_EDITION === 'full'
    if (stopped || sending || connection.status !== 'ready') return
    sending = true
    try {
      await connection.hset(COMPILER_RESOURCES_KEY, field, JSON.stringify({ ...memory, cpu, cpus, at, manuals, slots }))
    } finally {
      sending = false
    }
  }
  void report().catch(() => {})
  const timer = setInterval(() => void report().catch(() => {}), REPORT_MS)
  timer.unref()
  return () => {
    stopped = true
    clearInterval(timer)
    void connection.hdel(COMPILER_RESOURCES_KEY, field).catch(() => {})
  }
}
