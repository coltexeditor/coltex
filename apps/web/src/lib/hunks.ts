import { diffLines, diffWordsWithSpace } from 'diff'

export type DiffLine = { type: 'context' | 'del' | 'add'; text: string; oldLine?: number; newLine?: number }
export type Hunk = { id: number; lines: DiffLine[]; oldStart: number; newStart: number }
type Op = { type: 'eq' | 'del' | 'add'; text: string; hunk?: number }

/** Context zero keeps independent edits selectable, even in the same paragraph.
 * Infinity shows a single whole-file hunk. Keep line endings for exact partial application. */
export function computeHunks(base: string, proposed: string, context = 3): { hunks: Hunk[]; ops: Op[] } {
  const ops: Op[] = []
  const lines: DiffLine[] = []
  const groups: { first: number; last: number; oldStart: number; newStart: number }[] = []
  let oldLine = 1
  let newLine = 1
  for (const part of diffLines(base, proposed)) {
    const type = part.added ? 'add' : part.removed ? 'del' : 'eq'
    for (const text of part.value.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
      const op: Op = { type, text }
      if (type !== 'eq') {
        const i = ops.length
        const previous = groups.at(-1)
        if (!previous || i - previous.last > 2 * context + 1) {
          groups.push({ first: i, last: i, oldStart: oldLine, newStart: newLine })
        } else previous.last = i
        op.hunk = groups.length - 1
      }
      ops.push(op)
      lines.push({
        type: type === 'eq' ? 'context' : type,
        text: text.replace(/\n$/, ''),
        oldLine: type !== 'add' ? oldLine++ : undefined,
        newLine: type !== 'del' ? newLine++ : undefined,
      })
    }
  }
  const hunks = groups.map(({ first, last, oldStart, newStart }, id) => ({
    id, oldStart, newStart, lines: lines.slice(Math.max(0, first - context), last + context + 1),
  }))
  return { hunks, ops }
}

/** Pair replacement lines within each run. Bound the extra work for long generated lines. */
export function wordChanges(lines: DiffLine[]) {
  const spans = new Map<DiffLine, { text: string; changed: boolean }[]>()
  let deleted: DiffLine[] = []
  let next = 0
  for (const line of lines) {
    if (line.type === 'context' || (line.type === 'del' && next > 0)) {
      deleted = []
      next = 0
    }
    if (line.type === 'del') deleted.push(line)
    if (line.type !== 'add') continue
    const old = deleted[next++]
    if (!old || old.text.length + line.text.length > 8000) continue
    const parts = diffWordsWithSpace(old.text, line.text, { maxEditLength: 128 })
    if (!parts?.some(p => !p.added && !p.removed)) continue
    spans.set(old, parts.filter(p => !p.added).map(p => ({ text: p.value, changed: !!p.removed })))
    spans.set(line, parts.filter(p => !p.removed).map(p => ({ text: p.value, changed: !!p.added })))
  }
  return spans
}

/** The base text with only the accepted hunks applied. */
export function applyHunks(ops: Op[], accepted: Set<number>): string {
  let out = ''
  for (const op of ops) {
    if (op.type === 'eq') out += op.text
    else if (op.type === 'del' && !accepted.has(op.hunk!)) out += op.text
    else if (op.type === 'add' && accepted.has(op.hunk!)) out += op.text
  }
  return out
}
