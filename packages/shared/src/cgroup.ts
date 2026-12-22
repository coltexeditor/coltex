import fs from 'node:fs/promises'
import os from 'node:os'

export type ContainerMemory = { used: number; limit: number | null }

async function readNumber(file: string): Promise<number | undefined> {
  try {
    const n = Number((await fs.readFile(file, 'utf8')).trim())
    return Number.isFinite(n) ? n : undefined
  } catch {
    return undefined
  }
}

async function statField(file: string, field: string): Promise<number> {
  try {
    const line = (await fs.readFile(file, 'utf8')).split('\n').find(l => l.startsWith(`${field} `))
    return Number(line?.split(' ')[1] ?? 0) || 0
  } catch {
    return 0
  }
}

/** The container's memory as `docker stats` counts it, from cgroup v2 (or v1). */
export async function containerMemory(): Promise<ContainerMemory | undefined> {
  const current = await readNumber('/sys/fs/cgroup/memory.current')
  if (current !== undefined) {
    const max = await fs.readFile('/sys/fs/cgroup/memory.max', 'utf8').then(s => s.trim(), () => 'max')
    const inactive = await statField('/sys/fs/cgroup/memory.stat', 'inactive_file')
    return { used: Math.max(0, current - inactive), limit: max === 'max' ? null : Number(max) || null }
  }
  const usage = await readNumber('/sys/fs/cgroup/memory/memory.usage_in_bytes')
  if (usage === undefined) return undefined
  const limit = await readNumber('/sys/fs/cgroup/memory/memory.limit_in_bytes')
  const inactive = await statField('/sys/fs/cgroup/memory/memory.stat', 'total_inactive_file')
  return { used: Math.max(0, usage - inactive), limit: limit && limit < 2 ** 60 ? limit : null }
}

/** CPU time the container has used, in microseconds (cgroup v2, else v1). */
export async function containerCpuUsec(): Promise<number | undefined> {
  const v2 = await statField('/sys/fs/cgroup/cpu.stat', 'usage_usec')
  if (v2 > 0) return v2
  const v1 = await readNumber('/sys/fs/cgroup/cpuacct/cpuacct.usage')
  return v1 === undefined ? undefined : v1 / 1000
}

/** How many CPUs the container may use: its quota (`--cpus`), else the machine's cores. */
export async function containerCpus(): Promise<number> {
  const max = await fs.readFile('/sys/fs/cgroup/cpu.max', 'utf8').then(s => s.trim().split(/\s+/), () => undefined)
  if (max && max[0] !== 'max') return Number(max[0]) / Number(max[1] ?? 100_000)
  const quota = await readNumber('/sys/fs/cgroup/cpu/cpu.cfs_quota_us')
  const period = await readNumber('/sys/fs/cgroup/cpu/cpu.cfs_period_us')
  if (quota && quota > 0 && period) return quota / period
  return os.availableParallelism()
}
