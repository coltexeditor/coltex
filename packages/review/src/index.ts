import * as Y from 'yjs'

/**
 * Review data (tracked changes and comment anchors) lives inside each file's
 * Yjs document, next to its text, so ranges move with concurrent edits and
 * survive renames. Positions are Yjs relative positions, stored as JSON.
 *
 * The text always holds the *proposed* version: tracked insertions are part of
 * it, tracked deletions are removed from it and kept as records here (like
 * Overleaf). Compiling therefore shows the document with all changes applied.
 */

/** The Y.Text with the file's content (must match the collab server). */
export const TEXT_KEY = 'content'
/** Y.Map<changeId, ChangeRecord> */
export const CHANGES_KEY = 'changes'
/** Y.Map<threadId, AnchorRecord>; thread messages live in the database. */
export const COMMENTS_KEY = 'comments'

export type RelPos = Record<string, unknown>

export type InsertRecord = { type: 'insert'; start: RelPos; end: RelPos; userId: string; ts: number }
export type DeleteRecord = { type: 'delete'; at: RelPos; text: string; userId: string; ts: number }
export type ChangeRecord = InsertRecord | DeleteRecord
export type AnchorRecord = { start: RelPos; end: RelPos }

/** A tracked change at its current position. Deletions are points (`from === to`). */
export type ResolvedChange = {
  id: string
  type: 'insert' | 'delete'
  from: number
  to: number
  /** Inserted text (current) or deleted text. */
  text: string
  userId: string
  ts: number
}
export type ResolvedComment = { id: string; from: number; to: number }
export type ResolvedReview = { changes: ResolvedChange[]; comments: ResolvedComment[] }

export const changesMap = (doc: Y.Doc) => doc.getMap<ChangeRecord>(CHANGES_KEY)
export const commentsMap = (doc: Y.Doc) => doc.getMap<AnchorRecord>(COMMENTS_KEY)

/**
 * Ids are made here rather than with crypto.randomUUID, which browsers only
 * offer in secure contexts (a LAN deployment over plain http is not one).
 */
export function newReviewId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
}

/**
 * `assoc >= 0` ties the position to the character at `index` (so it stays
 * before text typed at that point); `assoc < 0` ties it to the character
 * before (it stays after text typed there).
 */
export function relPos(ytext: Y.Text, index: number, assoc: number): RelPos {
  return Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(ytext, index, assoc)) as RelPos
}

export function resolvePos(ytext: Y.Text, rel: RelPos): number | null {
  try {
    const abs = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(rel), ytext.doc!)
    return abs ? Math.min(abs.index, ytext.length) : null
  } catch {
    return null
  }
}

/**
 * A single read of a single Y.Text. Index only requested items, never the
 * whole history. Do not reuse across text mutations (even in a transaction).
 * Keep the Yjs-specific traversal here. Redone, foreign, GC'd and unusual
 * anchors retain the library's exact lookup and error semantics.
 */
function positions(text: Y.Text, anchors: RelPos[], readText = false) {
  const values = new Map<RelPos, number | null>()
  const pending = new Map<Y.Item, { key: RelPos; offset: number }[]>()
  const store = text.doc!.store
  let plain = true
  let needDeleted = false
  for (const key of anchors) {
    try {
      const { item: id, assoc } = Y.createRelativePositionFromJSON(key)
      if (id && Number.isSafeInteger(id.clock) && id.clock >= 0 && Number.isSafeInteger(id.client) &&
          Number.isSafeInteger(assoc) && id.clock < Y.getState(store, id.client)) {
        const item = Y.getItem(store, id)
        if (item instanceof Y.Item && item.parent === text && item.redone === null && item.parentSub === null) {
          const offset = item.deleted || !item.countable ? 0 : id.clock - item.id.clock + (assoc < 0 ? 1 : 0)
          if (item.deleted || !item.countable) plain = false
          if (item.deleted) needDeleted = true
          const entries = pending.get(item)
          if (entries) entries.push({ key, offset })
          else pending.set(item, [{ key, offset }])
          continue
        }
      }
    } catch { /* resolvePos handles invalid records */ }
    plain = false
    values.set(key, resolvePos(text, key))
  }
  let index = 0
  let content = ''
  for (let item = text._start; item && (readText || pending.size); item = item.right) {
    // Same string projection as Y.Text.toString, including embed/format handling.
    if (readText && !item.deleted && item.countable && item.content.constructor === Y.ContentString) {
      content += (item.content as Y.ContentString).str
    }
    if (item.deleted && !needDeleted) continue
    const entries = pending.get(item)
    if (entries) {
      for (const { key, offset } of entries) values.set(key, Math.min(text.length, index + offset))
      pending.delete(item)
    }
    if (!item.deleted && item.countable) index += item.length
  }
  for (const entries of pending.values()) {
    plain = false
    for (const { key } of entries) values.set(key, resolvePos(text, key))
  }
  return { plain, content, at: (key: RelPos) => values.get(key) ?? null }
}

