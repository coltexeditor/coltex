import { readFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import type { CredentialStore } from '@earendil-works/pi-ai'
import type { PiRuntimeAction, PiRuntimeStatus } from '@coltex/shared'
import { BadRequestError, ConflictError } from '../../errors.ts'
import type { AiService } from '../service.ts'
import { checkRelease, newer, registrySource, signedRelease, unpack, type Release, type Source } from './artifact.ts'
import { PiProcess } from './process.ts'
import { RUNTIME_API } from './wire.ts'

const bundled = JSON.parse(readFileSync(new URL('../package.json', import.meta.resolve('@earendil-works/pi-agent-core')), 'utf8')).version as string
const stateSchema = z.object({
  current: signedRelease.nullable(),
  previous: signedRelease.nullable(),
  automatic: z.boolean(),
})
type State = z.infer<typeof stateSchema>
type Options = {
  dir: string
  ai: Pick<AiService, 'getSettings' | 'runtime'>
  credentials: CredentialStore
  publicKey?: string
  source?: Source
}
const initial: State = { current: null, previous: null, automatic: false }
const CHECK_INTERVAL_MS = 12 * 60 * 60_000

/** Local deployment state only. Backups never install executable code on a different host. */
export class PiRuntimeManager {
  private options: Options
  private source: Source
  private state = initial
  private latest?: Release
  private upstream?: string
  private checkedAt?: number
  private error?: string
  private busy = false
  private timer?: NodeJS.Timeout
  private closed = false
  private processes = new Set<PiProcess>()
  private writing = Promise.resolve()

  constructor(options: Options) {
    this.options = options
    this.source = options.source ?? registrySource
  }

  private archive(release: Release) { return path.join(this.options.dir, `${release.sha256}.zip`) }
  private get file() { return path.join(this.options.dir, 'state.json') }
  private get scratch() { return path.join(this.options.dir, 'unpacked') }

  status(): PiRuntimeStatus {
    const { current, previous, automatic } = this.state
    return {
      api: RUNTIME_API, bundled, current: this.options.ai.runtime?.version ?? bundled,
      previous: previous?.version ?? (current ? bundled : null),
      compatible: this.latest?.version ?? null, upstream: this.upstream ?? null,
      checkedAt: this.checkedAt ?? null, automatic, enabled: !!this.options.publicKey,
      busy: this.busy, error: this.error ?? null,
    }
  }

  async start() {
    if (!this.options.publicKey) return
    this.busy = true
    const { ai } = this.options
    try {
      // A previous server may have exited before its child's close handler ran.
      await fs.rm(this.scratch, { recursive: true, force: true })
      await fs.mkdir(this.scratch, { recursive: true, mode: 0o700 })
      const saved = await fs.readFile(this.file, 'utf8').catch((e: NodeJS.ErrnoException) => {
        if (e.code !== 'ENOENT') throw e
      })
      if (saved) {
        const state = stateSchema.parse(JSON.parse(saved))
        // A newer ColTex image may already ship a more recent SDK.
        if (state.current && newer(state.current.version, bundled)) {
          const settings = ai.getSettings()
          const runtime = await this.launch(state.current, false)
          if (this.closed || settings !== ai.getSettings() || !runtime.alive) {
            runtime.stop()
            throw new Error('Pi runtime unavailable during startup')
          }
          ai.runtime = runtime
          this.state = state
        } else this.state = { ...state, current: null }
        await this.prune()
      }
      this.schedule(60_000)
    } catch {
      this.error = 'Saved Pi runtime unavailable. Using the bundled runtime.'
      this.state = initial
    } finally {
      this.busy = false
    }
  }

  private async prune() {
    const keep = [this.state.current, this.state.previous].map(r => r?.sha256)
    for (const name of await fs.readdir(this.options.dir).catch(() => [])) {
      if (/^[0-9a-f]{64}\.zip(\.tmp)?$/.test(name) && !keep.includes(name.slice(0, 64))) {
        await fs.rm(path.join(this.options.dir, name), { force: true }).catch(() => {})
      }
    }
  }

  close() {
    this.closed = true
    clearTimeout(this.timer)
    for (const runtime of this.processes) runtime.stop()
  }

  private schedule(delay = CHECK_INTERVAL_MS) {
    clearTimeout(this.timer)
    if (this.closed || !this.state.automatic) return
    this.timer = setTimeout(() => {
      void this.run({ action: 'check' }, true).catch(() => {}).finally(() => this.schedule())
    }, delay)
    this.timer.unref()
  }

  private save(state: State) {
    // A crash notification may arrive while an administrator's change is being saved.
    const write = this.writing.then(async () => {
      const temp = `${this.file}.tmp`
      await fs.writeFile(temp, JSON.stringify(state), { mode: 0o600 })
      await fs.rename(temp, this.file)
      this.state = state
    })
    this.writing = write.catch(() => {})
    return write
  }

  private async launch(input: Release, download: boolean) {
    const { ai, credentials, publicKey } = this.options
    const release = checkRelease(input, publicKey!)
    const archive = this.archive(release)
    const bytes = download ? await this.source.download(release) : await fs.readFile(archive)
    const dir = await fs.mkdtemp(path.join(this.scratch, 'pi-'))
    const cleanup = () => fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    try {
      await unpack(dir, bytes, release, publicKey!)
      if (this.closed) throw new Error('Server stopping')
      if (download) {
        await fs.writeFile(`${archive}.tmp`, bytes, { mode: 0o600 })
        await fs.rename(`${archive}.tmp`, archive)
      }
      let runtime: PiProcess | undefined
      runtime = await PiProcess.start({
        dir, credentials, version: release.version, providers: ai.getSettings().customProviders,
        onExit: () => { if (runtime) this.processes.delete(runtime); void cleanup() },
        onCrash: () => {
          if (!runtime || ai.runtime !== runtime || this.closed) return
          ai.runtime = undefined
          this.error = 'Pi stopped unexpectedly. Switched to the bundled runtime and paused automatic updates.'
          this.state = initial
          this.schedule()
          void this.save(initial).catch(() => {})
        },
      })
      this.processes.add(runtime)
      return runtime
    } catch (error) {
      await cleanup()
      throw error
    }
  }

  private async activate(release: Release | null, download: boolean) {
    const { ai } = this.options
    const old = ai.runtime
    const previous = this.state.current
    const remove = this.state.previous
    const settings = ai.getSettings()
    const next = release ? await this.launch(release, download) : undefined
    try {
      if (this.closed || ai.runtime !== old || settings !== ai.getSettings()) throw new Error('AI configuration changed. Try again.')
      if (next) {
        const { judge, light, strong } = settings.auto
        for (const model of [judge, light, strong]) {
          if (model && !next.getModel(model.provider, model.id)) throw new Error('The new runtime does not support a configured routing model')
        }
      }
      const state = { current: release, previous, automatic: download && this.state.automatic }
      await this.save(state)
      if (this.closed || (next && !next.alive) || ai.runtime !== old || settings !== ai.getSettings()) {
        await this.save(old?.alive ? { current: previous, previous: remove, automatic: false } : initial)
        throw new Error('Pi runtime unavailable during activation')
      }
      ai.runtime = next
      old?.drain()
      if (!state.automatic) this.schedule()
    } catch (error) {
      next?.stop()
      throw error
    }
  }

  async run(action: PiRuntimeAction, scheduled = false): Promise<PiRuntimeStatus> {
    if (this.busy || this.closed) throw new ConflictError('Pi runtime is busy')
    if (!this.options.publicKey) throw new BadRequestError('No trusted Pi runtime signing key configured')
    this.busy = true
    this.error = undefined
    try {
      switch (action.action) {
        case 'check': {
          this.latest = undefined
          this.checkedAt = Date.now()
          const [release, upstream] = await Promise.all([this.source.latest(), this.source.upstream().catch(() => undefined)])
          this.upstream = upstream
          this.latest = checkRelease(release, this.options.publicKey)
          if (scheduled && this.state.automatic && newer(this.latest.version, this.status().current)) await this.activate(this.latest, true)
          break
        }
        case 'automatic':
          await this.save({ ...this.state, automatic: action.enabled })
          this.schedule(5000)
          break
        case 'install':
          if (!this.latest || action.version !== this.latest.version || !newer(action.version, this.status().current)) {
            throw new BadRequestError('Check for a newer compatible Pi runtime first')
          }
          await this.activate(this.latest, true)
          break
        case 'rollback':
          if (!this.status().previous) throw new BadRequestError('No previous Pi runtime')
          await this.activate(this.state.previous, false)
          break
        case 'bundled':
          await this.activate(null, false)
          break
      }
    } catch (error) {
      this.error = error instanceof z.ZodError ? 'Invalid or incompatible Pi release metadata' : error instanceof Error ? error.message : String(error)
      if (action.action !== 'check' && action.action !== 'install' && action.action !== 'rollback') throw error
    } finally {
      if (action.action !== 'automatic') await this.prune()
      this.busy = false
    }
    return this.status()
  }
}
