import { type Job, Queue, QueueEvents } from 'bullmq'
import { Redis } from 'ioredis'
import { customAlphabet } from 'nanoid'
import {
  CLEANUP_QUEUE,
  COMPILE_QUEUE,
  COMPILER_RESOURCES_KEY,
  CompileResult,
  PAGE_QUEUE,
  PAGE_TIMEOUT_MS,
  type PageJob,
  type PageResult,
  PageTask,
  PageReply,
  pageImageKey,
  SYNCTEX_QUEUE,
  SynctexResult,
  TEXLIVE_QUEUE,
  TexLookupResult,
  CompileJob,
  WORD_QUEUE,
  WordJob,
  WordResult,
  type CleanupJob,
  type CompileJobInput,
  type SynctexJob,
  type TexLookupJob,
} from '@coltex/shared'
import { config } from './config.ts'
import { ServiceUnavailableError } from './errors.ts'

const buildSuffix = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 6)
const SYNCTEX_TIMEOUT_MS = 15_000
/** Converting a large PDF manual to text the first time takes a while. */
const TEXLIVE_TIMEOUT_MS = 90_000
/** The compiler stops pandoc after two minutes; this covers the copy and the queue. */
const WORD_TIMEOUT_MS = 180_000

/** Stop waiting immediately and release the listener when either side wins. */
async function withAbort<T>(result: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return result
  let abort: () => void
  const stopped = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason)
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
  })
  try {
    return await Promise.race([result, stopped])
  } finally {
    signal.removeEventListener('abort', abort!)
  }
}

// Keep a small fallback for jobs that finish before their event listeners
// attach. The caller removes the job after reading it. BullMQ reaps orphans.
const transient = { removeOnComplete: { count: 64, age: 300 }, removeOnFail: 100 }

async function consume<T>(job: Job<unknown, T>, events: QueueEvents, timeout: number, signal?: AbortSignal): Promise<T> {
  try {
    return await withAbort(job.waitUntilFinished(events, timeout), signal)
  } finally {
    // A timed-out job may still be running. Never block delivery or
    // cancellation on another round trip to an unavailable queue.
    void job.remove().catch(() => {})
  }
}

export type CompilerContainer = { name: string; used: number; limit: number | null; cpu: number | null; cpus: number | null }

export type QueueStats = {
  workers: number
  /** Builds the workers run at once now (each reports its own). */
  slots: number
  waiting: number
  active: number
  failed: number
  /** Round trip of a Valkey ping, or null when it didn't answer. */
  valkeyMs: number | null
  /** Container memory (and CPU: % of its CPUs, null on the first report) each worker reported in the last 15 s. */
  containers: CompilerContainer[]
}

/** Producer side of the queues served by the compiler worker. */
export class CompileQueue {
  private readonly connection: Redis
  private readonly compileQueue: Queue<CompileJob, CompileResult>
  private readonly synctexQueue: Queue<SynctexJob, SynctexResult>
  private readonly compileEvents: QueueEvents
  private readonly synctexEvents: QueueEvents
  private readonly pageQueue: Queue<PageTask, PageReply>
  private readonly pageEvents: QueueEvents
  private readonly texliveQueue: Queue<TexLookupJob, TexLookupResult>
  private readonly texliveEvents: QueueEvents
  private readonly cleanupQueue: Queue<CleanupJob>
  private readonly wordQueue: Queue<WordJob, WordResult>
  private readonly wordEvents: QueueEvents
  /** Each project's latest build, which the next one waits for (see compile()). */
  private readonly projectTail = new Map<string, Promise<unknown>>()
  /** Told about every finished build (the admin overview records them). */
  onBuild: ((ms: number, status: string) => void) | undefined
  /** Runs before each build, so the compiler reads current files (the S3 driver's local copy). */
  beforeCompile: ((projectId: string) => Promise<void>) | undefined