/** Re-encode client-supplied JSON so only the fields Yjs knows are stored. */
export function normalizeRelPos(rel: RelPos): RelPos {
  return Y.relativePositionToJSON(Y.createRelativePositionFromJSON(rel)) as RelPos
}

/** Whether `rel` is a well-formed relative position that resolves inside `ytext`'s document. */
export function isValidRelPos(ytext: Y.Text, rel: unknown): rel is RelPos {
  return typeof rel === 'object' && rel !== null && resolvePos(ytext, rel as RelPos) !== null
}

/**
 * Shared result for documents without tracked changes or comment anchors.
 * `resolveReview` returns this same object each time so callers can skip
 * dispatch/decoration work when nothing changed.
 */
export const EMPTY_REVIEW: ResolvedReview = { changes: [], comments: [] }

/** Every change and comment with absolute positions, in document order. Empty insertions are skipped. */
export function resolveReview(doc: Y.Doc, content?: string): ResolvedReview {
  return projectReview(doc, content).review
}

/** Resolve text and anchors with one traversal on fragmented documents. */
export function projectReview(doc: Y.Doc, content?: string): { text: string; review: ResolvedReview } {
  const allChanges = changesMap(doc)
  const allComments = commentsMap(doc)
  if (allChanges.size === 0 && allComments.size === 0) return { text: content ?? '', review: EMPTY_REVIEW }
  const ytext = doc.getText(TEXT_KEY)
  const anchors: RelPos[] = []
  allChanges.forEach(r => {
    if (r.type === 'insert') anchors.push(r.start, r.end)
    else anchors.push(r.at)
  })
  allComments.forEach(r => anchors.push(r.start, r.end))
  const batch = positions(ytext, anchors, content === undefined)
  const position = batch.at
  const text = content ?? batch.content
  const changes: ResolvedChange[] = []
  allChanges.forEach((rec, id) => {
    if (rec.type === 'insert') {
      const from = position(rec.start)
      const to = position(rec.end)
      if (from === null || to === null || to <= from) return
      changes.push({ id, type: 'insert', from, to, text: text.slice(from, to), userId: rec.userId, ts: rec.ts })
    } else {
      const at = position(rec.at)
      if (at === null) return
      changes.push({ id, type: 'delete', from: at, to: at, text: rec.text, userId: rec.userId, ts: rec.ts })
    }
  })
  const comments: ResolvedComment[] = []
  allComments.forEach((rec, id) => {
    const from = position(rec.start)
    const to = position(rec.end)
    if (from === null || to === null) return
    comments.push({ id, from, to: Math.max(from, to) })
  })
  const order = (a: { from: number; to: number }, b: { from: number; to: number }) => a.from - b.from || a.to - b.to
  return { text, review: { changes: changes.sort(order), comments: comments.sort(order) } }
}

/** 1-based line number of an offset. */
export function lineAt(text: string, offset: number): number {
  let line = 1
  for (let i = text.indexOf('\n'); i !== -1 && i < offset; i = text.indexOf('\n', i + 1)) line++
  return line
}

/** Newline positions of a text, for repeated line lookups without rescanning from the start. */
export class LineIndex {
  private readonly starts: number[]

  constructor(text: string) {
    const starts = [0]
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1)
    this.starts = starts
  }

  /** 1-based line number of an offset, matching `lineAt`. */
  lineAt(offset: number): number {
    let lo = 0
    let hi = this.starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (this.starts[mid]! <= offset) lo = mid
      else hi = mid - 1
    }
    return lo + 1
  }
}

