import { watchTurn, verifyDevice } from '../auth/live.ts'
import crypto from 'node:crypto'
import type { Agent, AgentEvent, AgentMessage, BeforeToolCallResult } from '@earendil-works/pi-agent-core'
import type { AssistantMessage, SimpleStreamOptions, Usage } from '@earendil-works/pi-ai'
import type { AiItem, AiPhase, AiSessionState, AiStreamEvent } from '@coltex/shared'
import { contextTokens } from './compact.ts'
import { SKILLS_SECTION, skillsSection } from './prompt.ts'
import { ConflictError } from '../errors.ts'
import type { AiService, MessagePlan } from './service.ts'
import type { Tier } from './routing.ts'
import type { FailureScope } from './health.ts'
import type { LoadedSkill } from './skills.ts'
import { describeToolCall, withoutPageImages } from './tools.ts'
import { CacheReporting } from './runtime/provider.ts'
import type { Guard } from './runtime/process.ts'

/** Tool calls a model may still try after the limit, refused, before its turn is cut off. */
const OVER_LIMIT_GRACE = 3

type Attempt = { committed: boolean; failure?: { scope: FailureScope; error: string } }
/** Shown when a turn had to be cut off; translated in the web app. */
export const STEP_LIMIT_NOTICE = 'The AI agent stopped at the limit of steps for one message. Send “continue” to let it go on.'

/**
 * The step limit of one message. Past it, tool calls are refused but the turn goes on, so the
 * model reads why and answers the author (ending the turn at once left them without a reply);
 * only a model that keeps calling tools is cut off (`terminate`), and the caller says so.
 */
export function stepLimit(calls: number, max: number): BeforeToolCallResult | undefined {
  if (calls <= max) return undefined
  return {
    block: true,
    reason: "Tool call limit for this message reached. Don't call any more tools: reply to the author now with what you did and what is left to do.",
    terminate: calls > max + OVER_LIMIT_GRACE,
  }
}

export const shortId = () => crypto.randomUUID().slice(0, 12)

/** The SDK separates uncached input, cache reads and cache writes. Output
 * tokens and the Auto classifier's request do not belong in this denominator. */
export function requestCache(usage?: Pick<Usage, 'input' | 'cacheRead' | 'cacheWrite'> & { cacheReadReported?: boolean }) {
  if (!usage || (!usage.cacheRead && !usage.cacheReadReported)) return null
  const { input, cacheRead, cacheWrite } = usage
  const total = input + cacheRead + cacheWrite
  if (![input, cacheRead, cacheWrite, total].every(n => Number.isSafeInteger(n) && n >= 0) || !total) return null
  return { read: cacheRead, input: total }
}

// Pi times one model request with a monotonic clock. Output already
// includes any reported reasoning tokens. Never estimate them from text.
export function outputRate(message: Pick<AssistantMessage, 'stopReason' | 'durationMs'> & { usage?: Pick<Usage, 'output'> }) {
  const { durationMs, stopReason } = message
  const output = message.usage?.output
  if (stopReason !== 'stop' && stopReason !== 'length' && stopReason !== 'toolUse') return null
  if (!durationMs || !Number.isSafeInteger(durationMs) || durationMs < 0 ||
      !output || !Number.isSafeInteger(output) || output < 0) return null
  return output * 1000 / durationMs
}

/** What a conversation starts from when it is reopened. */
export type SavedChat = { id: string; items: AiItem[]; messages: AgentMessage[]; contextTokens: number | null }

/**
 * A conversation with the agent as the panel shows it: items, live events
 * for subscribers, and the agent's events turned into items. The project
 * panel (`AiSession`) and the skills chat (`SkillWorkshop`) build on it.
 */