  constructor(redisUrl: string) {
    this.connection = new Redis(redisUrl, { maxRetriesPerRequest: null })
    // QueueEvents duplicates an ioredis connection internally for blocking
    // reads. Supplying another duplicate here leaks its original socket.
    const connection = this.connection
    const options = { connection, streams: { events: { maxLen: 512 } } }
    this.compileQueue = new Queue(COMPILE_QUEUE, options)
    this.synctexQueue = new Queue(SYNCTEX_QUEUE, options)
    this.pageQueue = new Queue(PAGE_QUEUE, options)
    this.texliveQueue = new Queue(TEXLIVE_QUEUE, options)
    this.cleanupQueue = new Queue(CLEANUP_QUEUE, options)
    this.wordQueue = new Queue(WORD_QUEUE, options)
    this.compileEvents = new QueueEvents(COMPILE_QUEUE, { connection })
    this.synctexEvents = new QueueEvents(SYNCTEX_QUEUE, { connection })
    this.pageEvents = new QueueEvents(PAGE_QUEUE, { connection })
    this.texliveEvents = new QueueEvents(TEXLIVE_QUEUE, { connection })
    this.wordEvents = new QueueEvents(WORD_QUEUE, { connection })
    let nextLog = 0
    const report = (err: Error) => {
      if (Date.now() < nextLog) return
      nextLog = Date.now() + 30_000
      console.warn('Compile queues unavailable:', (err as NodeJS.ErrnoException).code ?? err.name)
    }
    connection.on('error', report)
    for (const queue of [this.compileQueue, this.synctexQueue, this.pageQueue, this.texliveQueue, this.cleanupQueue, this.wordQueue]) queue.on('error', report)
    for (const events of [this.compileEvents, this.synctexEvents, this.pageEvents, this.texliveEvents, this.wordEvents]) events.on('error', report)
  }

  /**
   * Have the compiler remove a deleted project's compile directory and
   * outputs. Not awaited by anyone: the job waits in Valkey if no worker is
   * running and is done when one starts.
   */
  async forget(projectId: string): Promise<void> {
    await this.cleanupQueue.add('cleanup', { projectId }, { removeOnComplete: true, removeOnFail: 100, attempts: 3, backoff: { type: 'exponential', delay: 5000 } })
  }

  /**
   * Build a project. One job per project is in the queue at a time: the
   * compiler builds a project's jobs one after another, and a job waiting for
   * that would hold a slot other projects could use (trial builds of the AI
   * agent next to the author's own).
   */
  compile(input: Omit<CompileJobInput, 'buildId'>, signal?: AbortSignal): Promise<CompileResult> {
    return this.serial(input.projectId, () => this.runCompile(input, signal), signal)
  }

  /** Run after the project's earlier jobs (builds and exports) have finished. */
  private serial<T>(projectId: string, run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const before = this.projectTail.get(projectId) ?? Promise.resolve()
    const result = before.catch(() => {}).then(run)
    this.projectTail.set(projectId, result)
    const settled = () => {
      if (this.projectTail.get(projectId) === result) this.projectTail.delete(projectId)
    }
    result.then(settled, settled)
    if (!signal) return result
    // Stopped while an earlier job of the project runs: answer now; run() then skips it.
    return withAbort(result, signal)
  }

  /** Producer requests have a bounded readiness wait even though workers reconnect indefinitely. */
  private async requireWorker(queue: Pick<Queue, 'getWorkersCount'>, events: QueueEvents) {
    if (this.connection.status !== 'ready') throw new ServiceUnavailableError('Compiler queue unavailable')
    const [workers] = await withAbort(Promise.all([queue.getWorkersCount(), events.waitUntilReady()]),
      AbortSignal.timeout(5000)).catch(() => { throw new ServiceUnavailableError('Compiler queue unavailable') })
    if (workers === 0) throw new ServiceUnavailableError('No compiler worker is running')
  }

  /** Turn a project into a .docx (pandoc, in the compiler); the file is in the outputs directory. */
  word(input: Omit<WordJob, 'exportId'>): Promise<WordResult> {
    return this.serial(input.projectId, async () => {
      await this.requireWorker(this.wordQueue, this.wordEvents)
      await this.beforeCompile?.(input.projectId)
      if (this.connection.status !== 'ready') throw new ServiceUnavailableError('Compiler queue unavailable')
      const exportId = `${Date.now().toString(36)}-${buildSuffix()}`
      const job = await this.wordQueue.add('word', WordJob.parse({ ...input, exportId }), transient)
      return WordResult.parse(await consume(job, this.wordEvents, WORD_TIMEOUT_MS))
    })
  }

  private async runCompile(input: Omit<CompileJobInput, 'buildId'>, signal?: AbortSignal): Promise<CompileResult> {
    signal?.throwIfAborted()
    await this.requireWorker(this.compileQueue, this.compileEvents)
    await this.beforeCompile?.(input.projectId)
    const buildId = `${Date.now().toString(36)}-${buildSuffix()}`
    if (this.connection.status !== 'ready') throw new ServiceUnavailableError('Compiler queue unavailable')
    signal?.throwIfAborted()
    const job = await this.compileQueue.add('compile', CompileJob.parse({ ...input, buildId }), transient)
    const started = Date.now()
    try {
      // Allow some slack on top of the compiler's own timeout for queueing/sync.
      const result = CompileResult.parse(await consume(job, this.compileEvents, config.compileTimeoutMs + 60_000, signal))
      this.sample(started, result.status)
      return result
    } catch (err) {
      this.sample(started, 'error')
      throw err
    }
  }