/**
 * How to take back an accept or reject (`undoDecision`), as plain JSON:
 * - `record`: put the record back (accepting only dropped it);
 * - `reinsert`: a rejected insertion: its text back, tracked again;
 * - `redelete`: a rejected deletion: the restored text (starting at `start`) removed again, tracked again.
 */
type SplitInsertion = { id: string; rightId: string; original: InsertRecord; left: InsertRecord; right: InsertRecord }
type InsertPart = { at: RelPos; text: string }
export type DecisionUndo =
  | { kind: 'record'; id: string; rec: ChangeRecord }
  | { kind: 'reinsert'; id: string; rec: InsertRecord; parts: InsertPart[] }
  | { kind: 'redelete'; id: string; rec: DeleteRecord; start: RelPos; splits: SplitInsertion[] }

/** Keep the change: drop its record. Returns the ids that existed; `undo` collects how to take it back. */
export function acceptChanges(doc: Y.Doc, ids: readonly string[] | 'all', origin?: unknown, undo?: DecisionUndo[]): string[] {
  const map = changesMap(doc)
  const targets = ids === 'all' ? [...map.keys()] : [...new Set(ids)].filter(id => map.has(id))
  doc.transact(() => {
    for (const id of targets) {
      const rec = map.get(id)
      if (rec) undo?.push({ kind: 'record', id, rec })
      map.delete(id)
    }
  }, origin)
  return targets
}

/**
 * Put deleted text back right before the tombstone of its first character.
 * Inserting by index would land after *every* tombstone at that spot (Yjs skips
 * deleted items), which scrambles the order when neighbouring deletions are
 * rejected one by one. Anchoring to the tombstone keeps each restoration next
 * to its own original place, in any order.
 */
function tombstoneAt(transaction: Y.Transaction, ytext: Y.Text, at: RelPos): Y.Item | null {
  const doc = ytext.doc!
  const id = Y.createRelativePositionFromJSON(at).item
  const struct = id && id.clock < Y.getState(doc.store, id.client) ? Y.getItemCleanStart(transaction, id) : null
  return struct instanceof Y.Item && struct.deleted && struct.parent === ytext ? struct : null
}

/** Insert `text` right before the tombstone `at` points to; returns where it now starts. */
function restoreAt(transaction: Y.Transaction, ytext: Y.Text, at: RelPos, text: string, returnStart = true): number | null {
  const doc = ytext.doc!
  const struct = tombstoneAt(transaction, ytext, at)
  if (struct) {
    const left = struct.left
    const item = new Y.Item(
      Y.createID(doc.clientID, Y.getState(doc.store, doc.clientID)),
      left,
      left && left.lastId,
      struct,
      struct.id,
      ytext,
      null,
      new Y.ContentString(text),
    )
    item.integrate(transaction, 0)
    // Index lookups cache positions in search markers; ours bypassed them, so drop the cache.
    if (ytext._searchMarker) ytext._searchMarker.length = 0
    return returnStart ? resolvePos(ytext, { item: { client: item.id.client, clock: item.id.clock }, assoc: 0 }) : 0
  }
  // Not anchored to a tombstone (shouldn't happen): fall back to the position.
  const index = resolvePos(ytext, at)
  if (index !== null) ytext.insert(index, text)
  return returnStart ? index : null
}

function restoreDeletion(transaction: Y.Transaction, ytext: Y.Text, rec: DeleteRecord): number | null {
  return restoreAt(transaction, ytext, rec.at, rec.text)
}

/**
 * Typing back the start of your own deletion, where it was: the first `n`
 * characters are restored (not a new insertion) and the deletion keeps the
 * rest, anchored to the tombstone of its next character. False when the
 * deletion isn't anchored to a tombstone.
 */
