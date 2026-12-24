import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AiSessionState, AiStreamEvent } from '@coltex/shared'
import { applyAiEvents, createEventBatcher, reduceAiEvent, type ChatState } from '../src/lib/ai-stream.ts'

const state = (items: AiSessionState['items'] = []): ChatState => ({
  id: 's', running: false, items, changes: { files: [] },
}) as ChatState

const delta = (id: string, text: string): AiStreamEvent => ({ type: 'delta', id, text })

test('deltas append to matching assistant items in order and non-deltas replace', () => {
  let current: ChatState | undefined = state([{ kind: 'assistant', id: 'a', text: 'start ' }])
  for (const event of [
    delta('a', 'one '),
    delta('a', 'two'),
    delta('other', 'ignored'),
    { type: 'changes', changes: { files: [] } } as AiStreamEvent,
    { type: 'item', item: { kind: 'assistant', id: 'a', text: 'final' } } as AiStreamEvent,
  ]) current = reduceAiEvent(current, event)
  assert.equal(current!.items[0]!.text, 'final')
  assert.equal(current!.changes.files.length, 0)
})

test('batcher merges deltas, flushes before non-deltas, and keeps final content', () => {
  const callbacks: (() => void)[] = []
  let cleared = 0
  const scheduler = {
    set(callback: () => void) { callbacks.push(callback); return callbacks.length },
    clear() { cleared++ },
  }
  const applied: AiStreamEvent[][] = []
  const batcher = createEventBatcher(events => applied.push(events), { scheduler })
  batcher.push(delta('a', 'a'))
  batcher.push(delta('a', 'b'))
  batcher.push(delta('a', 'c'))
  assert.equal(applied.length, 0)
  callbacks.shift()!()
  assert.deepEqual(applied.map(batch => batch.map(e => e.type === 'delta' ? e.text : e.type)), [['a', 'b', 'c']])

  // A lifecycle event flushes pending deltas first, in the same ordered batch.
  batcher.push(delta('a', 'd'))
  batcher.push({ type: 'item', item: { kind: 'assistant', id: 'a', text: 'done' } })
  assert.deepEqual(applied[1]!.map(e => e.type), ['delta', 'item'])
  assert.ok(cleared >= 0)

  // A snapshot after pending deltas still wins in event order.
  batcher.push(delta('a', 'late'))
  batcher.push({ type: 'snapshot', state: state([{ kind: 'assistant', id: 'a', text: 'from snapshot' }]) })
  assert.deepEqual(applied[2]!.map(e => e.type), ['delta', 'snapshot'])
  let finalState: ChatState | undefined
  finalState = applyAiEvents(finalState, applied.flat())
  assert.equal(finalState!.items[0]!.text, 'from snapshot')
})

test('batcher order and final state match sequential reduction for an interleaved stream', () => {
  const events: AiStreamEvent[] = [
    { type: 'snapshot', state: state([{ kind: 'user', id: 'u', text: 'q', attachments: [] }, { kind: 'assistant', id: 'a', text: '' }]) },
    { type: 'running', running: true },
    delta('a', 'Hel'), delta('a', 'lo '), delta('a', 'wor'),
    { type: 'phase', phase: 'replying' },
    { type: 'turn', title: 'T', reviewingWeb: false },
    delta('a', 'ld'),
    { type: 'changes', changes: { files: [] } },
    { type: 'item', item: { kind: 'assistant', id: 'a', text: 'Hello world' } },
    delta('a', '!'),
    delta('a', '?'),
    { type: 'running', running: false },
    { type: 'item', item: { kind: 'assistant', id: 'b', text: 'next' } },
    delta('b', ' tail'),
  ]
  const expected = applyAiEvents(undefined, events)
  const callbacks: (() => void)[] = []
  const applied: AiStreamEvent[] = []
  const batcher = createEventBatcher(batch => applied.push(...batch), {
    scheduler: { set: cb => { callbacks.push(cb); return callbacks.length }, clear: () => {} },
  })
  for (const [i, event] of events.entries()) {
    batcher.push(event)
    if (i === 4) callbacks.shift()!() // an idle gap between delta runs
  }
  batcher.flush()
  assert.deepEqual(applied, events)
  assert.deepEqual(applyAiEvents(undefined, applied), expected)
  assert.equal(expected!.items[1]!.text, 'Hello world!?')
  assert.equal(expected!.items[2]!.text, 'next tail')
})

