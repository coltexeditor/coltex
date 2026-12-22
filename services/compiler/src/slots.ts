import { containerCpus, containerMemory, type ContainerMemory } from '@coltex/shared/cgroup'

const GiB = 1024 ** 3
/** At most this many builds at once, however large the machine. */
const MAX_SLOTS = 8
/** A build is given about this much memory when counting how many fit. */
const PER_BUILD = GiB
/** Below this much free memory no new build starts until one finishes. */
const LOW_MEMORY = 768 * 1024 ** 2

/**
 * How many builds this worker runs at once. A fixed COMPILE_CONCURRENCY is
 * kept as it is. Otherwise it is one per CPU, as many as fit in the
 * container's memory limit, and it drops to the builds already running while
 * free memory is low, so a busy compiler slows down instead of being killed
 * for running out of memory.
 */
export class Slots {
  private readonly fixed: number | null
  private ceiling = 1
  private active = 0

  constructor(fixed: number | null) {
    this.fixed = fixed
  }

  async initial(): Promise<number> {
    if (this.fixed) return this.fixed
    const cpus = Math.floor(await containerCpus())
    const memory = await containerMemory()
    const fit = memory?.limit ? Math.floor(memory.limit / PER_BUILD) : MAX_SLOTS
    this.ceiling = Math.max(1, Math.min(MAX_SLOTS, cpus, fit))
    return this.ceiling
  }

  track<T>(fn: () => Promise<T>): Promise<T> {
    this.active++
    return fn().finally(() => this.active--)
  }

  /** Re-evaluate from the same cgroup sample used for reporting. */
  allowed(memory: ContainerMemory): number {
    if (this.fixed) return this.fixed
    if (!memory.limit || memory.limit - memory.used >= LOW_MEMORY) return this.ceiling
    return Math.max(1, Math.min(this.ceiling, this.active))
  }

  describe(): string {
    return this.fixed ? `concurrency=${this.fixed}` : `up to ${this.ceiling} builds at once`
  }
}