export abstract class AgentChat {
  readonly id: string
  readonly userId: string
  lastActive = Date.now()
  protected readonly ai: AiService
  /** Usage is counted against this project (null: none, e.g. the skills chat). */
  protected readonly usageProject: string | null
  protected readonly items: AiItem[]
  /** A reopened conversation's transcript, until the agent takes it over. */
  protected restored?: AgentMessage[]
  protected context: number | null
  protected readonly cacheReporting = new CacheReporting()
  protected agent?: Agent
  protected phase: AiPhase = 'working'
  protected setPhase(phase: AiPhase): void {
    if (this.phase === phase) return
    this.phase = phase
    this.emit({ type: 'phase', phase })
  }

  protected running = false
  /** Deleted: nothing is saved any more, even by a reply that was still coming. */
  protected forgotten = false
  /** The skills this person can use here, read at each message. */
  protected skills: LoadedSkill[] = []
  private readonly listeners = new Set<(e: AiStreamEvent) => void>()
  private assistantItem?: { id: string; text: string }

  constructor(ai: AiService, userId: string, usageProject: string | null, saved?: SavedChat) {
    this.ai = ai
    this.userId = userId
    this.usageProject = usageProject
    this.id = saved?.id ?? crypto.randomUUID()
    this.items = saved?.items ?? []
    this.restored = saved?.messages
    this.context = saved?.contextTokens ?? null
  }

  abstract state(): AiSessionState

  // ---- Events ---------------------------------------------------------------

  subscribe(listener: (e: AiStreamEvent) => void): () => void {
    this.listeners.add(listener)
    listener({ type: 'snapshot', state: this.state() })
    return () => this.listeners.delete(listener)
  }

  protected emit(event: AiStreamEvent): void {
    for (const l of this.listeners) l(event)
  }

  protected upsert(item: AiItem): void {
    const i = this.items.findIndex(x => x.id === item.id)
    if (i === -1) this.items.push(item)
    else this.items[i] = item
    this.emit({ type: 'item', item })
  }

  protected notice(level: 'info' | 'success' | 'error', text: string): void {
    this.upsert({ kind: 'notice', id: shortId(), level, text })
  }

  /** The agent's transcript, or the saved one before the agent exists. */
  protected transcript(): AgentMessage[] {
    return this.agent?.state.messages ?? this.restored ?? []
  }

  /** Totals cover the Agent calls in the transcript, not separate routing
   * or summarisation requests. An old summary without a subtotal cannot
   * be reconstructed from the size of its replacement context. */
  protected conversationTokens(): number | null {
    const summary = this.items.findLast(i => i.kind === 'compacted')
    let total = summary ? summary.conversationTokens : 0
    if (total == null) return null
    for (const m of this.transcript()) {
      if (m.role !== 'assistant') continue
      const count = contextTokens(m.usage)
      if (!count || !Number.isSafeInteger(count)) return null
      total += count
    }
    return total
  }

  /** Read the last request only, including on reopening a saved chat. */
  protected lastRequestMetrics() {
    const last = this.transcript().findLast(m => m.role === 'assistant')
    const message = last?.role === 'assistant' ? last : undefined
    return {
      lastRequestCache: requestCache(message?.usage),
      lastRequestOutputRate: message ? outputRate(message) : null,
    }
  }

  /** A connected editor must keep receiving events from this same session. */
  idleBefore(cutoff: number): boolean {
    return !this.isRunning && !this.listeners.size && this.lastActive < cutoff
  }

  get isRunning(): boolean {
    return this.running
  }

  forget(): void {
    this.forgotten = true
    this.abort()
  }

  protected lastTier?: Tier
  private turn?: { controller: AbortController; idle: PromiseWithResolvers<void> }
  private attempt?: Attempt