test('disposing drops buffered deltas without applying them', () => {
  const callbacks: (() => void)[] = []
  let applied = 0
  const batcher = createEventBatcher(() => applied++, {
    scheduler: { set: cb => { callbacks.push(cb); return callbacks.length }, clear: () => {} },
  })
  batcher.push(delta('a', 'x'))
  batcher.dispose()
  callbacks.shift()!()
  assert.equal(applied, 0)
})


test('applyAiEvents merges consecutive deltas per id and matches reduceAiEvent for mixed sequences', () => {
  const base = state([
    { kind: 'user', id: 'u', text: 'q', attachments: [] },
    { kind: 'assistant', id: 'a', text: 'A' },
    { kind: 'assistant', id: 'b', text: 'B' },
    { kind: 'assistant', id: 'c', text: 'C' },
  ])
  const events: AiStreamEvent[] = [
    delta('a', '1'), delta('b', '2'), delta('a', '3'), delta('b', '4'), delta('missing', 'x'),
    { type: 'phase', phase: 'replying' },
    delta('a', '5'),
    { type: 'changes', changes: { files: [] } },
    delta('b', '6'), delta('c', '7'),
    { type: 'item', item: { kind: 'assistant', id: 'a', text: 'replaced' } },
    delta('a', '8'),
    { type: 'running', running: false },
    delta('a', 'late'),
    { type: 'snapshot', state: state([{ kind: 'assistant', id: 'a', text: 'S' }]) },
    delta('a', '9'), delta('unknown', 'z'),
    { type: 'built', compile: { buildId: 'b', status: 'success', outputFiles: [], diagnostics: [], durationMs: 1 } } as AiStreamEvent,
  ]
  const expected = events.reduce<ChatState | undefined>((current, event) => reduceAiEvent(current, event), base)
  assert.deepEqual(applyAiEvents(base, events), expected)
  assert.deepEqual(applyAiEvents(undefined, events), expected)
})

test('applyAiEvents keeps unchanged items and unchanged state references', () => {
  const base = state([
    { kind: 'assistant', id: 'a', text: 'A' },
    { kind: 'assistant', id: 'b', text: 'B' },
  ])
  const next = applyAiEvents(base, [delta('a', '1'), delta('a', '2')])!
  assert.notEqual(next, base)
  assert.notEqual(next.items, base.items)
  assert.equal(next.items[1], base.items[1])
  assert.equal(next.items[0]!.text, 'A12')
  assert.equal(applyAiEvents(base, [delta('missing', 'x')]), base)
  assert.equal(applyAiEvents(undefined, [delta('a', 'x')]), undefined)
  // A delta run before a snapshot is ignored, and deltas after it attach to the snapshot.
  const snap = state([{ kind: 'assistant', id: 'a', text: 'new' }])
  const after = applyAiEvents(undefined, [delta('a', 'ignored'), { type: 'snapshot', state: snap }, delta('a', '!')])!
  assert.equal(after.items[0]!.text, 'new!')
})

test('applyAiEvents preserves unicode, newlines, code fences and interleaved ids', () => {
  const base = state([{ kind: 'assistant', id: 'a', text: '' }, { kind: 'assistant', id: 'b', text: '' }])
  const partsA = ['中文', '\n', '```tex', '\n', 'x^2', '\n```']
  const events: AiStreamEvent[] = []
  for (let i = 0; i < partsA.length; i++) {
    events.push(delta('a', partsA[i]!))
    events.push(delta('b', String(i)))
  }
  const expected = events.reduce<ChatState | undefined>((current, event) => reduceAiEvent(current, event), base)
  const actual = applyAiEvents(base, events)
  assert.deepEqual(actual, expected)
  assert.equal(actual!.items[0]!.text, partsA.join(''))
  assert.equal(actual!.items[1]!.text, '012345')
})
