import type * as Y from 'yjs'
import { applyTrackedEdits, commentsMap, relPos, resolveReview, TEXT_KEY } from '@coltex/review'

export type ReviewKind = 'insert' | 'delete' | 'mixed' | 'comments'

export function makeText(size: number) {
  let text = ''
  for (let i = 0; text.length < size; i++) text += `Line ${i} lorem ipsum dolor sit amet consectetur adipiscing elit ${i % 97}.\n`
  return text.slice(0, size)
}

/** Use the same edits as the editor so Y.Text has real splits and tombstones.
 * Keep positions distinct even in the densest (10 KiB, 1000 records) case. */
export function seedReview(doc: Y.Doc, count: number, kind: ReviewKind, prefix = 'fixture') {
  const text = doc.getText(TEXT_KEY)
  const source = text.toString()
  const edits = []
  const threads = []
  for (let i = 0; i < count; i++) {
    const type = kind === 'mixed' ? ['insert', 'delete', 'comments'][i % 3] : kind
    const at = Math.floor((i + 1) * source.length / (count + 1))
    if (type === 'comments') {
      const id = prefix + '-' + i
      threads.push(id)
      commentsMap(doc).set(id, { start: relPos(text, at, 0), end: relPos(text, at + 5, -1) })
    } else {
      const fromA = source[at] === '\n' ? at + 1 : at
      edits.push({ fromA, toA: fromA + Number(type === 'delete'), insert: type === 'insert' ? 'R' : '' })
    }
  }
  if (edits.length) applyTrackedEdits(doc, edits, 'reviewer', 1000)
  const review = resolveReview(doc)
  if (review.changes.length !== edits.length || review.comments.length !== threads.length) throw new Error('Incomplete review fixture')
  return { threads, changes: review.changes.length, text: text.toString() }
}
