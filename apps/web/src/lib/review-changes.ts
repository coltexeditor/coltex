import type { ResolvedChange } from '@coltex/review'

export type ChangeEntry = {
  kind: 'change'
  key: string
  from: number
  to: number
  ids: string[]
  userId: string
  ts: number
  deleted?: string
  inserted?: string
}

/** Pair deletions and insertions by author and anchor, regardless of event
 * order. The panel and inline controls must decide the same set of IDs. */
export function changeEntries(changes: readonly ResolvedChange[]): ChangeEntry[] {
  const pending = new Map<string, ChangeEntry[]>()
  const entries: ChangeEntry[] = []
  for (const c of changes) {
    const key = `${c.userId}:${c.from}`
    const queue = pending.get(key) ?? []
    const insert = c.type === 'insert'
    const first = queue[0]
    if (first && (insert ? first.deleted !== undefined : first.inserted !== undefined)) {
      queue.shift()
      if (insert) {
        first.ids.push(c.id)
        first.inserted = c.text
        first.to = c.to
      } else {
        first.ids.unshift(c.id)
        first.deleted = c.text
      }
      first.ts = Math.max(first.ts, c.ts)
    } else {
      const entry: ChangeEntry = {
        kind: 'change', key: c.id, from: c.from, to: c.to, ids: [c.id], userId: c.userId, ts: c.ts,
        inserted: insert ? c.text : undefined, deleted: insert ? undefined : c.text,
      }
      entries.push(entry)
      queue.push(entry)
      pending.set(key, queue)
    }
  }
  return entries
}