function restoreDeletionPrefix(transaction: Y.Transaction, ytext: Y.Text, id: string, rec: DeleteRecord, n: number, index: number): boolean {
  const map = changesMap(ytext.doc!)
  const first = tombstoneAt(transaction, ytext, rec.at)
  // The editor put the text at `index`; the restored text must land exactly there.
  if (!first || resolvePos(ytext, rec.at) !== index) return false
  // Keep the remaining suffix immediately before the same tombstone. Counting
  // deleted clocks also counts unrelated historical inserts and other authors.
  restoreAt(transaction, ytext, rec.at, rec.text.slice(0, n))
  separateRestored(ytext, index, n)
  const rest = rec.text.slice(n)
  if (!rest) map.delete(id)
  else map.set(id, { ...rec, text: rest })
  return true
}

// A merged insertion can straddle a deleted character. Never let a
// subsequent rejection consume text restored by an earlier decision.
function separateRestored(text: Y.Text, start: number, length: number, except?: string): SplitInsertion[] {
  const end = start + length
  const map = changesMap(text.doc!)
  const splits: SplitInsertion[] = []
  for (const [id, original] of map) {
    if (original.type !== 'insert' || original.userId === except) continue
    const a = resolvePos(text, original.start)
    const b = resolvePos(text, original.end)
    if (a === null || b === null || a >= end || b <= start) continue
    if (a >= start || b <= end) {
      // A deleted endpoint can expand when an earlier character comes back.
      if (b > end) map.set(id, { ...original, start: relPos(text, end, 0) })
      else if (a < start) map.set(id, { ...original, end: relPos(text, start, -1) })
      else map.delete(id)
      continue
    }
    const left = { ...original, end: relPos(text, start, -1) }
    const right = { ...original, start: relPos(text, end, 0) }
    const rightId = newReviewId()
    splits.push({ id, rightId, original, left, right })
    map.set(id, left)
    map.set(rightId, right)
  }
  return splits
}

// Decoded Y.Map order depends on client IDs. Remove proposed spans before
// restoring any tombstones, with a stable tie-breaker across replicas.
function rejectionOrder(map: Y.Map<ChangeRecord>, ids: string[]) {
  return [...new Set(ids)].sort((a, b) => {
    const x = map.get(a)!
    const y = map.get(b)!
    if (x.type !== y.type) return x.type === 'insert' ? -1 : 1
    return x.ts - y.ts || (a < b ? -1 : a > b ? 1 : 0)
  })
}

// A single visible suggestion can span hidden deletions. Capture the first
// visible character on each side before any rejection collapses the offsets.
// The projection is ordered, with disjoint insertion ranges.
function insertionParts(doc: Y.Doc, targets: Set<string>) {
  const text = doc.getText(TEXT_KEY)
  const parts = new Map<string, InsertPart[]>()
  const changes = resolveReview(doc).changes
  for (const [i, c] of changes.entries()) {
    if (c.type !== 'insert' || !targets.has(c.id)) continue
    const runs: InsertPart[] = []
    let start = c.from
    const append = (end: number) => {
      if (start >= end) return
      runs.push({ at: relPos(text, start, 0), text: c.text.slice(start - c.from, end - c.from) })
      start = end
    }
    for (let j = i + 1; j < changes.length && changes[j]!.from < c.to; j++) {
      if (changes[j]!.type === 'delete') append(changes[j]!.from)
    }
    append(c.to)
    parts.set(c.id, runs)
  }
  return parts
}

/** Undo the change in the text (remove an insertion, restore a deletion) and drop its record. `undo` collects how to take it back. */
export function rejectChanges(doc: Y.Doc, ids: readonly string[] | 'all', origin?: unknown, undo?: DecisionUndo[]): string[] {
  const map = changesMap(doc)
  const ytext = doc.getText(TEXT_KEY)
  const targets = ids === 'all' ? [...map.keys()] : [...new Set(ids)].filter(id => map.has(id))
  const parts = undo && targets.some(id => map.get(id)?.type === 'insert') ? insertionParts(doc, new Set(targets)) : undefined
  doc.transact(transaction => {
    const partial = targets.length < map.size
    for (const id of rejectionOrder(map, targets)) {
      const rec = map.get(id)
      if (!rec) continue
      if (rec.type === 'insert') {
        const from = resolvePos(ytext, rec.start)
        const to = resolvePos(ytext, rec.end)
        if (from !== null && to !== null && to > from) {
          const runs = parts?.get(id)
          if (runs) undo?.push({ kind: 'reinsert', id, rec, parts: runs })
          ytext.delete(from, to - from)
        }
      } else {
        const start = restoreDeletion(transaction, ytext, rec)
        if (start !== null) {
          const splits = partial ? separateRestored(ytext, start, rec.text.length) : []
          undo?.push({ kind: 'redelete', id, rec, start: relPos(ytext, start, 0), splits })
        }
      }
      map.delete(id)
    }
    pruneEmptyInsertions(doc)
  }, origin)
  return targets
}