  /** Acquire the turn before the first await, so Stop and concurrent sends
   * also cover classification, preparing tools and switching models. */
  protected async startTurn(prepare: (signal: AbortSignal) => Promise<() => Promise<void>>, persist: () => Promise<void>): Promise<void> {
    if (this.running) throw new ConflictError('The assistant is still working on the previous message')
    const controller = new AbortController()
    const idle = Promise.withResolvers<void>()
    this.turn = { controller, idle }
    this.lastActive = Date.now()
    this.running = true
    this.emit({ type: 'running', running: true })
    const unwatch = watchTurn(() => this.abort())
    const finish = () => {
      unwatch?.()
      this.turn = undefined
      this.phase = 'working'
      this.running = false
      this.lastActive = Date.now()
      this.emit({ type: 'running', running: false })
      this.emit({ type: 'snapshot', state: this.state() })
      idle.resolve()
    }
    try {
      await verifyDevice()
      const run = await prepare(controller.signal)
      controller.signal.throwIfAborted()
      void run().catch((err: unknown) => {
        if (!controller.signal.aborted) this.notice('error', err instanceof Error ? err.message : String(err))
      }).finally(() => {
        finish()
        void persist()
      })
    } catch (err) {
      finish()
      if (!controller.signal.aborted) throw err
    }
  }

  /** Includes native searches that do not pass through the local tool guard. */
  protected commitAttempt(): void {
    if (this.attempt) this.attempt.committed = true
  }

  protected get maxRetries() {
    // Auto owns the retry budget. Manual chats keep the provider default.
    return this.lastTier ? 0 : undefined
  }

  protected async prompt(agent: Agent, plan: MessagePlan, signal: AbortSignal, guard: Guard,
    configure: () => Promise<{ text: string; search?: SimpleStreamOptions }>): Promise<void> {
    const before = agent.state.messages.slice()
    const routeId = shortId()
    const checked: Guard = call => {
      this.commitAttempt()
      signal.throwIfAborted()
      return guard(call)
    }
    for (;;) {
      signal.throwIfAborted()
      this.lastTier = plan.tier
      agent.state.model = plan.model
      agent.state.thinkingLevel = plan.thinkingLevel
      const { text, search } = await configure()
      signal.throwIfAborted()
      if (plan.tier) {
        const reason = plan.tier === 'light' ? 'a quick answer' : 'this task'
        this.upsert({ kind: 'notice', id: routeId, level: 'info', text: `Auto: ${plan.model.name} for ${reason}` })
      }
      const attempt: Attempt = { committed: false }
      this.attempt = attempt
      try {
        const runtime = this.ai.runtime
        if (runtime) {
          await runtime.prompt(agent, text, withoutPageImages(agent.state.messages), checked, e => this.onAgentEvent(e), signal, search, this.maxRetries)
        } else {
          agent.beforeToolCall = async ({ toolCall }) => checked(toolCall)
          await agent.prompt(text)
        }
      } finally {
        this.attempt = undefined
      }
      if (!attempt.failure || signal.aborted) return
      const next = !attempt.committed && await plan.alternate?.(attempt.failure.scope)
      if (!next) throw new Error(attempt.failure.error)
      // Preserve usage for both requests but never replay the failed user
      // turn or send a failed assistant message to a different model.
      agent.state.messages = before
      plan = next
    }
  }

  abort(): void {
    this.turn?.controller.abort()
    this.agent?.abort()
  }

  async waitForIdle(): Promise<void> {
    await this.turn?.idle.promise
  }

  protected recordUsage(model: { provider: string; id: string }, usage: Usage): void {
    void this.ai.recordUsage({ userId: this.userId, projectId: this.usageProject, provider: model.provider, model: model.id, usage }).catch(() => {})
  }

  /**
   * Put the current list of skills into the prompt: a system message
   * replacing the skills section, only when the list changed since the
   * transcript last said (so the prompt cache survives).
   */
  protected syncSkills(agent: Agent): void {
    const section = skillsSection(this.skills)
    let current: string | null | undefined
    for (const m of agent.state.messages) {
      const value = m.role === 'system' ? (m as { sections?: Record<string, string | null> }).sections?.[SKILLS_SECTION] : undefined
      if (value !== undefined) current = value
    }
    if (current === section) return
    agent.state.messages = [...agent.state.messages, { role: 'system', content: '', sections: { [SKILLS_SECTION]: section }, timestamp: Date.now() } as AgentMessage]
  }

