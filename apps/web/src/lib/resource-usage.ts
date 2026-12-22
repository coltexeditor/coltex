import type { AdminStats, MonitorPoint } from '@coltex/shared'

export type MemoryUsage = {
  used: number | null
  limit: number | null
  host?: number
}

/** The server sample already substitutes host RAM for a missing limit. Only
 * the container report tells us whether the server has its own limit. */
export function memoryUsage(stats: Pick<AdminStats, 'containers' | 'host' | 'live' | 'process'>): Record<'server' | 'compiler', MemoryUsage> {
  const server = stats.containers.find(c => c.id === 'server')
  const workers = stats.containers.filter(c => c.id === 'compiler')
  return {
    server: {
      used: server?.used ?? stats.live?.serverMem ?? stats.process.rss,
      limit: server?.limit ?? null,
      host: stats.host.memTotal,
    },
    // As in the history sampler, a single uncapped worker rules out a total quota.
    compiler: workers.length ? {
      used: workers.reduce((sum, c) => sum + c.used, 0),
      limit: workers.every(c => c.limit) ? workers.reduce((sum, c) => sum + c.limit!, 0) : null,
    } : {
      used: stats.live?.compilerMem ?? null,
      limit: stats.live?.compilerMemLimit ?? null,
    },
  }
}

const mb = (bytes: number | null) => bytes === null ? null : bytes / (1024 * 1024)

/** Both memory series use the same unit regardless of changes to quotas. */
export function chartPoint(point: MonitorPoint, metric: 'cpu' | 'memory', project = false) {
  return {
    at: Date.parse(point.at),
    primary: metric === 'cpu'
      ? project ? point.projectCpu ?? null : point.serverCpu
      : mb(project ? point.projectMem ?? null : point.serverMem),
    compiler: metric === 'cpu' ? project ? point.compilerCorePct ?? null : point.compilerCpu : mb(point.compilerMem),
  }
}