/**
 * Take back an accept or reject (`undo` from `acceptChanges`/`rejectChanges`),
 * newest first. Parts that no longer fit (the text was edited since) are
 * skipped. Returns how many changes came back.
 */
export function undoDecision(doc: Y.Doc, undo: readonly DecisionUndo[], origin?: unknown): number {
  const map = changesMap(doc)
  const ytext = doc.getText(TEXT_KEY)
  let count = 0
  doc.transact(transaction => {
    for (const u of [...undo].reverse()) {
      if (map.has(u.id)) continue
      if (u.kind === 'record') {
        map.set(u.id, u.rec)
      } else if (u.kind === 'reinsert') {
        // Never fold intervening edits into another author's suggestion.
        const anchors = u.parts.map(part => part.at)
        const batch = positions(ytext, anchors)
        const from = batch.at(anchors[0]!)
        if (from === null || anchors.some(at => batch.at(at) !== from || !tombstoneAt(transaction, ytext, at))) continue
        let end = from
        for (const part of u.parts) {
          restoreAt(transaction, ytext, part.at, part.text, false)
          end += part.text.length
        }
        map.set(u.id, { ...u.rec, start: relPos(ytext, from, 0), end: relPos(ytext, end, -1) })
      } else {
        const from = resolvePos(ytext, u.start)
        if (from === null || ytext.toString().slice(from, from + u.rec.text.length) !== u.rec.text) continue
        ytext.delete(from, u.rec.text.length)
        map.set(u.id, u.rec)
        for (const split of u.splits) {
          if (JSON.stringify(map.get(split.id)) !== JSON.stringify(split.left) ||
              JSON.stringify(map.get(split.rightId)) !== JSON.stringify(split.right)) continue
          map.set(split.id, split.original)
          map.delete(split.rightId)
        }
      }
      count++
    }
  }, origin)
  return count
}

/**
 * On a decoded copy, removing disjoint plain insertions leaves exactly the
 * intervening substrings. Refuse this shortcut if deleting a range could
 * change another anchor, split a surrogate, or require restoring content.
 * Keep the sequential Yjs path as the authority for all other documents.
 */
function insertionBase(copy: Y.Doc): string | undefined {
  const map = changesMap(copy)
  const text = copy.getText(TEXT_KEY)
  if (!map.size) return text.toString()
  const records: InsertRecord[] = []
  const anchors: RelPos[] = []
  for (const rec of map.values()) {
    if (rec.type !== 'insert') return
    records.push(rec)
    anchors.push(rec.start, rec.end)
  }
  const batch = positions(text, anchors)
  if (!batch.plain) return
  const value = text.toString()
  if (value.length !== text.length) return // embedded content
  const split = (offset: number) => {
    const c = value.charCodeAt(offset - 1)
    return c >= 0xd800 && c <= 0xdbff
  }
  const ranges = records.map(r => ({ from: batch.at(r.start)!, to: batch.at(r.end)! }))
  ranges.sort((a, b) => a.from - b.from)
  const parts: string[] = []
  let cursor = 0
  for (const { from, to } of ranges) {
    if (from < cursor || to <= from || split(from) || split(to)) return
    parts.push(value.slice(cursor, from))
    cursor = to
  }
  parts.push(value.slice(cursor))
  return parts.join('')
}

/**
 * Reject every tracked change on a throwaway copy solely to read its base
 * text: same text operations and order as rejectChanges, without recording an
 * undo, deleting records one by one, or resolving the start of restored text.
 */