  private sample(started: number, status: string): void {
    this.onBuild?.(Date.now() - started, status)
  }

  async synctex(input: SynctexJob): Promise<SynctexResult> {
    await this.requireWorker(this.synctexQueue, this.synctexEvents)
    const job = await this.synctexQueue.add('synctex', input, transient)
    return SynctexResult.parse(await consume(job, this.synctexEvents, SYNCTEX_TIMEOUT_MS))
  }

  /** A page of a build as a PNG (for the AI agent to look at the layout). */
  async renderPage(input: Omit<PageJob, 'dpi'> & { dpi?: number }): Promise<PageResult> {
    await this.requireWorker(this.pageQueue, this.pageEvents)
    const job = await this.pageQueue.add('page', PageTask.parse({ ...input, transfer: true }), transient)
    const result = PageReply.parse(await consume(job, this.pageEvents, PAGE_TIMEOUT_MS))
    if (!result.transferred) return result
    const png = await this.connection.getdelBuffer(pageImageKey(job.id!))
    if (!png) throw new ServiceUnavailableError('Rendered page expired')
    return { pages: result.pages, png: png.toString('base64') }
  }

  /** Read or search an installed TeX Live file or package documentation (for the assistant). */
  async texLookup(input: TexLookupJob): Promise<TexLookupResult> {
    await this.requireWorker(this.texliveQueue, this.texliveEvents)
    const job = await this.texliveQueue.add('lookup', input, transient)
    return TexLookupResult.parse(await consume(job, this.texliveEvents, TEXLIVE_TIMEOUT_MS))
  }

  /**
   * Whether a compiler worker has the package manuals (the full edition), so
   * the assistant is offered texlive_doc only where it can find something.
   */
  async hasManuals(): Promise<boolean> {
    const reports = await this.connection.hgetall(COMPILER_RESOURCES_KEY).catch(() => ({}) as Record<string, string>)
    return Object.values(reports).some(json => {
      try {
        const r = JSON.parse(json) as { at: number; manuals?: boolean }
        return Date.now() - r.at < 15_000 && r.manuals === true
      } catch {
        return false
      }
    })
  }

  /** Monitoring history only needs heartbeats, not a client list and job counts. */
  async containers(): Promise<CompilerContainer[]> {
    if (this.connection.status !== 'ready') return []
    return (await this.resources()).containers
  }

  /** Workers online, jobs by state, Valkey latency and the workers' resources, for the admin overview. */
  async stats(): Promise<QueueStats> {
    const pinged = Date.now()
    const valkeyMs = await Promise.race([
      this.connection.ping().then(() => Date.now() - pinged),
      new Promise<null>(r => setTimeout(() => r(null), 2000).unref()),
    ]).catch(() => null)
    if (valkeyMs === null) return { workers: 0, slots: 0, waiting: 0, active: 0, failed: 0, valkeyMs, containers: [] }
    const [workers, counts, resources] = await Promise.all([
      this.compileQueue.getWorkersCount(),
      this.compileQueue.getJobCounts('waiting', 'active', 'failed'),
      this.resources(),
    ])
    return { workers, ...resources, waiting: counts.waiting ?? 0, active: counts.active ?? 0, failed: counts.failed ?? 0, valkeyMs }
  }

  private async resources() {
    const reports = await this.connection.hgetall(COMPILER_RESOURCES_KEY)
    let slots = 0
    const containers = Object.entries(reports).flatMap(([name, json]) => {
      try {
        const r = JSON.parse(json) as { used: number; limit: number | null; cpu?: number | null; cpus?: number; at: number; slots?: number }
        if (Date.now() - r.at >= 15_000) return []
        slots += r.slots ?? 0
        return [{ name, used: r.used, limit: r.limit, cpu: r.cpu ?? null, cpus: r.cpus ?? null }]
      } catch {
        return []
      }
    })
    return { slots, containers }
  }

  async close(): Promise<void> {
    await Promise.all([this.compileEvents.close(), this.synctexEvents.close(), this.pageEvents.close(), this.texliveEvents.close(), this.wordEvents.close()])
    await Promise.all([this.compileQueue.close(), this.synctexQueue.close(), this.pageQueue.close(), this.texliveQueue.close(), this.cleanupQueue.close(), this.wordQueue.close()])
    this.connection.disconnect()
  }
}
