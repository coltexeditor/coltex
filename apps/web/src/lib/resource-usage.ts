import type { AdminStats, MonitorPoint, ResourceSample } from '@coltex/shared'

type Host = Pick<AdminStats['host'], 'docker' | 'cpus'>
type Metric = 'cpu' | 'memory'

/** Both the live readings and history use cores and MB. Only a standalone
 * server reports its own CPU as a fraction of the machine's available CPUs. */
export function resourceValue(point: MonitorPoint | ResourceSample, metric: Metric, host: Host) {
  if (metric === 'cpu') {
    const percent = host.docker ? point.projectCpu : point.serverCpu == null ? null : point.serverCpu * host.cpus
    return percent == null ? null : percent / 100
  }
  const bytes = host.docker ? point.projectMem : point.serverMem
  return bytes == null ? null : bytes / 1024 ** 2
}

export function chartPoint(point: MonitorPoint, metric: Metric, host: Host) {
  return { at: Date.parse(point.at), usage: resourceValue(point, metric, host) }
}