function baseTextOfCopy(copy: Y.Doc): string {
  const simple = insertionBase(copy)
  if (simple !== undefined) return simple
  const map = changesMap(copy)
  const ytext = copy.getText(TEXT_KEY)
  copy.transact(transaction => {
    for (const id of rejectionOrder(map, [...map.keys()])) {
      const rec = map.get(id)
      if (!rec) continue
      if (rec.type === 'insert') {
        const from = resolvePos(ytext, rec.start)
        const to = resolvePos(ytext, rec.end)
        if (from !== null && to !== null && to > from) ytext.delete(from, to - from)
      } else {
        restoreAt(transaction, ytext, rec.at, rec.text, false)
      }
    }
  })
  return ytext.toString()
}

function copyFromState(state: Uint8Array): Y.Doc {
  const copy = new Y.Doc({ gc: false })
  Y.applyUpdate(copy, state)
  return copy
}

/** The text with every tracked change rejected (the base the suggestions apply to). Leaves `doc` untouched. */
export function baseText(doc: Y.Doc): string {
  const copy = copyFromState(Y.encodeStateAsUpdate(doc))
  try {
    return baseTextOfCopy(copy)
  } finally {
    copy.destroy()
  }
}

// Pure deletions (including accepting a suggestion) leave client clocks
// unchanged. A snapshot also captures the delete set.
const baseTextCache = new WeakMap<Y.Doc, { snapshot: Y.Snapshot; text: string }>()

/** Drop insertion records whose text is gone entirely. */
export function pruneEmptyInsertions(doc: Y.Doc): void {
  const map = changesMap(doc)
  const ytext = doc.getText(TEXT_KEY)
  const anchors: RelPos[] = []
  map.forEach(r => { if (r.type === 'insert') anchors.push(r.start, r.end) })
  if (!anchors.length) return
  // Removing map entries does not move any text positions.
  const batch = positions(ytext, anchors)
  map.forEach((rec, id) => {
    if (rec.type !== 'insert') return
    const from = batch.at(rec.start)
    const to = batch.at(rec.end)
    if (from === null || to === null || to <= from) map.delete(id)
  })
}

/** One change, as CodeMirror's `iterChanges` reports it, in old-document positions. */
export type TextEdit = { fromA: number; toA: number; insert: string }

/**
 * Apply a user's own edit to the Y.Text *as tracked changes*, text and records
 * in one transaction (one update, so the server can check it as a whole).
 * `edits` are one change set: ascending and non-overlapping, in positions of
 * the document before the edit, which must equal the Y.Text now.
 *
 * Deleted text that was someone's tracked insertion simply vanishes; other
 * deleted text becomes a deletion record anchored to the tombstone of its first
 * character. Adjacent edits by the same person merge: typing a word yields one
 * insertion, and backspacing over a sentence one deletion.
 */
