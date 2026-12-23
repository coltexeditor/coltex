import { fork, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { realpathSync } from 'node:fs'
import type { Agent, AgentEvent, AgentMessage, AgentToolCall, BeforeToolCallResult } from '@earendil-works/pi-agent-core'
import type { AssistantMessage, AuthCheck, AuthInteraction, AuthType, Context, CredentialStore, SimpleStreamOptions } from '@earendil-works/pi-ai'
import { ThinkingLevel, type CustomAiProvider } from '@coltex/shared'
import { RUNTIME_API, Wire, type Catalog, type ChatModel } from './wire.ts'

type Options = {
  dir: string
  version: string
  credentials: CredentialStore
  providers: CustomAiProvider[]
  onCrash: () => void
  onExit?: () => void
}

export type Guard = (call: AgentToolCall) => BeforeToolCallResult | undefined

/** A verified adapter runs with no server environment, no project files and no DB connection.
 * Only the host can run tools; the child never gets an unscoped tool endpoint. */
export class PiProcess {
  readonly version: string
  private child: ChildProcess
  private wire: Wire
  private catalog: Catalog = []
  private ready = false
  private stopped = false
  private active = 0
  private retire = false

  private constructor(options: Options) {
    this.version = options.version
    const dir = realpathSync(options.dir)
    this.child = fork(path.join(dir, 'worker.ts'), [], {
      cwd: dir,
      env: {},
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      execArgv: ['--permission', '--allow-net', `--allow-fs-read=${dir}`],
    })
    const credentials = options.credentials
    this.wire = new Wire(packet => this.child.send(packet), async (command, reply) => {
      if (!this.ready) throw new Error('Pi runtime not ready')
      if (command.method === 'list') return (await credentials.list()).filter(c => !c.providerId.startsWith('web-search:'))
      if (!('provider' in command) || !this.getProvider(command.provider)) throw new Error('Unknown Pi provider')
      const id = command.provider
      switch (command.method) {
        case 'read': return credentials.read(id)
        case 'delete': return credentials.delete(id)
        case 'modify': return credentials.modify(id, credential => reply({ method: 'replace', credential }))
        default: throw new Error('Invalid Pi credential operation')
      }
    })
    this.child.on('message', this.wire.receive)
    const disconnected = () => {
      if (this.stopped) return
      this.stop()
      if (this.ready && !this.retire) options.onCrash()
    }
    this.child.once('close', () => options.onExit?.())
    this.child.once('error', disconnected)
    this.child.once('exit', disconnected)
    this.child.once('disconnect', disconnected)
  }

  static async start(options: Options) {
    const runtime = new PiProcess(options)
    const timer = setTimeout(() => runtime.stop(), 30_000)
    try {
      const info = await runtime.wire.call<{ api: number; version: string }>({ method: 'probe' })
      if (info.api !== RUNTIME_API || info.version !== options.version) throw new Error('Incompatible Pi runtime')
      await runtime.configure(options.providers)
      if (!runtime.catalog.length || runtime.stopped) throw new Error('Pi runtime has no providers')
      runtime.ready = true
      return runtime
    } catch (e) {
      runtime.stop()
      throw e
    } finally {
      clearTimeout(timer)
    }
  }

  get alive() { return !this.stopped }
  get busy() { return this.active > 0 }

  /** New calls use the replacement. In-flight logins, model calls and agent turns keep their process. */
  drain() {
    this.retire = true
    if (!this.busy) this.stop()
  }

  stop() {
    if (this.stopped) return
    this.stopped = true
    this.wire.close()
    this.child.kill('SIGKILL')
  }

  private call: Wire['call'] = async (command, handler, signal) => {
    ++this.active
    try {
      return await this.wire.call(command, handler, signal)
    } finally {
      --this.active
      if (this.retire && !this.busy) this.stop()
    }
  }

  async configure(providers: CustomAiProvider[]) {
    this.catalog = await this.call<Catalog>({ method: 'catalog', providers, levels: ThinkingLevel.options })
  }

  getProviders() {
    return this.catalog.map(p => ({ ...p, getModels: () => p.models }))
  }
  getProvider(id: string) { return this.catalog.find(p => p.id === id) }
  getModel(provider: string, id: string) { return this.getProvider(provider)?.models.find(m => m.id === id) }
  getAvailable() { return this.call<ChatModel[]>({ method: 'available' }) }
  checkAuth(provider: string) { return this.call<AuthCheck | undefined>({ method: 'auth', provider }) }
  apiKey(provider: string) { return this.call<string | undefined>({ method: 'key', provider }) }
  logout(provider: string) { return this.call<void>({ method: 'logout', provider }) }

  login(provider: string, type: AuthType, interaction: AuthInteraction, options: { getDeviceId: () => string; agentName: string }) {
    return this.call<void>({ method: 'login', provider, type, deviceId: options.getDeviceId() }, (event, _, signal) => {
      if (event.method === 'prompt') return interaction.prompt({ ...event.prompt, signal })
      if (event.method === 'notify') return interaction.notify(event.event)
      throw new Error('Unexpected Pi login event')
    }, interaction.signal)
  }

  completeSimple(model: ChatModel, context: Context, options: { signal: AbortSignal; maxRetries?: number; reasoning?: Exclude<ThinkingLevel, 'off'> }) {
    return this.call<AssistantMessage>({ method: 'complete', model, context, maxRetries: options.maxRetries, reasoning: options.reasoning }, undefined, options.signal)
  }

  async prompt(agent: Agent, text: string, messages: AgentMessage[], guard: Guard, emit: (event: AgentEvent) => void, signal: AbortSignal, search?: SimpleStreamOptions, maxRetries?: number) {
    const { model, thinkingLevel, tools } = agent.state
    // Associate each execution with exactly one checked call. Do not let the
    // subprocess change the name or arguments between authorisation and execution.
    const approved = new Map<string, { name: string; args: unknown }>()
    const result = await this.call<AgentMessage[]>({
      method: 'turn', sessionId: agent.sessionId!, text, model, thinkingLevel, messages, nativeSearch: !!search, maxRetries,
      tools: tools.map(({ name, label, description, parameters }) => ({ name, label, description, parameters })),
    }, async (event, _, abort) => {
      switch (event.method) {
        case 'event': return emit(event.event)
        case 'native': return search?.onProviderStreamEvent?.(event.data, model)
        case 'payload': return search?.onPayload?.(event.data, model)
        case 'before': {
          signal.throwIfAborted()
          const decision = guard(event.call)
          if (!decision?.block) approved.set(event.call.id, { name: event.call.name, args: event.args })
          return decision
        }
        case 'execute': {
          signal.throwIfAborted()
          const checked = approved.get(event.id)
          approved.delete(event.id)
          const tool = tools.find(t => t.name === event.name)
          if (!checked || checked.name !== event.name || !tool) throw new Error('Unauthorised tool call')
          return tool.execute(event.id, checked.args, AbortSignal.any([signal, abort]))
        }
        default: throw new Error('Unexpected Pi turn event')
      }
    }, signal)
    agent.state.messages = result
  }
}
