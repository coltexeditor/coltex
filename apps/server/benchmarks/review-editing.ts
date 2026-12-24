// Browser-editor review hot paths, measured directly with Yjs in Node.
// Not a server benchmark; run with: node benchmarks/review-editing.ts
import * as Y from 'yjs'
import { TEXT_KEY, applyTrackedEdits, rejectChanges, resolveReview } from '@coltex/review'
import { makeText, seedReview, type ReviewKind } from './review-fixture.ts'

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]!
}
const p95 = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.max(0, Math.ceil(s.length * 0.95) - 1)]!
}

type Scenario = {
  action: 'insert' | 'delete' | 'replace' | 'paste' | 'selection' | 'replaceAll'
  makeEdit: (text: string) => { fromA: number; toA: number; insert: string }
}

const scenarios: Scenario[] = [
  { action: 'insert', makeEdit: () => ({ fromA: 12, toA: 12, insert: 'X' }) },
  { action: 'delete', makeEdit: () => ({ fromA: 400, toA: 410, insert: '' }) },
  { action: 'replace', makeEdit: () => ({ fromA: 400, toA: 420, insert: 'replacement' }) },
  { action: 'paste', makeEdit: text => ({ fromA: Math.floor(text.length / 2), toA: Math.floor(text.length / 2), insert: 'Pasted paragraph\n'.repeat(40) }) },
  { action: 'selection', makeEdit: text => ({ fromA: Math.floor(text.length * 0.3), toA: Math.floor(text.length * 0.7), insert: 'Short' }) },
  { action: 'replaceAll', makeEdit: text => ({ fromA: 0, toA: text.length, insert: 'Replacement' }) },
]

const sizes = [10 * 1024, 100 * 1024, 500 * 1024, 1024 * 1024]
const counts = [0, 100, 500, 1000]
const rounds = 21
const rows: unknown[] = []

function time<T>(fn: () => T): [number, T] {
  const start = performance.now()
  const value = fn()
  return [performance.now() - start, value]
}

function benchDoc(size: number, count: number, kind: ReviewKind, action: Scenario) {
  const doc = new Y.Doc()
  doc.getText(TEXT_KEY).insert(0, makeText(size))
  const { text, changes, threads } = seedReview(doc, count, kind)
  const initial = Y.encodeStateAsUpdate(doc)
  const timesEdit: number[] = []
  const timesResolve: number[] = []
  const timesTotal: number[] = []
  const edit = action.makeEdit(text)
  for (let round = 0; round < rounds; round++) {
    const clone = new Y.Doc()
    Y.applyUpdate(clone, initial)
    // Warm up V8 on the first two rounds (not recorded).
    const [t1, review] = time(() => {
      const start = performance.now()
      applyTrackedEdits(clone, [edit], 'editor', Date.now())
      const editMs = performance.now() - start
      const resolveStart = performance.now()
      const resolved = resolveReview(clone)
      const resolveMs = performance.now() - resolveStart
      return { editMs, resolveMs, total: performance.now() - start, resolved }
    })
    if (round >= 2) {
      timesEdit.push(review.editMs)
      timesResolve.push(review.resolveMs)
      timesTotal.push(review.total)
    }
    clone.destroy()
  }
  // Comments-only / deletions-only should not stringify text in resolveReview if it can be avoided; record current cost.
  const resolveOnly: number[] = []
  for (let round = 0; round < rounds; round++) {
    const clone = new Y.Doc()
    Y.applyUpdate(clone, initial)
    const [ms] = time(() => resolveReview(clone))
    if (round >= 2) resolveOnly.push(ms)
    clone.destroy()
  }
  // Accept/reject cost for comparison with editing and checks.
  const rejectTimes: number[] = []
  for (let round = 0; round < Math.min(rounds, 9); round++) {
    const clone = new Y.Doc()
    Y.applyUpdate(clone, initial)
    const [ms] = time(() => rejectChanges(clone, 'all'))
    if (round >= 2) rejectTimes.push(ms)
    clone.destroy()
  }
  doc.destroy()
  return {
    size, count, kind, action: action.action,
    applyTrackedEdits: { p50: +median(timesEdit).toFixed(3), p95: +p95(timesEdit).toFixed(3) },
    resolveReview: { p50: +median(timesResolve).toFixed(3), p95: +p95(timesResolve).toFixed(3) },
    total: { p50: +median(timesTotal).toFixed(3), p95: +p95(timesTotal).toFixed(3) },
    resolveOnly: { p50: +median(resolveOnly).toFixed(3), p95: +p95(resolveOnly).toFixed(3) },
    resolveCount: changes, comments: threads.length, textLength: text.length,
    rejectAll: { p50: +median(rejectTimes).toFixed(3), p95: +p95(rejectTimes).toFixed(3) },
  }
}

const quick = process.argv.includes('--quick')
const kinds: ReviewKind[] = quick ? ['mixed'] : ['insert', 'delete', 'mixed', 'comments']
for (const size of quick ? [10 * 1024, 100 * 1024, 1024 * 1024] : sizes) {
  for (const count of quick ? [0, 500, 1000] : counts) {
    for (const kind of count ? kinds : kinds.slice(0, 1)) {
      for (const action of quick ? [scenarios[0]!, scenarios[4]!, scenarios[5]!] : scenarios) {
        rows.push(benchDoc(size, count, kind, action))
      }
    }
  }
}
console.log(JSON.stringify(rows, null, 2))