export function applyTrackedEdits(doc: Y.Doc, edits: readonly TextEdit[], userId: string, now: number, origin?: unknown): void {
  const map = changesMap(doc)
  const ytext = doc.getText(TEXT_KEY)
  doc.transact(transaction => {
    // Review state before the edit, in the same (old) positions as `edits`.
    const projection = projectReview(doc)
    const before = projection.review.changes
    const text = projection.review === EMPTY_REVIEW ? ytext.toString() : projection.text
    const inserts = before.filter(c => c.type === 'insert')
    const ownDeletes = before.filter(c => c.type === 'delete' && c.userId === userId)
    const consumed = new Set<string>()
    let adj = 0

    for (const e of edits) {
      const at = e.fromA + adj
      if (e.toA > e.fromA) {
        // A visible offset can hide several authors' deletions. Only coalesce
        // adjacent runs in physical document order, never across a foreign one.
        const anchors = before.filter(d => d.type === 'delete' && !consumed.has(d.id) && d.from >= e.fromA && d.from <= e.toA)
        const overlapping = inserts.filter(i => i.to > e.fromA && i.from < e.toA)
        const points = new Set([e.fromA, e.toA])
        for (const i of overlapping) {
          points.add(Math.max(i.from, e.fromA))
          points.add(Math.min(i.to, e.toA))
        }
        for (const a of anchors) points.add(a.from)
        const sorted = [...points].sort((a, b) => a - b)
        const runs: { at: RelPos; text: string }[] = []
        let run: typeof runs[number] | undefined
        const append = (pos: RelPos, part: string) => {
          if (!run) runs.push(run = { at: pos, text: '' })
          run.text += part
        }
        const groups = new Map<number, { id: string; rec: DeleteRecord }[]>()
        for (const a of anchors) {
          const rec = map.get(a.id)
          if (rec?.type !== 'delete') continue
          const group = groups.get(a.from) ?? []
          group.push({ id: a.id, rec })
          groups.set(a.from, group)
        }
        for (const group of groups.values()) {
          if (group.length < 2) continue
          const ranked = new Map<Y.Item, number>()
          for (const { rec } of group) tombstoneAt(transaction, ytext, rec.at)
          for (let item = ytext._start; item; item = item.right) {
            if (item.deleted) ranked.set(item, ranked.size)
          }
          const rank = (r: DeleteRecord) => ranked.get(tombstoneAt(transaction, ytext, r.at)!) ?? Infinity
          group.sort((x, y) => rank(x.rec) - rank(y.rec) || x.rec.ts - y.rec.ts || x.id.localeCompare(y.id))
        }
        for (const [k, a] of sorted.entries()) {
          for (const { id, rec } of groups.get(a) ?? []) {
            if (rec.userId !== userId) { run = undefined; continue }
            append(rec.at, rec.text)
            consumed.add(id)
            map.delete(id)
          }
          const b = sorted[k + 1]
          if (b !== undefined && !overlapping.some(i => i.from <= a && b <= i.to)) {
            append(relPos(ytext, a + adj, 0), text.slice(a, b))
          }
        }
        ytext.delete(at, e.toA - e.fromA)
        for (const part of runs) map.set(newReviewId(), { type: 'delete', ...part, userId, ts: now })
      }

      // Typing back what you deleted, where it was, restores it instead of adding an insertion.
      if (e.insert && e.toA === e.fromA) {
        const own = ownDeletes.find(d => {
          const rec = map.get(d.id)
          return !consumed.has(d.id) && d.from === e.fromA && rec?.type === 'delete' && rec.text.startsWith(e.insert)
        })
        const rec = own && map.get(own.id)
        if (own && rec?.type === 'delete' && restoreDeletionPrefix(transaction, ytext, own.id, rec, e.insert.length, at)) {
          adj += e.insert.length
          continue
        }
      }

      if (e.insert) {
        ytext.insert(at, e.insert)
        // A nested proposal must survive a decision on its enclosing author.
        separateRestored(ytext, at, e.insert.length, userId)
        // Own insertions touching the edit grow to cover the new text.
        const touching = inserts.filter(i => i.userId === userId && !consumed.has(i.id) && i.from <= e.toA && e.fromA <= i.to)
        let from = at
        let to = at + e.insert.length
        for (const i of touching) {
          const rec = map.get(i.id)
          if (rec?.type !== 'insert') continue
          const s = resolvePos(ytext, rec.start)
          const t = resolvePos(ytext, rec.end)
          if (s !== null && t !== null && t > s) {
            from = Math.min(from, s)
            to = Math.max(to, t)
          }
        }
        const [keep, ...rest] = touching.map(i => i.id).filter(id => map.has(id))
        for (const id of rest) {
          consumed.add(id)
          map.delete(id)
        }
        const rec = keep ? map.get(keep) : undefined
        const covered = rec?.type === 'insert' && resolvePos(ytext, rec.start) === from && resolvePos(ytext, rec.end) === to
        if (!covered) {
          map.set(keep ?? newReviewId(), { type: 'insert', start: relPos(ytext, from, 0), end: relPos(ytext, to, -1), userId, ts: now })
        }
      }
      adj += e.insert.length - (e.toA - e.fromA)
    }
    pruneEmptyInsertions(doc)
  }, origin)
}

/**
 * Check an update from someone who may only *suggest* (a reviewer): applied to
 * `doc`, it must leave the base text (every suggestion rejected) unchanged,
 * keep comment anchors (the server writes those), and only add or change
 * change records in that person's name. Returns why it is refused, or null.
 * `doc` itself is not modified.
 */
