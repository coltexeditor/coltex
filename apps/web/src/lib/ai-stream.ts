import type { AiItem, AiSessionState, AiStreamEvent } from '@coltex/shared'

// The server reports running before routing adds a user item. Keep the
// previous reply's model visible during that interval.
export type ChatState = AiSessionState & { pendingPrompt?: boolean }

function upsert(items: AiItem[], item: AiItem): AiItem[] {
  const i = items.findIndex(x => x.id === item.id)
  if (i === -1) return [...items, item]
  const next = items.slice()
  next[i] = item
  return next
}

export function reduceAiEvent(prev: ChatState | undefined, e: AiStreamEvent): ChatState | undefined {
  if (e.type === 'snapshot') return e.state
  if (!prev) return prev
  switch (e.type) {
    case 'item':
      return { ...prev, pendingPrompt: prev.pendingPrompt && e.item.kind !== 'user', items: upsert(prev.items, e.item) }
    case 'delta':
      return {
        ...prev,
        items: prev.items.map(i => (i.id === e.id && i.kind === 'assistant' ? { ...i, text: i.text + e.text } : i)),
      }
    case 'changes':
      return { ...prev, changes: e.changes }
    case 'running':
      return { ...prev, running: e.running, pendingPrompt: e.running, phase: 'working', activePermission: undefined, reviewingWeb: undefined }
    case 'phase':
      return { ...prev, phase: e.phase }
    case 'turn':
      return { ...prev, title: e.title, activePermission: e.activePermission, reviewingWeb: e.reviewingWeb }
    case 'built':
      return prev
  }
}

export function applyAiEvents(prev: ChatState | undefined, events: readonly AiStreamEvent[]): ChatState | undefined {
  let next = prev
  for (let i = 0; i < events.length; ) {
    const event = events[i]!
    if (event.type !== 'delta') {
      next = reduceAiEvent(next, event)
      i++
      continue
    }
    // Consecutive deltas can be merged per message and applied in one pass over
    // items. Non-delta events always flush this run and keep their original order.
    const additions = new Map<string, string>()
    while (i < events.length && events[i]!.type === 'delta') {
      const delta = events[i] as Extract<AiStreamEvent, { type: 'delta' }>
      if (next) additions.set(delta.id, (additions.get(delta.id) ?? '') + delta.text)
      i++
    }
    if (!next || additions.size === 0) continue
    let changed = false
    const items = next.items.map(item => {
      if (item.kind !== 'assistant') return item
      const addition = additions.get(item.id)
      if (addition === undefined) return item
      changed = true
      return { ...item, text: item.text + addition }
    })
    if (changed) next = { ...next, items }
  }
  return next
}

type TimerHandle = unknown

export type BatchScheduler = {
  set(callback: () => void, delayMs: number): TimerHandle
  clear(handle: TimerHandle): void
}

const browserScheduler: BatchScheduler = {
  set: (callback, delayMs) => setTimeout(callback, delayMs),
  clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/**
 * Collects consecutive streamed text deltas into one UI update. Every
 * non-delta event flushes the buffered deltas before it is applied, so state
 * transitions (snapshot, item, changes, running, …) keep their original order
 * and final content. Calls are flushed by `flush()` or after `delayMs`; the
 * caller disposes the batcher when the stream closes.
 */
export function createEventBatcher(
  apply: (events: AiStreamEvent[]) => void,
  options: { delayMs?: number; scheduler?: BatchScheduler } = {},
) {
  const delayMs = options.delayMs ?? 50
  const scheduler = options.scheduler ?? browserScheduler
  let pending: AiStreamEvent[] = []
  let timer: TimerHandle | undefined
  const cancel = () => {
    if (timer === undefined) return
    scheduler.clear(timer)
    timer = undefined
  }
  const flush = () => {
    cancel()
    if (!pending.length) return
    const events = pending
    pending = []
    apply(events)
  }
  const push = (event: AiStreamEvent) => {
    pending.push(event)
    if (event.type !== 'delta') {
      flush()
      return
    }
    if (timer === undefined) timer = scheduler.set(flush, delayMs)
  }
  const dispose = () => {
    cancel()
    pending = []
  }
  return { push, flush, dispose }
}
