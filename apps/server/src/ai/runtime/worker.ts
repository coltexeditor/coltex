/** Standalone adapter. Only this file, wire.ts, provider.ts and their locked Pi dependencies ship in a runtime. */
import { readFileSync } from 'node:fs'
import { Agent, type AgentEvent, type AgentToolResult, type BeforeToolCallResult } from '@earendil-works/pi-agent-core'
import { clampThinkingLevel, createModels, fauxAssistantMessage, fauxProvider, fauxText, getSupportedThinkingLevels, type Api, type Model } from '@earendil-works/pi-ai'
import { builtinProviders } from '@earendil-works/pi-ai/providers/all'
import { CacheReporting, customProvider } from './provider.ts'
import { RUNTIME_API, Wire, type Command, type Turn } from './wire.ts'

const wire = new Wire(packet => process.send!(packet), async (command, reply, signal) => {
  switch (command.method) {
    case 'probe': return probe()
    case 'catalog': {
      requestedLevels = command.levels
      const next = new Set(command.providers.map(p => p.id))
      for (const id of custom) if (!next.has(id)) models.deleteProvider(id)
      for (const p of command.providers) {
        if (!custom.has(p.id) && models.getProvider(p.id)) throw new Error('Conflicting provider id')
        models.setProvider(customProvider(p))
      }
      custom = next
      return models.getProviders().map(p => ({
        id: p.id, name: p.name,
        auth: {
          apiKey: p.auth.apiKey && { login: !!p.auth.apiKey.login, name: p.auth.apiKey.name },
          oauth: p.auth.oauth && { name: p.auth.oauth.name, isSubscription: !!p.auth.oauth.isSubscription },
        },
        models: p.getModels().map(describe),
      }))
    }
    case 'available': return (await models.getAvailable()).map(describe)
    case 'auth': return models.checkAuth(command.provider)
    case 'key': return (await models.getAuth(command.provider))?.auth.apiKey
    case 'logout': return models.logout(command.provider)
    case 'login': {
      await models.login(command.provider, command.type, {
        signal,
        prompt: ({ signal: promptSignal, ...prompt }) => reply<string>({ method: 'prompt', prompt }, undefined, promptSignal),
        notify: event => reply<void>({ method: 'notify', event }),
      }, { agentName: 'ColTex', getDeviceId: () => command.deviceId })
      return
    }
    case 'complete': return models.completeSimple(command.model, command.context, { signal, reasoning: command.reasoning, maxRetries: command.maxRetries })
    case 'turn': return turn(command, reply, signal)
    default: throw new Error('Unsupported Pi operation')
  }
})

const models = createModels({ credentials: {
  read: provider => wire.call({ method: 'read', provider }),
  list: () => wire.call({ method: 'list' }),
  delete: provider => wire.call({ method: 'delete', provider }),
  // The parent holds the per-provider database lock until the callback returns.
  modify: (provider, fn) => wire.call({ method: 'modify', provider }, request => {
    if (request.method !== 'replace') throw new Error('Invalid credential callback')
    return fn(request.credential)
  }),
} })
for (const provider of builtinProviders()) models.setProvider(provider)
let custom = new Set<string>()

let requestedLevels: Turn['thinkingLevel'][] = []
function describe(model: Model<Api>) {
  const levels = getSupportedThinkingLevels(model)
  if (levels.some(level => !requestedLevels.includes(level))) throw new Error('Unsupported Pi thinking level')
  const clamped = Object.fromEntries(requestedLevels.map(level => [level, clampThinkingLevel(model, level)]))
  return { ...model, levels, clamped }
}

async function probe() {
  const versions = ['pi-ai', 'pi-agent-core'].map(name => {
    const path = new URL('../package.json', import.meta.resolve(`@earendil-works/${name}`))
    return JSON.parse(readFileSync(path, 'utf8')).version as string
  })
  if (versions[0] !== versions[1] || !models.getProviders().length) throw new Error('Incomplete Pi runtime')
  // Local-only health check: no stored credentials, network, project or real model.
  const test = createModels()
  const faux = fauxProvider({ provider: 'probe', models: [{ id: 'health' }] })
  test.setProvider(faux.provider)
  faux.setResponses([fauxAssistantMessage(fauxText('ready'))])
  const agent = new Agent({ initialState: { model: test.getModel('probe', 'health')! }, streamFn: (m, c, o) => test.streamSimple(m, c, o) })
  await agent.prompt('check')
  const last = agent.state.messages.at(-1)
  if (last?.role !== 'assistant' || last.content[0]?.type !== 'text' || last.content[0].text !== 'ready') throw new Error('Pi health check failed')
  return { api: RUNTIME_API, version: versions[0] }
}

async function turn(command: Turn, reply: Wire['call'], signal: AbortSignal) {
  const { model, messages, thinkingLevel, tools, sessionId, nativeSearch } = command
  const cache = new CacheReporting()
  const agent = new Agent({
    initialState: { model, messages, thinkingLevel, tools: tools.map(tool => ({
      ...tool,
      execute: (id, _params, abort) => reply<AgentToolResult>({ method: 'execute', id, name: tool.name }, undefined, abort),
    })) },
    sessionId,
    toolExecution: 'sequential',
    beforeToolCall: ({ toolCall, args }) => reply<BeforeToolCallResult | undefined>({ method: 'before', call: toolCall, args }),
    streamFn: (m, context, options) => models.streamSimple(m, context, { ...options, maxRetries: command.maxRetries }),
    onPayload: nativeSearch ? payload => reply({ method: 'payload', data: payload }) : undefined,
    onProviderStreamEvent: data => {
      cache.observe(data)
      if (nativeSearch) return reply<void>({ method: 'native', data })
    },
  })
  agent.subscribe(async event => {
    if (event.type === 'message_end' && event.message.role === 'assistant') cache.finish(event.message.usage)
    // Sending a growing partial message with every token would be quadratic.
    if (event.type === 'message_update') {
      const e = event.assistantMessageEvent
      // Send phase boundaries only, never reasoning text or partial messages.
      if (e.type === 'thinking_start' || e.type === 'thinking_end') {
        event = { type: 'message_update', assistantMessageEvent: { type: e.type } } as AgentEvent
      } else if (e.type === 'text_delta') {
        event = { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: e.delta } } as AgentEvent
      } else return
    } else if (!['message_start', 'message_end', 'tool_execution_start', 'tool_execution_end'].includes(event.type)) return
    await reply<void>({ method: 'event', event })
  })
  signal.addEventListener('abort', () => agent.abort(), { once: true })
  await agent.prompt(command.text)
  return agent.state.messages
}

process.on('message', wire.receive)
process.on('disconnect', () => process.exit(0))