export function checkSuggestionUpdate(doc: Y.Doc, update: Uint8Array, userId: string): string | null {
  // Encode the server document once; the same bytes seed both the copy that
  // receives the update and, on a cache miss, the copy used to reject changes.
  const docState = Y.encodeStateAsUpdate(doc)
  const after = new Y.Doc({ gc: false })
  try {
    Y.applyUpdate(after, docState)
    const commentsBefore = JSON.stringify(commentsMap(after).toJSON())
    const originals = new Map(changesMap(after))
    const recordsBefore = new Map<string, string>()
    changesMap(after).forEach((rec, id) => {
      if (rec.userId !== userId) recordsBefore.set(id, JSON.stringify(rec))
    })
    // Compute the pre-update base on this same decoded state when safe.
    // Never infer permission from the proposed ranges alone.
    const cached = baseTextCache.get(doc)
    let docBase = cached && Y.equalSnapshots(cached.snapshot, Y.snapshot(doc))
      ? cached.text : insertionBase(after)
    const added: { from: number; to: number }[] = []
    const text = after.getText(TEXT_KEY)
    const capture = (e: Y.YTextEvent) => {
      let offset = 0
      for (const op of e.delta) {
        if (op.insert !== undefined) {
          const size = typeof op.insert === 'string' ? op.insert.length : 1
          added.push({ from: offset, to: offset + size })
          offset += size
        } else offset += op.retain ?? 0
      }
    }
    text.observe(capture)
    Y.applyUpdate(after, update)
    text.unobserve(capture)
    if (JSON.stringify(commentsMap(after).toJSON()) !== commentsBefore) return 'Reviewers cannot change comment anchors'
    // Foreign proposals may only split around newly inserted text. Compare
    // each surviving fragment against the old anchors on the updated text.
    const foreign = new Map([...changesMap(after)].filter(([, r]) => r.userId !== userId))
    const denied = 'Reviewers can only suggest changes in their own name'
    for (const [id, raw] of recordsBefore) {
      const rec = originals.get(id)!
      if (JSON.stringify(foreign.get(id)) === raw) { foreign.delete(id); continue }
      if (rec.type !== 'insert') return denied
      const a = resolvePos(text, rec.start)
      const b = resolvePos(text, rec.end)
      if (a === null || b === null) return denied
      if (a >= b && !changesMap(after).has(id)) continue
      const gaps = added.filter(g => g.from < b && g.to > a)
      if (!gaps.length) return denied
      let cursor = a
      let first = true
      for (const gap of [...gaps, { from: b, to: b }]) {
        if (gap.from <= cursor) { cursor = gap.to; continue }
        const part = [...foreign].find(([key, r]) => (!first || key === id) &&
          r.type === 'insert' && r.userId === rec.userId && r.ts === rec.ts &&
          resolvePos(text, r.start) === cursor && resolvePos(text, r.end) === gap.from)
        if (!part) return denied
        foreign.delete(part[0])
        first = false
        cursor = gap.to
      }
    }
    if (foreign.size) return denied
    // Rejecting all suggestions alone cannot detect unattributed text
    // nested inside another author's insertion. Legitimate nested typing
    // has its own range. Restoring original text outside proposals is fine.
    if (added.length && recordsBefore.size) {
      const inserts = resolveReview(after).changes.filter(c => c.type === 'insert')
      const own = inserts.filter(c => c.userId === userId)
      for (const range of inserts) {
        if (range.userId === userId) continue
        for (const edit of added) {
          let cursor = Math.max(range.from, edit.from)
          const end = Math.min(range.to, edit.to)
          if (cursor >= end) continue
          for (const r of own) {
            if (r.from > cursor) break
            cursor = Math.max(cursor, r.to)
          }
          if (cursor < end) return 'Reviewers can only suggest changes; this edit was not tracked'
        }
      }
    }
    // The checks above are done with `after` as applied. Rejecting its changes
    // in place yields the same base text as cloning it once more for baseText().
    const snapshot = Y.snapshot(after)
    const afterBase = baseTextOfCopy(after)
    if (docBase === undefined) {
      const before = copyFromState(docState)
      try {
        docBase = baseTextOfCopy(before)
      } finally {
        before.destroy()
      }
    }
    if (afterBase !== docBase) return 'Reviewers can only suggest changes; this edit was not tracked'
    baseTextCache.set(doc, { snapshot, text: afterBase })
    return null
  } finally {
    after.destroy()
  }
}
