import { readFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import type { CredentialStore } from '@earendil-works/pi-ai'
import type { PiComparison, PiRuntimeAction, PiRuntimeStatus } from '@coltex/shared'
import { BadRequestError, ConflictError } from '../../errors.ts'
import type { AiService } from '../service.ts'
import { checkCatalog, checkChannel, checkRelease, newer, registrySource, signedRelease, stableVersion, unpack, type Release, type Source } from './artifact.ts'
import { PiProcess } from './process.ts'
import { RUNTIME_API } from './wire.ts'

const bundled = JSON.parse(readFileSync(new URL('../package.json', import.meta.resolve('@earendil-works/pi-agent-core')), 'utf8')).version as string
// Old image-only selections no longer exist. Never fetch code to migrate them on startup.
const selection = z.union([signedRelease, z.strictObject({ image: z.literal(true), version: stableVersion }).transform(() => null)])
const stateSchema = z.object({
  current: selection.nullable(),
  // An explicit choice of the image version survives a future change of default.
  selectedBundle: stableVersion.optional(),
  automatic: z.boolean(),
})
const cachedChannel = z.object({
  checkedAt: z.number().int().positive().max(8_640_000_000_000_000),
  annotations: z.record(z.string(), z.string()),
})
type State = z.infer<typeof stateSchema>
type Options = {
  dir: string
  ai: Pick<AiService, 'getSettings' | 'runtime'> & Partial<Pick<AiService, 'models'>>
  credentials: CredentialStore
  publicKey?: string
  source?: Source
}
const initial: State = { current: null, automatic: false }
const CHECK_INTERVAL_MS = 12 * 60 * 60_000

/** Local deployment state only. Backups never install executable code on a different host. */
export class PiRuntimeManager {
  private options: Options
  private source: Source
  private versions = new Map<string, Release>()
  private target?: string
  private download?: PiRuntimeStatus['download']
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
  private get indexFile() { return path.join(this.options.dir, 'channel.json') }

  private async restoreChannel(key: string) {
    // The index is expendable. Corruption or a key change must not prevent local recovery.
    try {
      const saved = cachedChannel.parse(JSON.parse(await fs.readFile(this.indexFile, 'utf8')))
      const channel = checkChannel(saved.annotations, key)
      this.latest = channel.latest
      this.versions = channel.versions
      this.checkedAt = saved.checkedAt
    } catch { /* A manual or scheduled check can repopulate the list. */ }
  }

  private async rememberChannel(annotations: Record<string, string>, key: string) {
    const channel = checkChannel(annotations, key)
    const checkedAt = Date.now()
    const temp = this.indexFile + '.tmp'
    await fs.writeFile(temp, JSON.stringify({ annotations, checkedAt }), { mode: 0o600 })
    await fs.rename(temp, this.indexFile)
    this.latest = channel.latest
    this.versions = channel.versions
    this.checkedAt = checkedAt
    return channel.latest
  }

  // Reading status never contacts the registry, even after a restart or a failed check.
  status(): PiRuntimeStatus {
    const { automatic } = this.state
    return {
      api: RUNTIME_API, bundled, versions: [...new Set([bundled, ...this.versions.keys()])],
      current: this.options.ai.runtime?.version ?? bundled,
      compatible: this.latest?.version ?? null, upstream: this.upstream ?? null,
      checkedAt: this.checkedAt ?? null, automatic, enabled: !!this.options.publicKey,
      busy: this.busy, target: this.target, download: this.download, error: this.error ?? null,
    }
  }

  async compare(target: string): Promise<PiComparison> {
    const { ai } = this.options
    const current = this.status().current
    const settings = ai.getSettings()
    const custom = new Set(settings.customProviders.map(p => p.id))
    const catalog = (backend: PiProcess | AiService['models']) => backend.getProviders()
      .filter(p => !custom.has(p.id))
      .map(p => ({ id: p.id, models: p.getModels().map(m => m.id) }))
    if (!ai.models) throw new BadRequestError('No bundled Pi catalog')
    const before = new Map(catalog(ai.runtime ?? ai.models).map(p => [p.id, new Set(p.models)]))
    let next = catalog(ai.models)
    if (target !== bundled) {
      const release = this.versions.get(target)
      if (!release?.catalog) throw new BadRequestError('No model catalog for this version')
      const data = await this.source.catalog(release.catalog)
      next = checkCatalog(data, release.catalog).filter(p => !custom.has(p.id))
    }
    const after = new Map(next.map(p => [p.id, new Set(p.models)]))
    const changes: PiComparison['changes'] = []
    for (const provider of new Set([...before.keys(), ...after.keys()])) {
      const from = before.get(provider)
      const to = after.get(provider)
      const added = [...to ?? []].filter(id => !from?.has(id))
      const removed = [...from ?? []].filter(id => !to?.has(id))
      if (added.length || removed.length || !from || !to) {
        changes.push({ provider, before: from?.size ?? null, after: to?.size ?? null, added, removed })
      }
    }
    const { judge, light, strong } = settings.auto
    const missing = [judge, light, strong].flatMap(m => m && !custom.has(m.provider) && !after.get(m.provider)?.has(m.id)
      ? [m.provider + '/' + m.id] : [])
    return { current, target, changes, missing: [...new Set(missing)] }
  }

  async start(upgrading = false) {
    const { publicKey, ai } = this.options
    if (!publicKey) return
    this.busy = true
    let loaded = false
    try {
      // A previous server may have exited before its child's close handler ran.
      await fs.rm(this.scratch, { recursive: true, force: true })
      await fs.mkdir(this.scratch, { recursive: true, mode: 0o700 })
      await this.restoreChannel(publicKey)
      const saved = await fs.readFile(this.file, 'utf8').catch((e: NodeJS.ErrnoException) => {
        if (e.code !== 'ENOENT') throw e
      })
      if (saved) {
        const raw = JSON.parse(saved)
        const state = stateSchema.parse(raw)
        // Earlier versions recorded a switch back to 1.2.0 as a null selection plus a rollback slot.
        if (raw.current === null && raw.previous && !state.selectedBundle) state.selectedBundle = '1.2.0'
        // A new image can already contain the exact release the administrator chose.
        const nowBundled = state.current?.version === bundled
        if (nowBundled) {
          state.current = null
          state.selectedBundle = bundled
        }
        loaded = true
        if (state.current) {
          // Restore the selected release independently of the new image and the update timer.
          const settings = ai.getSettings()
          const runtime = await this.launch(state.current, false)
          if (this.closed || settings !== ai.getSettings() || !runtime.alive) {
            runtime.stop()
            throw new Error('Pi runtime unavailable during startup')
          }
          ai.runtime = runtime
          this.state = state
        } else if (state.selectedBundle && state.selectedBundle !== bundled) {
          // Only an explicit ColTex upgrade may need to obtain a former image-only selection.
          // Ordinary restarts, including offline restarts, never look for code on the network.
          this.state = state
          if (!upgrading) throw new Error('Selected Pi version is no longer bundled')
          const version = state.selectedBundle
          if (!this.versions.has(version)) await this.rememberChannel(await this.source.channel(), publicKey)
          const release = this.versions.get(version)
          if (!release) throw new Error('Selected Pi version is unavailable')
          await this.activate(release, true)
        } else this.state = state
        // A failed metadata migration must not interrupt an already restored worker.
        if ('previous' in raw || raw.current?.image || nowBundled) await this.save(this.state).catch(() => {
          this.error = 'Could not update the saved Pi runtime settings.'
        })
      } else loaded = true
      this.schedule(60_000)
    } catch {
      this.error = 'Saved Pi runtime unavailable. Using the bundled runtime.'
      this.state = { ...this.state, automatic: false }
    } finally {
      // Do not discard the selected archive on an interrupted start or a state read error.
      if (loaded && !this.closed) await this.prune()
      this.target = undefined
      this.busy = false
    }
  }

  private async prune() {
    // Catalogs are used only for previews. Old releases and interrupted downloads are expendable.
    const keep = this.state.current && this.state.current.sha256 + '.zip'
    for (const name of await fs.readdir(this.options.dir).catch(() => [])) {
      if (name !== keep && (/^[0-9a-f]{64}\.(zip|json)(\.tmp)?$/.test(name) || name === 'channel.json.tmp')) {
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
    const { publicKey } = this.options
    if (!publicKey) throw new Error('No trusted Pi runtime signing key configured')
    const release = checkRelease(input, publicKey)
    const archive = this.archive(release)
    let bytes: Buffer
    if (download) {
      const progress = (received: number) => { this.download = { received, total: release.bytes } }
      progress(0)
      try { bytes = await this.source.download(release, progress) } finally { this.download = undefined }
    } else bytes = await fs.readFile(archive)
    const dir = await fs.mkdtemp(path.join(this.scratch, 'pi-'))
    const cleanup = () => fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    try {
      await unpack(dir, bytes, release, publicKey)
      if (this.closed) throw new Error('Server stopping')
      if (download) {
        await fs.writeFile(`${archive}.tmp`, bytes, { mode: 0o600 })
        await fs.rename(`${archive}.tmp`, archive)
      }
      return await this.startWorker(dir, release.version, cleanup)
    } catch (error) {
      await cleanup()
      throw error
    }
  }

  private async startWorker(dir: string, version: string, cleanup: () => Promise<void>) {
    const { ai, credentials } = this.options
    let runtime: PiProcess | undefined
    runtime = await PiProcess.start({
      dir, credentials, version, providers: ai.getSettings().customProviders,
      onExit: () => { if (runtime) this.processes.delete(runtime); void cleanup() },
      onCrash: () => {
        if (!runtime || ai.runtime !== runtime || this.closed) return
        ai.runtime = undefined
        this.error = 'Pi stopped unexpectedly. Switched to the bundled runtime and paused automatic updates.'
        this.state = initial
        this.schedule()
        // An in-progress switch owns its temporary archive until it commits or fails.
        const idle = !this.busy
        if (idle) this.busy = true
        void this.save(initial).catch(() => {}).finally(async () => {
          if (idle) {
            await this.prune()
            this.busy = false
          }
        })
      },
    })
    this.processes.add(runtime)
    try {
      this.checkModels(runtime)
      return runtime
    } catch (error) {
      runtime.stop()
      throw error
    }
  }

  private checkModels(backend: PiProcess | AiService['models']) {
    const { judge, light, strong } = this.options.ai.getSettings().auto
    for (const model of [judge, light, strong]) {
      if (model && !backend.getModel(model.provider, model.id)) throw new Error('The new runtime does not support a configured routing model')
    }
  }

  private async activate(release: Release | null, keepAutomatic = false) {
    const { ai } = this.options
    this.target = release?.version ?? bundled
    const old = ai.runtime
    const before = this.state
    const settings = ai.getSettings()
    const next = release ? await this.launch(release, true) : undefined
    try {
      if (this.closed || ai.runtime !== old || settings !== ai.getSettings()) throw new Error('AI configuration changed. Try again.')
      if (!next && ai.models) this.checkModels(ai.models)
      const state: State = { current: release, automatic: keepAutomatic && before.automatic }
      if (!release && !keepAutomatic) state.selectedBundle = bundled
      await this.save(state)
      if (this.closed || (next && !next.alive) || ai.runtime !== old || settings !== ai.getSettings()) {
        await this.save(ai.runtime === old ? before : initial)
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
    if (scheduled && !this.state.automatic) return this.status()
    const key = this.options.publicKey
    if (!key && action.action !== 'check') throw new BadRequestError('No trusted Pi runtime signing key configured')
    this.busy = true
    this.error = undefined
    try {
      switch (action.action) {
        case 'check': {
          // npm metadata is informational. Only a verified channel can supply an installer.
          if (!key) {
            this.upstream = await this.source.upstream()
            this.checkedAt = Date.now()
            break
          }
          const [channel, upstream] = await Promise.allSettled([this.source.channel(), this.source.upstream()])
          this.upstream = upstream.status === 'fulfilled' ? upstream.value : undefined
          if (channel.status === 'rejected') throw channel.reason
          const latest = await this.rememberChannel(channel.value, key)
          if (scheduled && this.state.automatic && newer(latest.version, this.status().current)) {
            await this.activate(latest.version === bundled ? null : latest, true)
          }
          break
        }
        case 'automatic':
          await this.save({ ...this.state, automatic: action.enabled })
          this.schedule(5000)
          break
        case 'install': {
          if (action.version === this.status().current) break
          const candidate = this.versions.get(action.version) ?? this.latest
          if (action.version === bundled) await this.activate(null)
          else if (candidate?.version === action.version && (candidate.catalog || newer(action.version, this.status().current))) {
            await this.activate(candidate, candidate.version === this.latest?.version && newer(candidate.version, this.status().current))
          } else throw new BadRequestError('Check for a compatible Pi runtime first')
          break
        }
        case 'bundled':
          await this.activate(null)
          break
      }
    } catch (error) {
      this.error = error instanceof z.ZodError ? 'Invalid or incompatible Pi release metadata' : error instanceof Error ? error.message : String(error)
      if (action.action === 'automatic') throw error
    } finally {
      if (key && (this.target || this.error && !this.state.current)) await this.prune()
      this.target = undefined
      this.busy = false
    }
    return this.status()
  }
}
