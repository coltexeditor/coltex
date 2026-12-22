import { constants, promises as fs } from 'node:fs'
import os from 'node:os'
import { containerCpuUsec, type ContainerMemory } from '@coltex/shared/cgroup'
import type { CompilerContainer } from './compile-queue.ts'

type Counter = { name: string; at: number; usec: number; used: number }
type Sample = { used: number; cpu: number | null }

export function parseCounter(text: string, now: number): Counter | undefined {
  const fields = text.trim().split(/\s+/)
  if (fields.length !== 4) return
  const [at, usec, used] = fields.slice(1).map(Number)
  if (at == null || usec == null || used == null || !Number.isFinite(at) ||
    !Number.isSafeInteger(usec) || usec < 0 || !Number.isSafeInteger(used) || used < 0) return
  // /proc/uptime is shared by the containers on the same Docker host.
  if (now - at > 15 || at > now + 1) return
  return { name: fields[0]!, at, usec, used }
}

async function readService(service: 'postgres' | 'valkey') {
  const file = await fs.open('/run/coltex-samples/' + service + '/current',
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    if (!(await file.stat()).isFile()) return
    const buffer = Buffer.alloc(256)
    const { bytesRead } = await file.read(buffer)
    if (bytesRead < buffer.length) return parseCounter(buffer.toString('utf8', 0, bytesRead), os.uptime())
  } finally {
    await file.close()
  }
}

export function sampleCounter(current?: Counter, previous?: Counter): Sample | undefined {
  if (!current) return
  const elapsed = current.at - (previous?.at ?? 0)
  const cpu = previous && previous.name === current.name && elapsed > 0 && elapsed <= 25 && current.usec >= previous.usec
    ? (current.usec - previous.usec) / (elapsed * 10_000) : null
  return { used: current.used, cpu }
}

const round = (n: number) => Math.round(n * 100) / 100

export function projectTotals(services: [Sample | undefined, Sample | undefined, Sample | undefined], workers: CompilerContainer[]) {
  const compilerCpus = workers.length && workers.every(w => w.cpus != null && w.cpus > 0)
    ? workers.reduce((sum, w) => sum + w.cpus!, 0) : null
  // The workers report percentages of their own CPU allowances. Convert
  // each to one-core units before adding anything.
  const compilerCorePct = compilerCpus && workers.every(w => w.cpu != null)
    ? round(workers.reduce((sum, w) => sum + w.cpu! * w.cpus!, 0)) : null
  return {
    compilerCpus, compilerCorePct,
    projectCpu: compilerCorePct != null && services.every(s => s?.cpu != null)
      ? round(services.reduce((sum, s) => sum + s!.cpu!, compilerCorePct)) : null,
    projectMem: workers.length && services.every(Boolean)
      ? services.reduce((sum, s) => sum + s!.used, 0) + workers.reduce((sum, w) => sum + w.used, 0) : null,
  }
}

export class ProjectResources {
  private previous: (Counter | undefined)[] = []

  async sample(own: ContainerMemory | undefined, workers: CompilerContainer[]) {
    const [usec, postgres, valkey] = await Promise.all([
      containerCpuUsec(), readService('postgres').catch(() => undefined), readService('valkey').catch(() => undefined),
    ])
    const server = own && usec != null ? { name: 'server', at: performance.now() / 1000, usec, used: own.used } : undefined
    const current = [server, postgres, valkey]
    const [api, db, cache] = current.map((counter, i) => sampleCounter(counter, this.previous[i]))
    this.previous = current
    return projectTotals([api, db, cache], workers)
  }
}
