import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { Agent } from '@earendil-works/pi-agent-core'
import { Type, type Credential } from '@earendil-works/pi-ai'
import { CustomAiProvider, type AiSessionState } from '@coltex/shared'
import { cookieFrom, createTestApp } from './helpers.ts'
import { PiProcess } from '../src/ai/runtime/process.ts'

/** Run against the exact unpacked artifact on both platforms before publication. */
test('Pi adapter: probe, credentials, provider, tool authorization, stream and replay', { skip: !process.env.PI_TEST_DIR }, async t => {
  const calls: string[] = []
  const routed: string[] = []
  const server = createServer((req, res) => {
    let data = ''
    req.on('data', chunk => { data += chunk })
    req.on('end', () => {
      calls.push(data)
      if (calls.length === 6) return // Stop must cancel a request with no response yet.
      const { model, messages } = JSON.parse(data)
      if (model !== 'local') routed.push(model)
      if (model === 'light') {
        res.writeHead(403, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'Model not available' } }))
        return
      }
      const edit = messages.at(-1)?.role === 'user' && JSON.stringify(messages.at(-1).content).includes('Greet Pi')
      const tool = calls.length === 1 || calls.length === 3 || edit
      const fn = edit
        ? { name: 'edit_file', arguments: JSON.stringify({ path: 'main.tex', old_text: 'Hello, ColTex!', new_text: 'Hello, Pi!' }) }
        : { name: 'read_file', arguments: '{"path":"main.tex"}' }
      const delta = tool ? { role: 'assistant', tool_calls: [{ index: 0, id: 'call' + calls.length, type: 'function', function: fn }] }
        : { role: 'assistant', content: model === 'judge' ? '<tier>light</tier>' : 'ready' }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const usage = { prompt_tokens: 500, completion_tokens: 30, total_tokens: 530, prompt_tokens_details: { cached_tokens: tool ? 300 : 0 } }
      res.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 0, model: 'local', usage, choices: [{ index: 0, delta, finish_reason: tool ? 'tool_calls' : 'stop' }] })}\n\n`)
      res.end('data: [DONE]\n\n')
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  const provider = CustomAiProvider.parse({ id: 'custom-test', name: 'Test', localService: 'vllm', thinkingFormat: 'custom', thinkingFields: { chat_template_kwargs: { enable_thinking: false } }, baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, models: [{ id: 'local' }] })
  const keys = new Map<string, Credential>()
  let crashed = false
  const runtime = await PiProcess.start({
    dir: process.env.PI_TEST_DIR!, version: process.env.PI_TEST_VERSION!, providers: [provider], onCrash: () => { crashed = true },
    credentials: {
      read: async id => keys.get(id), list: async () => [], delete: async id => { keys.delete(id) },
      modify: async (id, fn) => { const next = await fn(keys.get(id)); if (next) keys.set(id, next); return next },
    },
  })
  t.after(() => runtime.stop())
  await runtime.login(provider.id, 'api_key', { prompt: async () => 'example', notify: () => {} }, { agentName: 'ColTex', getDeviceId: () => 'test' })
  assert.equal(await runtime.apiKey(provider.id), 'example')
  const model = (await runtime.getAvailable()).find(m => m.provider === provider.id)!
  assert.equal(model.id, 'local')
  assert.equal(model.localService, 'vllm')
  let executed = 0
  const agent = new Agent({
    sessionId: 'test', streamFn: () => { throw new Error('Unexpected embedded model call') },
    initialState: { model, systemPrompt: 'Use the tool.', tools: [{
      name: 'read_file', label: 'read', description: 'read a file', parameters: Type.Object({ path: Type.String() }),
      execute: async (_id, args) => {
        assert.deepEqual(args, { path: 'main.tex' })
        executed++
        return { content: [{ type: 'text', text: 'test contents' }], details: undefined }
      },
    }] },
  })
  const signal = AbortSignal.timeout(10_000)
  for (const blocked of [false, true]) {
    let text = ''
    await runtime.prompt(agent, 'read', agent.state.messages, () => blocked ? { block: true, reason: 'test refusal' } : undefined, event => {
      if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') text += event.assistantMessageEvent.delta
    }, signal)
    assert.equal(text, 'ready', JSON.stringify(agent.state.messages.at(-1)))
    assert.equal(executed, 1)
  }
  assert.match(calls[0]!, /Use the tool/)
  assert.match(calls[1]!, /test contents/)
  assert.match(calls[3]!, /test refusal/)
  assert.match(calls[3]!, /test contents/)
  const result = await runtime.completeSimple(model, { messages: [{ role: 'user', content: 'test', timestamp: Date.now() }] }, { signal })
  assert.equal(result.stopReason, 'stop')
  for (const body of calls) assert.deepEqual(JSON.parse(body).chat_template_kwargs, { enable_thinking: false })
  const controller = new AbortController()
  const pending = runtime.prompt(agent, 'wait', agent.state.messages, () => undefined, () => {}, controller.signal)
  while (calls.length < 6) {
    signal.throwIfAborted()
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  controller.abort()
  await pending
  const last = agent.state.messages.at(-1)
  assert.ok(last?.role === 'assistant' && last.stopReason === 'aborted')
  await runtime.logout(provider.id)
  assert.equal(keys.size, 0)

  // A real ColTex turn with the candidate SDK: only the host can apply or undo its draft.
  const host = await createTestApp()
  t.after(() => host.close())
  host.ai.runtime = runtime
  const cookie = cookieFrom(await host.app.inject({ method: 'POST', url: '/api/setup', payload: {
    name: 'Test', email: 'test@example.test', password: 'Correct-horse-1',
  } }))
  const api = async (method: 'POST' | 'GET' | 'PUT', route: string, payload?: object) => {
    const res = await host.app.inject({ method, url: `/api${route}`, headers: { cookie }, payload })
    assert.ok(res.statusCode < 300, res.body)
    return res
  }
  // Register the endpoint through the same settings path used by the admin page.
  await runtime.configure([])
  await api('PUT', '/admin/ai/settings', { customProviders: [provider] })
  const id = (await api('POST', '/projects', { name: 'Paper' })).json().id
  const route = `/projects/${id}/ai/session`
  const source = async () => (await api('GET', `/projects/${id}/files/main.tex`)).body
  const original = await source()
  const say = async (text: string): Promise<AiSessionState> => {
    await api('POST', route + '/messages', { text })
    for (;;) {
      signal.throwIfAborted()
      await new Promise(resolve => setTimeout(resolve, 30))
      const state: AiSessionState = (await api('GET', route)).json()
      if (!state.running) return state
    }
  }
  // Force a database round trip. An in-memory session alone cannot prove that
  // both the visible conversation and the model transcript survive a switch.
  const chats = `/projects/${id}/ai/conversations`
  const reopen = async (chat: string, messages: number) => {
    for (;;) {
      const list: { id: string; messages: number }[] = (await api('GET', chats)).json()
      if (list.some(c => c.id === chat && c.messages === messages)) break
      signal.throwIfAborted()
      await new Promise(resolve => setTimeout(resolve, 30))
    }
    await api('POST', route + '/reset')
    const saved: AiSessionState = (await api('POST', `${chats}/${chat}/open`)).json()
    assert.equal(saved.id, chat)
    assert.equal(saved.items.filter(i => i.kind === 'assistant' && i.text === 'ready').length, messages)
  }
  host.ai.runtime = undefined
  const chat = (await say('Remember chapter seven')).id
  host.ai.runtime = runtime
  await reopen(chat, 1)
  const candidateCall = calls.length
  const state = await say('Greet Pi')
  assert.equal(state.id, chat)
  const replay = JSON.parse(calls[candidateCall]!).messages
  assert.match(JSON.stringify(replay), /Remember chapter seven/)
  assert.ok(replay.some((m: { role: string; content: unknown }) => m.role === 'assistant' && m.content === 'ready'))
  assert.deepEqual(state.lastRequestCache, { read: 0, input: 500 })
  assert.ok(state.lastRequestOutputRate && state.lastRequestOutputRate > 0)
  const draft = state.changes.files[0]?.proposed
  assert.ok(draft?.includes('Hello, Pi!'), JSON.stringify(state.items))
  assert.equal(await source(), original)
  await api('POST', `${route}/apply`, { files: [{ path: 'main.tex', content: draft }] })
  assert.equal(await source(), draft)
  await api('POST', `${route}/undo`)
  assert.equal(await source(), original)
  host.ai.runtime = undefined
  await reopen(chat, 2)
  assert.equal((await say('Continue after rollback')).id, chat)
  const restored = JSON.stringify(JSON.parse(calls.at(-1)!).messages)
  assert.match(restored, /Greet Pi/)
  assert.match(restored, /edit_file/)
  host.ai.runtime = runtime
  // Exercise the independent worker and IPC event path, including a clean
  // transcript on the replacement request.
  const ref = (id: string) => ({ provider: provider.id, id })
  await api('PUT', '/admin/ai/settings', {
    customProviders: [{ ...provider, models: ['judge', 'light', 'strong'].map(id => ({ id })) }],
    auto: { judge: ref('judge'), light: ref('light'), strong: ref('strong') },
  })
  await api('POST', route + '/reset')
  const auto = await say('Quick question')
  assert.deepEqual(routed, ['judge', 'light', 'strong'])
  assert.equal(auto.model?.id, 'strong')
  assert.ok(auto.lastRequestOutputRate && auto.lastRequestOutputRate > 0)
  assert.deepEqual(auto.items.map(item => item.kind), ['user', 'notice', 'assistant'])
  assert.equal(calls.at(-1)!.split('Quick question').length, 2)
  assert.equal(crashed, false)
})
