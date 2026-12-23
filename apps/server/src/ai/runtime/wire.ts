import type { AgentEvent, AgentMessage, AgentTool, AgentToolCall } from '@earendil-works/pi-agent-core'
import type { Api, AuthEvent, AuthPrompt, AuthType, Context, Credential, Model } from '@earendil-works/pi-ai'
import type { CustomAiProvider, ThinkingLevel } from '@coltex/shared'

/** The version is a contract between independently deployed programs, not a Pi version. */
export const RUNTIME_API = 1
export type ChatModel = Model<Api> & { localService?: CustomAiProvider['localService']; defaultThinking?: ThinkingLevel; levels?: ThinkingLevel[]; clamped?: Record<ThinkingLevel, ThinkingLevel> }
export type Catalog = {
  id: string
  name: string
  auth: { apiKey?: { login: boolean; name: string }; oauth?: { name: string; isSubscription: boolean } }
  models: ChatModel[]
}[]
export type Turn = {
  method: 'turn'
  sessionId: string
  model: ChatModel
  thinkingLevel: ThinkingLevel
  messages: AgentMessage[]
  tools: Omit<AgentTool, 'execute' | 'prepareArguments'>[]
  text: string
  nativeSearch: boolean
  maxRetries?: number
}
export type Command =
  | { method: 'probe' }
  | { method: 'catalog'; providers: CustomAiProvider[]; levels: ThinkingLevel[] }
  | { method: 'available' }
  | { method: 'auth' | 'key' | 'logout'; provider: string }
  | { method: 'login'; provider: string; type: AuthType; deviceId: string }
  | { method: 'complete'; maxRetries?: number; model: ChatModel; context: Context; reasoning?: Exclude<ThinkingLevel, 'off'> }
  | Turn
  | { method: 'read' | 'delete' | 'modify'; provider: string }
  | { method: 'list' }
  | { method: 'replace'; credential?: Credential }
  | { method: 'prompt'; prompt: AuthPrompt }
  | { method: 'notify'; event: AuthEvent }
  | { method: 'event'; event: AgentEvent }
  | { method: 'payload' | 'native'; data: unknown }
  | { method: 'before'; call: AgentToolCall; args: unknown }
  | { method: 'execute'; id: string; name: string }

type Packet =
  | { type: 'call'; id: number; command: Command; parent?: number }
  | { type: 'cancel'; id: number }
  | { type: 'reply'; id: number; value?: unknown; error?: string }

type Invoke = <T>(command: Command, handler?: Handler, signal?: AbortSignal) => Promise<T>
type Handler = (command: Command, reply: Invoke, signal: AbortSignal) => unknown
type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; handler?: Handler }

/** Bidirectional RPC over a private fork IPC channel. Callbacks are scoped to a
 * single in-flight request, never looked up by a session id supplied by Pi. */
export class Wire {
  private counter = 0
  private pending = new Map<number, Pending>()
  private running = new Map<number, AbortController>()
  private send: (packet: Packet) => void
  private handler?: Handler
  private closed = false

  constructor(send: (packet: Packet) => void, handler?: Handler) {
    this.send = send
    this.handler = handler
  }

  call: Invoke = (command, handler, signal) => this.invoke(undefined, command, handler, signal)

  private async invoke<T>(parent: number | undefined, command: Command, handler?: Handler, signal?: AbortSignal): Promise<T> {
    if (this.closed) throw new Error('Pi runtime disconnected')
    signal?.throwIfAborted()
    const id = ++this.counter
    const abort = () => { if (!this.closed) this.send({ type: 'cancel', id }) }
    signal?.addEventListener('abort', abort, { once: true })
    try {
      return await new Promise<unknown>((resolve, reject) => {
        this.pending.set(id, { resolve, reject, handler })
        this.send({ type: 'call', id, command, parent })
      }) as T
    } finally {
      signal?.removeEventListener('abort', abort)
      this.pending.delete(id)
    }
  }

  receive = async (packet: Packet) => {
    if (this.closed) return
    const { id } = packet
    if (packet.type === 'reply') {
      const task = this.pending.get(id)
      if (packet.error !== undefined) task?.reject(new Error(packet.error))
      else task?.resolve(packet.value)
      return
    }
    if (packet.type === 'cancel') {
      this.running.get(id)?.abort()
      return
    }
    const controller = new AbortController()
    this.running.set(id, controller)
    const handler = packet.parent === undefined ? this.handler : this.pending.get(packet.parent)?.handler
    try {
      if (!handler) throw new Error('No active Pi request')
      const reply: Invoke = (command, callback, signal) => this.invoke(id, command, callback, signal)
      const value = await handler(packet.command, reply, controller.signal)
      if (!this.closed) this.send({ type: 'reply', id, value })
    } catch (error) {
      if (!this.closed) this.send({ type: 'reply', id, error: error instanceof Error ? error.message : String(error) })
    } finally {
      this.running.delete(id)
    }
  }

  close() {
    this.closed = true
    for (const task of this.pending.values()) task.reject(new Error('Pi runtime disconnected'))
    for (const controller of this.running.values()) controller.abort()
  }
}