  /** After a tool finished (the project panel refreshes its draft). */
  protected afterTool(_name: string): void {}

  protected onAgentEvent(event: AgentEvent): void {
    switch (event.type) {
      case 'message_start':
        if (event.message.role === 'assistant') this.assistantItem = undefined
        break
      case 'message_update': {
        const e = event.assistantMessageEvent
        if (e.type === 'thinking_start' || e.type === 'thinking_delta') this.setPhase('thinking')
        if (e.type === 'thinking_end') this.setPhase('working')
        if (e.type !== 'text_delta' || !e.delta) break
        this.setPhase('replying')
        this.commitAttempt()
        if (!this.assistantItem) {
          this.assistantItem = { id: shortId(), text: '' }
          this.upsert({ kind: 'assistant', id: this.assistantItem.id, text: '' })
        }
        this.assistantItem.text += e.delta
        this.emit({ type: 'delta', id: this.assistantItem.id, text: e.delta })
        break
      }
      case 'message_end': {
        if (event.message.role !== 'assistant') break
        this.setPhase('working')
        const message = event.message as AssistantMessage
        const text = message.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join('')
        if (text.trim()) {
          const id = this.assistantItem?.id ?? shortId()
          const i = this.items.findIndex(x => x.id === id)
          if (i === -1) this.items.push({ kind: 'assistant', id, text })
          else this.items[i] = { kind: 'assistant', id, text }
          // Clients already have the text from deltas unless the provider didn't stream.
          if (!this.assistantItem || this.assistantItem.text !== text) this.emit({ type: 'item', item: { kind: 'assistant', id, text } })
        }
        this.assistantItem = undefined
        this.cacheReporting.finish(message.usage)
        this.context = contextTokens(message.usage) ?? this.context
        const stopped = this.turn?.controller.signal.aborted || message.stopReason === 'aborted'
        const outcome = stopped ? 'aborted' : message.stopReason === 'error' ? 'error' : 'ok'
        const scope = this.ai.health.outcome(this.agent!.state.model, outcome, message.errorMessage, true)
        if (text || message.content.some(b => b.type === 'toolCall') || outcome !== 'error') this.commitAttempt()
        if (scope && this.attempt) this.attempt.failure = { scope, error: message.errorMessage ?? 'The model request failed' }
        this.recordUsage({ provider: message.provider, id: message.model }, message.usage)
        break
      }
      case 'tool_execution_start':
        this.commitAttempt()
        this.upsert({
          kind: 'tool',
          id: event.toolCallId,
          name: event.toolName,
          label: describeToolCall(event.toolName, (event.args ?? {}) as Record<string, unknown>),
          status: 'running',
        })
        break
      case 'tool_execution_end': {
        const existing = this.items.find(x => x.id === event.toolCallId)
        const output = event.result.content.flatMap((b: { type: string; text?: string }) => (b.type === 'text' ? [b.text ?? ''] : [])).join('')
        const failed = event.isError || event.result.isError
        if (existing?.kind === 'tool') {
          this.upsert({
            ...existing,
            status: failed ? 'error' : 'ok',
            // Errors explain themselves; for compiles the first line is the useful summary.
            result: failed ? output.slice(0, 400) : event.toolName === 'compile' ? output.split('\n')[0] : undefined,
          })
        }
        this.afterTool(event.toolName)
        break
      }
    }
  }
}

const IDLE_TTL_MS = 6 * 60 * 60_000

/** Check just the requested chat on access. Sweep the rest on the server timer. */
export class ChatCache<T extends AgentChat> extends Map<string, T> {
  getActive(key: string): T | undefined {
    const chat = this.get(key)
    if (!chat?.idleBefore(Date.now() - IDLE_TTL_MS)) return chat
    this.delete(key)
    return undefined
  }

  prune(): void {
    const cutoff = Date.now() - IDLE_TTL_MS
    for (const [key, chat] of this) {
      if (chat.idleBefore(cutoff)) this.delete(key)
    }
  }
}
