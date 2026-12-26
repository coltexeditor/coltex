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

// A Yjs clock counts UTF-16 code units for strings. Keep runs compact and
// independent of Item splits, garbage collection and visible positions.
type Span = { client: number; clock: number; length: number }
export type InsertRecord = { spans?: Span[]; type: 'insert'; start: RelPos; end: RelPos; userId: string; ts: number }
// Bind a new deletion to its own Y.Map item. Old proposals remain readable.
export type DeleteRecord = { created?: { client: number; clock: number }; spans?: Span[]; type: 'delete'; at: RelPos; text: string; userId: string; ts: number }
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
    return abs?.type === ytext ? Math.min(abs.index, ytext.length) : null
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

export class ReviewConflict extends Error {
  constructor(message = 'Review conflict. The document has changed. Check the current suggestions and try again.') { super(message) }
}

function pushSpan(out: Span[], span: Span) {
  const prev = out.at(-1)
  if (prev && prev.client === span.client && prev.clock + prev.length === span.clock) prev.length += span.length
  else out.push({ ...span })
}

// Read only the requested visible range. A deleted Item is never evidence
// that the character now at its old offset belongs to the same author.
function spansAt(text: Y.Text, start: RelPos, length: number): Span[] {
  if (!length) return []
  const first = Y.createRelativePositionFromJSON(start).item
  if (!first || first.clock >= Y.getState(text.doc!.store, first.client)) throw new ReviewConflict()
  const out: Span[] = []
  const struct = Y.getItem(text.doc!.store, first)
  if (!(struct instanceof Y.Item) || struct.parent !== text) throw new ReviewConflict()
  for (let it: Y.Item | null = struct; it && length; it = it.right) {
    if (it.deleted || !it.countable) continue
    const offset = it === struct ? first.clock - it.id.clock : 0
    const n = Math.min(length, it.length - offset)
    pushSpan(out, { client: it.id.client, clock: it.id.clock + offset, length: n })
    length -= n
  }
  if (length) throw new ReviewConflict()
  return out
}

// Consecutive keystrokes usually alternate between a text item and
// a change-map write. Bridge only the metadata clock, never another
// character, so typing a word does not resend one descriptor per key.
function insertionSpans(text: Y.Text, start: RelPos, length: number) {
  const spans = spansAt(text, start, length)
  if (spans.length < 2) return spans
  const out: Span[] = []
  const map = changesMap(text.doc!)
  for (const span of spans) {
    const prev = out.at(-1)
    if (prev && prev.client === span.client && prev.clock + prev.length + 1 === span.clock &&
        Y.getItem(text.doc!.store, Y.createID(span.client, span.clock - 1)).parent === map) {
      prev.length += 1 + span.length
    } else out.push(span)
  }
  return out
}

function atClock(span: Span): RelPos {
  return { item: { client: span.client, clock: span.clock }, assoc: 0 }
}

function sliceSpans(source: Span[], start: number, length: number) {
  const out: Span[] = []
  for (const span of source) {
    if (start >= span.length) { start -= span.length; continue }
    const n = Math.min(length, span.length - start)
    pushSpan(out, { ...span, clock: span.clock + start, length: n })
    length -= n
    if (!length) break
    start = 0
  }
  return out
}

// Pin old records in memory only. Opening a document must not rewrite it.
const legacySpans = new WeakMap<InsertRecord, Span[]>()

// Inserting inside a run necessarily splits its Y.Item. When both inward
// anchors still identify the original contiguous run there cannot be a gap.
// Never infer ownership from just the clocks of two different items.
function intactRun(text: Y.Text, rec: InsertRecord) {
  if (rec.spans?.length !== 1 || !rec.spans[0] || !rec.start || !rec.end) return false
  const span = rec.spans[0]!
  const a = Y.createRelativePositionFromJSON(rec.start), b = Y.createRelativePositionFromJSON(rec.end)
  if (!a.item || !b.item || a.assoc !== 0 || b.assoc !== -1 ||
      a.item.client !== span.client || b.item.client !== span.client ||
      a.item.clock !== span.clock || b.item.clock !== span.clock + span.length - 1 ||
      !Number.isSafeInteger(span.clock) || span.clock < 0 || !Number.isSafeInteger(span.length) ||
      span.length <= 0 || span.clock >= Y.getState(text.doc!.store, span.client)) return false
  const item = Y.getItem(text.doc!.store, a.item)
  return item instanceof Y.Item && item.parent === text && item.parentSub === null &&
    !item.deleted && !item.redone && item.content instanceof Y.ContentString &&
    b.item.clock < item.id.clock + item.length
}

// Plain edits and offline merges can add characters inside a proposal
// without updating its endpoints. Divide it at every gap in ownership.
export function separateUntracked(doc: Y.Doc, event?: Y.YTextEvent) {
  const map = changesMap(doc)
  const text = doc.getText(TEXT_KEY)
  const records: [string, InsertRecord][] = []
  const anchors: RelPos[] = []
  for (const [id, r] of map) if (r.type === 'insert' && (r.spans || legacySpans.has(r))) {
    if (intactRun(text, r)) continue
    records.push([id, r.spans ? r : { ...r, spans: legacySpans.get(r)! }])
    anchors.push(r.start, r.end)
  }
  const extra = new Map<string, string[]>()
  // Computing a Y.Text delta walks the entire history, including tombstones.
  if (!records.length || (event && !event.delta.some(op => op.insert !== undefined))) return extra
  const batch = positions(text, anchors)
  for (const [id, r] of records) {
    const from = batch.at(r.start), to = batch.at(r.end)
    if (from === null || to === null || to <= from) continue
    const start = Y.createRelativePositionFromJSON(r.start).item
    if (!start || Y.getItem(doc.store, start).redone) continue
    const current = spansAt(text, r.start, to - from)
    if (sameSpans(current, r.spans!)) continue
    const single = r.spans!.length === 1 && r.spans![0]
    if (single && current.every(c => c.client === single.client && c.clock >= single.clock &&
        c.clock + c.length <= single.clock + single.length)) continue
    const owned = new Map<number, Span[]>()
    for (const span of r.spans!) {
      const list = owned.get(span.client) ?? []
      list.push(span)
      owned.set(span.client, list)
    }
    for (const list of owned.values()) list.sort((a, b) => a.clock - b.clock)
    const pieces: { from: number; to: number }[] = []
    let pos = from
    for (const span of current) {
      const matches = owned.get(span.client) ?? []
      let lo = 0, hi = matches.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        const item = matches[mid]!
        if (item.clock + item.length <= span.clock) lo = mid + 1
        else hi = mid
      }
      for (let i = lo; i < matches.length && matches[i]!.clock < span.clock + span.length; i++) {
        const other = matches[i]!
        const a = pos + Math.max(0, other.clock - span.clock)
        const b = pos + Math.min(span.length, other.clock + other.length - span.clock)
        const last = pieces.at(-1)
        if (last && last.to === a) last.to = b
        else pieces.push({ from: a, to: b })
      }
      pos += span.length
    }
    if (pieces.length === 1 && pieces[0]!.from === from && pieces[0]!.to === to) continue
    const ids: string[] = []
    if (!pieces.length) map.delete(id)
    for (const piece of pieces) {
      // Replicas observing the same ordinary insertion must agree on the
      // identity of the right fragment before they exchange map updates.
      const first = sliceSpans(current, piece.from - from, 1)[0]!
      const key = ids.length ? `${id.split('~')[0]}~${first.client.toString(36)}~${first.clock.toString(36)}` : id
      ids.push(key)
      map.set(key, { ...r, start: relPos(text, piece.from, 0), end: relPos(text, piece.to, -1),
        spans: sliceSpans(current, piece.from - from, piece.to - piece.from) })
    }
    extra.set(id, ids)
  }
  return extra
}

function sameSpans(a: Span[], b: Span[]) {
  return a.length === b.length && a.every((s, i) =>
    s.client === b[i]!.client && s.clock === b[i]!.clock && s.length === b[i]!.length)
}

// A legacy range is evidence of its endpoints, not of the authorship of
// intervening edits. A mixed range or text newer than its own map entry is
// ambiguous. A client ID is a clock namespace, never a user ID.
function legacyRange(text: Y.Text, id: string, rec: InsertRecord, length: number) {
  const spans = spansAt(text, rec.start, length)
  const first = Y.createRelativePositionFromJSON(rec.start).item
  const last = Y.createRelativePositionFromJSON(rec.end).item
  const map = changesMap(text.doc!)
  const write = map._map.get(id)?.id
  if (!first || !last || last.client !== first.client || spans.some(s =>
    s.client !== first.client || (write?.client === s.client && s.clock + s.length > write.clock))) {
    throw legacyConflict()
  }
  validateExtensions(text, id, spans)
  return spans
}

function validateExtensions(text: Y.Text, id: string, spans: Span[]) {
  if (spans.length < 2) return
  const map = changesMap(text.doc!)
  // The old client could grow either edge. Reconstruct the order of
  // extensions, keeping the original visible order for splitting and undo.
  // Every run must extend the contiguous interval already accounted for.
  const order = spans.map((_, i) => i).sort((i, j) => spans[i]!.clock - spans[j]!.clock)
  let left = order[0]!, right = left
  for (let i = 1; i < order.length; i++) {
    const index = order[i]!
    if (index === left - 1) left = index
    else if (index === right + 1) right = index
    else throw legacyConflict()
    const prev = spans[order[i - 1]!]!, next = spans[index]!
    const gap = prev.clock + prev.length
    if (gap >= next.clock) throw legacyConflict()
    const item = (clock: number) => Y.getItem(text.doc!.store, Y.createID(prev.client, clock))
    const boundary = item(gap)
    if (boundary.parent !== map || boundary.parentSub !== id) throw legacyConflict()
    // Other proposals can be written between two extensions. Only skip
    // entire outside text runs paired with a different change-map key.
    // The key survives as a tombstone after that proposal is decided.
    for (let cursor = gap + 1; cursor < next.clock;) {
      const other = item(cursor)
      if (other.parent !== text || other.id.clock !== cursor) throw legacyConflict()
      cursor += other.length
      if (cursor >= next.clock) throw legacyConflict()
      const record = item(cursor++)
      if (record.parent !== map || !record.parentSub || record.parentSub === id) throw legacyConflict()
    }
    const end = next.clock + next.length
    if (end >= Y.getState(text.doc!.store, next.client)) throw legacyConflict()
    const extension = item(end)
    if (extension.parent !== map || extension.parentSub !== id) throw legacyConflict()
  }
}

function legacyConflict() {
  return new ReviewConflict('Review conflict. This older suggestion cannot be safely separated from ordinary text. Keep the original and check the source history before editing.')
}

function erasedLegacy(text: Y.Text, key: string, rec: InsertRecord) {
  const start = Y.createRelativePositionFromJSON(rec.start)
  const end = Y.createRelativePositionFromJSON(rec.end)
  const a = start.item, b = end.item
  if (start.assoc < 0 || end.assoc >= 0 || !a || !b || a.client !== b.client) return false
  const store = text.doc!.store
  if ([a, b].some(id => id.clock < 0 || id.clock >= Y.getState(store, id.client))) return false
  const first = Y.getItem(store, a), last = Y.getItem(store, b)
  if (first.parent !== text || !first.deleted || last.parent !== text || !last.deleted) return false
  // Equal visible offsets cannot establish order. Walk the actual deleted
  // items and require the same extension evidence as for visible text.
  const runs: Span[] = []
  for (let it: Y.Item | null = first; it; it = it.right) {
    if (!it.deleted || it.id.client !== a.client) return false
    const clock = it === first ? a.clock : it.id.clock
    const endClock = it === last ? b.clock + 1 : it.id.clock + it.length
    if (endClock <= clock) return false
    pushSpan(runs, { client: a.client, clock, length: endClock - clock })
    if (it === last) {
      try { validateExtensions(text, key, runs) }
      catch (error) {
        if (error instanceof ReviewConflict) return false
        throw error
      }
      return true
    }
  }
  return false
}

// Run on load and on newly arrived map entries. Reading an old document
// must neither upgrade it on disk nor prevent opening a damaged project.
export function pinLegacyInsertions(doc: Y.Doc, ids: Iterable<string> = changesMap(doc).keys()) {
  const map = changesMap(doc)
  const text = doc.getText(TEXT_KEY)
  const entries: [string, InsertRecord][] = []
  for (const id of ids) {
    const rec = map.get(id)
    if (rec?.type === 'insert' && !rec.spans && !legacySpans.has(rec)) entries.push([id, rec])
  }
  if (!entries.length) return
  const batch = positions(text, entries.flatMap(([, rec]) => [rec.start, rec.end]))
  for (const [id, rec] of entries) {
    const from = batch.at(rec.start), to = batch.at(rec.end)
    if (from === null || to === null || to <= from) continue
    try { legacySpans.set(rec, legacyRange(text, id, rec, to - from)) }
    catch (error) { if (!(error instanceof ReviewConflict)) throw error }
  }
}

function checkInsertions(doc: Y.Doc, ids: readonly string[] | 'all') {
  const text = doc.getText(TEXT_KEY), map = changesMap(doc)
  const entries: [string, InsertRecord][] = []
  const anchors: RelPos[] = []
  for (const id of ids === 'all' ? map.keys() : ids) {
    const rec = map.get(id)
    if (rec?.type !== 'insert' || intactRun(text, rec)) continue
    entries.push([id, rec])
    anchors.push(rec.start, rec.end)
  }
  if (!entries.length) return
  const batch = positions(text, anchors)
  for (const [id, rec] of entries) {
    const a = batch.at(rec.start), b = batch.at(rec.end)
    if (a === null || b === null || b < a) throw new ReviewConflict()
    if (!rec.spans && !legacySpans.has(rec)) {
      if (b === a && !erasedLegacy(text, id, rec)) throw legacyConflict()
      if (b > a) legacyRange(text, id, rec, b - a)
    }
  }
}

function copyPins(source: Y.Doc, copy: Y.Doc) {
  const target = changesMap(copy)
  for (const [id, rec] of changesMap(source)) {
    if (rec.type !== 'insert' || rec.spans) continue
    const spans = legacySpans.get(rec)
    const other = target.get(id)
    if (spans && other?.type === 'insert') legacySpans.set(other, spans)
  }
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
type Restored = { start: RelPos; text: string; splits: SplitInsertion[] }
type Trim = { id: string; original: DeleteRecord; pieces: [string, DeleteRecord][] }

// Resolve overlaps by the original Yjs character identity, never by spelling
// or the current visible offset. On rejection an undecided deletion still
// hides the shared characters. On acceptance remove them from all survivors.
function deletionPlan(doc: Y.Doc, selected: Set<string>, accepting = false) {
  const map = changesMap(doc)
  const text = doc.getText(TEXT_KEY)
  type Range = Span & { id: string; rec: DeleteRecord; offset: number }
  const ranges: Range[] = []
  const cuts = new Map<string, { from: number; to: number }[]>()
  // An unrelated damaged deletion must not prevent an insertion decision.
  if (![...selected].some(id => map.get(id)?.type === 'delete')) return new Map<string, DeleteRecord[]>()
  for (const [id, rec] of map) {
    if (rec.type !== 'delete') continue
    if (!rec.at || typeof rec.at !== 'object') throw new ReviewConflict()
    const anchor = Y.createRelativePositionFromJSON(rec.at).item
    if (!anchor || !Number.isSafeInteger(anchor.clock) || anchor.clock < 0 ||
        anchor.clock >= Y.getState(doc.store, anchor.client)) throw new ReviewConflict()
    const first = Y.getItem(doc.store, anchor)
    if (!(first instanceof Y.Item) || first.parent !== text || !first.deleted || !rec.text) throw new ReviewConflict()
    // Legacy records only identify their first character. Never guess that
    // all later clocks belonged to the deletion across historical edits.
    const source = rec.spans ?? [{ client: anchor.client, clock: anchor.clock, length: 1 }]
    let offset = 0
    for (const span of source) {
      const { client, clock, length } = span
      if (!Number.isSafeInteger(client) || !Number.isSafeInteger(clock) || clock < 0 ||
          !Number.isSafeInteger(length) || length < 1 || clock + length > Y.getState(doc.store, client)) throw new ReviewConflict()
      for (let cursor = clock; cursor < clock + length;) {
        const item = Y.getItem(doc.store, Y.createID(client, cursor))
        if (!(item instanceof Y.Item) || item.parent !== text || !item.deleted) throw new ReviewConflict()
        cursor = item.id.clock + item.length
      }
      ranges.push({ client, clock, length, id, rec, offset })
      offset += length
    }
    if (rec.spans && (offset !== rec.text.length || source[0]!.client !== anchor.client ||
      source[0]!.clock !== anchor.clock)) throw new ReviewConflict()
  }
  ranges.sort((a, b) => a.client - b.client || a.clock - b.clock || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const [i, a] of ranges.entries()) {
    for (let j = i + 1; j < ranges.length; j++) {
      const b = ranges[j]!
      if (a.client !== b.client) break
      if (!a.rec.spans && b.clock < a.clock + a.rec.text.length && a.rec.text.length > 1) throw new ReviewConflict()
      if (b.clock >= a.clock + a.length) break
      const n = Math.min(a.clock + a.length - b.clock, b.length)
      const ao = a.offset + b.clock - a.clock
      if (a.id === b.id || a.rec.text.slice(ao, ao + n) !== b.rec.text.slice(b.offset, b.offset + n) ||
          (!a.rec.spans && a.rec.text.length > 1) || (!b.rec.spans && b.rec.text.length > 1)) throw new ReviewConflict()
      const left = selected.has(a.id), right = selected.has(b.id)
      if ((!left && !right) || (accepting && left && right)) continue
      const trimA = accepting ? right : left && !right
      const id = trimA ? a.id : b.id
      const from = trimA ? ao : b.offset
      const list = cuts.get(id) ?? []
      list.push({ from, to: from + n })
      cuts.set(id, list)
    }
  }
  const plan = new Map<string, DeleteRecord[]>()
  for (const [id, list] of cuts) {
    const rec = map.get(id) as DeleteRecord
    const pieces: DeleteRecord[] = []
    let offset = 0
    for (const cut of [...list.sort((a, b) => a.from - b.from), { from: rec.text.length, to: rec.text.length }]) {
      if (cut.from > offset) {
        const spans = sliceSpans(rec.spans!, offset, cut.from - offset)
        pieces.push({ ...rec, spans, at: atClock(spans[0]!), text: rec.text.slice(offset, cut.from) })
      }
      offset = Math.max(offset, cut.to)
    }
    plan.set(id, pieces)
  }
  return plan
}

export type DecisionUndo =
  | { kind: 'record'; id: string; rec: ChangeRecord; visible?: Span[]; trims?: Trim[] }
  | { kind: 'reinsert'; id: string; rec: InsertRecord; parts: InsertPart[] }
  | { kind: 'redelete'; id: string; rec: DeleteRecord; restored: Restored[] }

/** Keep the change: drop its record. Returns the ids that existed; `undo` collects how to take it back. */
export function acceptChanges(doc: Y.Doc, ids: readonly string[] | 'all', origin?: unknown, undo?: DecisionUndo[]): string[] {
  pinLegacyInsertions(doc)
  checkInsertions(doc, ids)
  const map = changesMap(doc)
  const extra = separateUntracked(doc)
  if (ids !== 'all' && extra.size) ids = ids.flatMap(id => extra.get(id) ?? [id])
  const targets = ids === 'all' ? [...map.keys()] : [...new Set(ids)].filter(id => map.has(id))
  const plan = deletionPlan(doc, new Set(targets), true)
  const trims: Trim[] = []
  doc.transact(() => {
    for (const [id, remaining] of plan) {
      const original = map.get(id) as DeleteRecord
      const pieces: [string, DeleteRecord][] = remaining.map((part, i) => [i ? newReviewId() : id, part])
      trims.push({ id, original, pieces })
      map.delete(id)
      for (const [key, part] of pieces) map.set(key, part)
    }
    for (const id of targets) {
      const rec = map.get(id)
      if (rec && undo) {
        if (rec.type === 'insert') {
          const text = doc.getText(TEXT_KEY)
          if (intactRun(text, rec)) {
            undo.push({ kind: 'record', id, visible: rec.spans!, rec })
          } else {
            const a = resolvePos(text, rec.start), b = resolvePos(text, rec.end)
            if (a !== null && b !== null && b > a) {
              const start = relPos(text, a, 0)
              const visible = spansAt(text, start, b - a)
              undo.push({ kind: 'record', id, visible, rec: { ...rec, start, end: relPos(text, b, -1), spans: visible } })
            }
          }
        } else undo.push({ kind: 'record', id, rec, trims: trims.splice(0) })
      }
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
  throw new ReviewConflict()
}

/**
 * Typing back the start of your own deletion, where it was: the first `n`
 * characters are restored (not a new insertion) and the deletion keeps the
 * rest, anchored to the tombstone of its next character. False when the
 * deletion isn't anchored to a tombstone.
 */
function restoreDeletionPrefix(transaction: Y.Transaction, ytext: Y.Text, id: string, rec: DeleteRecord, n: number, index: number): boolean {
  const map = changesMap(ytext.doc!)
  // A second active deletion still hides the shared original. Typing
  // here is a new insertion until that competing decision is resolved.
  if (deletionPlan(ytext.doc!, new Set([id])).has(id)) return false
  const first = tombstoneAt(transaction, ytext, rec.at)
  // The editor put the text at `index`; the restored text must land exactly there.
  if (!first || resolvePos(ytext, rec.at) !== index) return false
  // Advance only through known source spans. Legacy records stay on
  // their original tombstone rather than counting unrelated clocks.
  restoreAt(transaction, ytext, rec.at, rec.text.slice(0, n))
  separateRestored(ytext, index, n)
  const rest = rec.text.slice(n)
  if (!rest) map.delete(id)
  else {
    const spans = rec.spans && sliceSpans(rec.spans, n, rest.length)
    map.set(id, { ...rec, text: rest, ...(spans && { spans, at: atClock(spans[0]!) }) })
  }
  return true
}

// A merged insertion can straddle a deleted character. Never let a
// subsequent rejection consume text restored by an earlier decision.
function separateRestored(text: Y.Text, start: number, length: number, except?: string): SplitInsertion[] {
  const end = start + length
  const map = changesMap(text.doc!)
  const splits: SplitInsertion[] = []
  // The insertion is already present. Only map entries change below, so
  // every foreign endpoint can be resolved on this one text revision.
  const entries: [string, InsertRecord][] = []
  const anchors: RelPos[] = []
  for (const [id, rec] of map) {
    if (rec.type !== 'insert' || rec.userId === except) continue
    entries.push([id, rec])
    anchors.push(rec.start, rec.end)
  }
  if (!entries.length) return splits
  const batch = positions(text, anchors)
  for (const [id, original] of entries) {
    const a = batch.at(original.start)
    const b = batch.at(original.end)
    if (a === null || b === null || a >= end || b <= start) continue
    // The historical map write proves ownership only under its original
    // key. Carry that proof across the split, including a cold reload.
    const spans = original.spans ?? legacySpans.get(original)
    const owned = spans ? { ...original, spans } : original
    if (a >= start || b <= end) {
      // A deleted endpoint can expand when an earlier character comes back.
      if (b > end) map.set(id, { ...owned, start: relPos(text, end, 0) })
      else if (a < start) map.set(id, { ...owned, end: relPos(text, start, -1) })
      else map.delete(id)
      continue
    }
    const left = { ...owned, end: relPos(text, start, -1) }
    const right = { ...owned, start: relPos(text, end, 0) }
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
  pinLegacyInsertions(doc)
  checkInsertions(doc, ids)
  const map = changesMap(doc)
  const ytext = doc.getText(TEXT_KEY)
  const plan = deletionPlan(doc, new Set(ids === 'all' ? map.keys() : ids))
  const extra = separateUntracked(doc)
  if (ids !== 'all' && extra.size) ids = ids.flatMap(id => extra.get(id) ?? [id])
  const targets = ids === 'all' ? [...map.keys()] : [...new Set(ids)].filter(id => map.has(id))
  if (targets.length < map.size && targets.some(id => map.get(id)?.type === 'insert')) {
    const chosen = new Set(targets)
    let selectedEnd = 0, otherEnd = 0
    for (const c of resolveReview(doc).changes) {
      if (c.type !== 'insert') continue
      if (chosen.has(c.id)) {
        if (otherEnd > c.from) throw new ReviewConflict()
        selectedEnd = Math.max(c.to, selectedEnd)
      } else {
        if (selectedEnd > c.from) throw new ReviewConflict()
        otherEnd = Math.max(c.to, otherEnd)
      }
    }
  }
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
        const restored: Restored[] = []
        for (const part of plan.get(id) ?? [rec]) {
          const start = restoreAt(transaction, ytext, part.at, part.text)
          if (start === null) throw new ReviewConflict()
          const splits = partial ? separateRestored(ytext, start, part.text.length) : []
          restored.push({ start: relPos(ytext, start, 0), text: part.text, splits })
        }
        undo?.push({ kind: 'redelete', id, rec, restored })
      }
      map.delete(id)
    }
    pruneEmptyInsertions(doc)
  }, origin)
  return targets
}

function visibleSpans(text: Y.Text, rec: InsertRecord) {
  const a = resolvePos(text, rec.start), b = resolvePos(text, rec.end)
  if (a === null || b === null || b <= a) throw new ReviewConflict()
  return spansAt(text, relPos(text, a, 0), b - a)
}

function sameBytes(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

// A decision often follows a suggestion immediately. Both documents start
// from the same immutable Yjs history. Compare *all* subsequent structs and
// the complete delete set, never just clocks. A full re-encoding can differ
// in how Yjs splits old items after a round trip.
type PendingReplica = {
  copy: Y.Doc
  vector: Uint8Array
  expiry: ReturnType<typeof setTimeout>
  until: number
}

export class DecisionReplica {
  // Two concurrent documents can both submit before either decision runs.
  // Keep only the two newest offers across the entire server for five seconds.
  private readonly pending = new Map<Y.Doc, PendingReplica>()

  private remove(doc: Y.Doc) {
    const entry = this.pending.get(doc)
    if (entry) {
      this.pending.delete(doc)
      clearTimeout(entry.expiry)
    }
    return entry
  }

  offer(doc: Y.Doc, copy: Y.Doc) {
    this.remove(doc)?.copy.destroy()
    if (this.pending.size >= 2) this.remove(this.pending.keys().next().value!)?.copy.destroy()
    const expiry = setTimeout(() => { this.remove(doc)?.copy.destroy() }, 5000)
    expiry.unref?.()
    this.pending.set(doc, { copy, vector: Y.encodeStateVector(doc), expiry, until: performance.now() + 5000 })
  }

  take(doc: Y.Doc) {
    const entry = this.remove(doc)
    if (!entry) return
    const { copy, vector } = entry
    if (performance.now() >= entry.until) {
      copy.destroy()
      return
    }
    if (!doc.store.pendingDs && !doc.store.pendingStructs) {
      try {
        const delta = Y.encodeStateAsUpdate(doc, vector)
        copy.gc = doc.gc
        Y.applyUpdate(copy, delta)
        copy.gc = false
        if (!copy.store.pendingDs && !copy.store.pendingStructs &&
            sameBytes(Y.encodeStateAsUpdate(copy, vector), delta)) return copy
      } catch { /* discard and rebuild from the authoritative state */ }
    }
    copy.destroy()
  }
}

// Yjs transactions coalesce events but do not roll back exceptions. Prepare
// a standalone delta on a disposable replica before touching the live document.
export function prepareDecision<T>(doc: Y.Doc, run: (copy: Y.Doc) => T, replica?: DecisionReplica) {
  const copy = replica?.take(doc) ?? copyFromState(Y.encodeStateAsUpdate(doc))
  try {
    copyPins(doc, copy)
    // State-vector diffs include *every* historical deletion. Only send
    // transactions produced by this decision back to its exact source.
    const updates: Uint8Array[] = []
    copy.on('update', update => updates.push(update))
    const result = run(copy)
    const update = updates.length === 1 ? updates[0]! : Y.mergeUpdates(updates)
    return { result, update }
  } finally {
    copy.destroy()
  }
}

export function undoDecision(doc: Y.Doc, undo: readonly DecisionUndo[], origin?: unknown): number {
  const { update, result } = prepareDecision(doc, copy => restoreDecision(copy, undo))
  Y.applyUpdate(doc, update, origin)
  return result
}

/** Only call on an isolated replica inside prepareDecision. */
export function restoreDecision(doc: Y.Doc, undo: readonly DecisionUndo[]): number {
  const map = changesMap(doc)
  const ytext = doc.getText(TEXT_KEY)
  let count = 0
  doc.transact(transaction => {
    for (const u of [...undo].reverse()) {
      if (map.has(u.id)) throw new ReviewConflict()
      if (u.kind === 'record') {
        if (u.rec.type === 'insert' && (!u.visible || !sameSpans(u.visible, visibleSpans(ytext, u.rec)))) throw new ReviewConflict()
        for (const trim of u.trims ?? []) {
          if (!trim.pieces.length && map.has(trim.id)) throw new ReviewConflict()
          for (const [key, part] of trim.pieces) {
            if (JSON.stringify(map.get(key)) !== JSON.stringify(part)) throw new ReviewConflict()
            map.delete(key)
          }
          map.set(trim.id, trim.original)
        }
        map.set(u.id, u.rec)
      } else if (u.kind === 'reinsert') {
        // Never fold intervening edits into another author's suggestion.
        const anchors = u.parts.map(part => part.at)
        const batch = positions(ytext, anchors)
        const from = batch.at(anchors[0]!)
        if (from === null || anchors.some(at => batch.at(at) !== from || !tombstoneAt(transaction, ytext, at))) throw new ReviewConflict()
        let end = from
        for (const part of u.parts) {
          restoreAt(transaction, ytext, part.at, part.text, false)
          end += part.text.length
        }
        const start = relPos(ytext, from, 0)
        map.set(u.id, { ...u.rec, start, spans: insertionSpans(ytext, start, end - from), end: relPos(ytext, end, -1) })
      } else {
        for (const part of [...u.restored].reverse()) {
          const from = resolvePos(ytext, part.start)
          const first = Y.createRelativePositionFromJSON(part.start).item
          if (from === null || !first || ytext.toString().slice(from, from + part.text.length) !== part.text ||
              !sameSpans(spansAt(ytext, relPos(ytext, from, 0), part.text.length),
                [{ client: first.client, clock: first.clock, length: part.text.length }])) throw new ReviewConflict()
          ytext.delete(from, part.text.length)
          for (const split of part.splits) {
            if (JSON.stringify(map.get(split.id)) !== JSON.stringify(split.left) ||
                JSON.stringify(map.get(split.rightId)) !== JSON.stringify(split.right)) throw new ReviewConflict()
            map.set(split.id, split.original)
            map.delete(split.rightId)
          }
        }
        map.set(u.id, u.rec)
      }
      count++
    }
  })
  let end = 0
  for (const change of resolveReview(doc).changes) {
    if (change.type !== 'insert') continue
    if (change.from < end) throw new ReviewConflict()
    end = change.to
  }
  return count
}

/**
 * On a decoded copy, removing disjoint plain insertions leaves exactly the
 * intervening substrings. Refuse this shortcut if deleting a range could
 * change another anchor, split a surrogate, or require restoring content.
 * Keep the sequential Yjs path as the authority for all other documents.
 */
function insertionBase(copy: Y.Doc, verifyLegacy = false): string | undefined {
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
  const batch = positions(text, anchors, true)
  if (!batch.plain) return
  const value = batch.content
  if (value.length !== text.length) return // embedded content
  const split = (offset: number) => {
    const c = value.charCodeAt(offset - 1)
    return c >= 0xd800 && c <= 0xdbff
  }
  const ranges = records.map(r => ({ from: batch.at(r.start)!, to: batch.at(r.end)! }))
  if (records.some((r, i) => r.spans && ranges[i]!.to > ranges[i]!.from &&
    !sameSpans(r.spans, insertionSpans(text, r.start, ranges[i]!.to - ranges[i]!.from)))) return
  if (verifyLegacy) {
    let i = 0
    for (const [id, r] of map) {
      const { from, to } = ranges[i++]!
      if (r.type !== 'insert' || r.spans || to <= from) continue
      const pinned = legacySpans.get(r)
      if (!pinned) legacyRange(text, id, r, to - from)
      else if (!sameSpans(pinned, spansAt(text, r.start, to - from))) return
    }
  }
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
  checkInsertions(copy, 'all')
  separateUntracked(copy)
  const simple = insertionBase(copy)
  if (simple !== undefined) return simple
  const map = changesMap(copy)
  const ytext = copy.getText(TEXT_KEY)
  const plan = deletionPlan(copy, new Set(map.keys()))
  copy.transact(transaction => {
    for (const id of rejectionOrder(map, [...map.keys()])) {
      const rec = map.get(id)
      if (!rec) continue
      if (rec.type === 'insert') {
        const from = resolvePos(ytext, rec.start)
        const to = resolvePos(ytext, rec.end)
        if (from !== null && to !== null && to > from) ytext.delete(from, to - from)
      } else {
        for (const part of plan.get(id) ?? [rec]) restoreAt(transaction, ytext, part.at, part.text, false)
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
    copyPins(doc, copy)
    return baseTextOfCopy(copy)
  } finally {
    copy.destroy()
  }
}

// Pure deletions (including accepting a suggestion) leave client clocks
// unchanged. A snapshot also captures the delete set.
const baseTextCache = new WeakMap<Y.Doc, { snapshot: Y.Snapshot; text: string }>()

// Server-generated withdrawals can leave an independent ambiguous legacy
// insertion untouched. Protect its entire visible range as ordinary text on
// BOTH sides. Never use this narrower projection to authorize client updates.
export function guardWithdrawal(doc: Y.Doc, ids: readonly string[]) {
  const selected = new Set(ids)
  const protectedRanges = new Map<string, { rec: InsertRecord; spans: Span[] }>()
  for (const [id, rec] of changesMap(doc)) {
    if (selected.has(id) || rec.type !== 'insert' || rec.spans || legacySpans.has(rec)) continue
    protectedRanges.set(id, { rec, spans: visibleSpans(doc.getText(TEXT_KEY), rec) })
  }
  const project = () => {
    // The decision already runs on an isolated replica. Disjoint verified
    // insertions have a read-only projection on both sides of a withdrawal.
    if (!protectedRanges.size) return insertionBase(doc, true) ?? baseText(doc)
    const copy = copyFromState(Y.encodeStateAsUpdate(doc))
    try {
      copyPins(doc, copy)
      for (const [id, { rec, spans }] of protectedRanges) {
        if (changesMap(doc).get(id) !== rec || !sameSpans(spans, visibleSpans(doc.getText(TEXT_KEY), rec))) throw legacyConflict()
        changesMap(copy).delete(id)
      }
      return baseTextOfCopy(copy)
    } finally { copy.destroy() }
  }
  const before = project()
  return () => {
    if (project() !== before) throw new ReviewConflict()
  }
}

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
    if (from !== null && to !== null && to === from && (rec.spans || erasedLegacy(ytext, id, rec))) map.delete(id)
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
    pinLegacyInsertions(doc)
    // Review state before the edit, in the same (old) positions as `edits`.
    separateUntracked(doc)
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
        const runs: { at: RelPos; text: string; spans?: Span[] }[] = []
        let run: typeof runs[number] | undefined
        const append = (pos: RelPos, part: string, spans?: Span[]) => {
          if (!run) runs.push(run = { at: pos, text: '', spans: [] })
          if (spans && run.spans) for (const span of spans) pushSpan(run.spans, span)
          else delete run.spans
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
        const contested = anchors.length && before.filter(c => c.type === 'delete').length > 1
          ? deletionPlan(doc, new Set(changesMap(doc).keys())) : undefined
        for (const [k, a] of sorted.entries()) {
          for (const { id, rec } of groups.get(a) ?? []) {
            if (rec.userId !== userId || contested?.size) { run = undefined; continue }
            append(rec.at, rec.text, rec.spans)
            consumed.add(id)
            map.delete(id)
          }
          const b = sorted[k + 1]
          if (b !== undefined && !overlapping.some(i => i.from <= a && b <= i.to)) {
            const pos = relPos(ytext, a + adj, 0)
            append(pos, text.slice(a, b), spansAt(ytext, pos, b - a))
          }
        }
        ytext.delete(at, e.toA - e.fromA)
        for (const part of runs) {
          const created = { client: doc.clientID, clock: Y.getState(doc.store, doc.clientID) }
          map.set(newReviewId(), { type: 'delete', ...part, userId, ts: now, created })
        }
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
        // Old clients never recorded per-character ownership. Extending
        // their range would silently bless everything in it as tracked.
        const touching = inserts.filter(i => i.userId === userId && !consumed.has(i.id) &&
          i.from <= e.toA && e.fromA <= i.to && map.get(i.id)?.spans)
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
        const start = relPos(ytext, from, 0)
        map.set(keep ?? newReviewId(), { type: 'insert', start, end: relPos(ytext, to, -1),
          spans: insertionSpans(ytext, start, to - from), userId, ts: now })
      }
      adj += e.insert.length - (e.toA - e.fromA)
    }
    pruneEmptyInsertions(doc)
  }, origin)
}

// Consecutive suggestions can reuse an isolated replica. Validation must
// still start from exactly the authoritative bytes, including deletions.
// A different item layout is enough to fall back to a fresh decode.
function validationReplica(doc: Y.Doc, state: Uint8Array, replica?: DecisionReplica) {
  const copy = replica?.take(doc)
  if (!copy) return
  try {
    if (sameBytes(Y.encodeStateAsUpdate(copy), state)) return copy
  } catch { /* discard a replica that cannot be serialized */ }
  copy.destroy()
}

/**
 * Check an update from someone who may only *suggest* (a reviewer): applied to
 * `doc`, it must leave the base text (every suggestion rejected) unchanged,
 * keep comment anchors (the server writes those), and only add or change
 * change records in that person's name. Returns why it is refused, or null.
 * `doc` itself is not modified.
 */
export function checkSuggestionUpdate(doc: Y.Doc, update: Uint8Array, userId: string,
  couldHaveSeen?: (client: number, clock: number, end: number, claim: string, record: Y.ID) => boolean,
  replica?: DecisionReplica): string | null {
  // Encode the server document once; the same bytes seed both the copy that
  // receives the update and, on a cache miss, the copy used to reject changes.
  const docState = Y.encodeStateAsUpdate(doc)
  const verified = validationReplica(doc, docState, replica)
  const after = verified ?? new Y.Doc({ gc: false })
  let offered = false
  try {
    if (!verified) Y.applyUpdate(after, docState)
    copyPins(doc, after)
    pinLegacyInsertions(after)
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
      ? cached.text : insertionBase(after, true)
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
    // Only foreign ranges use insertion gaps. Materializing event.delta
    // otherwise walks the full history for an unused result.
    if (recordsBefore.size) text.observe(capture)
    try { Y.applyUpdate(after, update) }
    finally { if (recordsBefore.size) text.unobserve(capture) }
    if (JSON.stringify(commentsMap(after).toJSON()) !== commentsBefore) return 'Reviewers cannot change comment anchors'
    // Only plain text and JSON change records are part of this protocol.
    // A string projection hides embeds, attributes and unrelated shared roots.
    const invalid = 'Reviewers can only submit plain text suggestions'
    if (after.store.pendingStructs || after.store.pendingDs || text._map.size ||
        [...after.share.keys()].some(k => k !== TEXT_KEY && k !== COMMENTS_KEY && k !== CHANGES_KEY)) return invalid
    const decoded = Y.decodeUpdate(update)
    for (const item of decoded.structs) {
      if (item instanceof Y.Item && !(item.content instanceof Y.ContentString ||
          item.content instanceof Y.ContentAny || item.content instanceof Y.ContentDeleted)) return invalid
    }
    let characters = 0
    for (let item = text._start; item; item = item.right) {
      if (item.deleted) continue
      if (!(item.content instanceof Y.ContentString) || !item.countable) return invalid
      characters += item.content.str.length
    }
    if (text.length !== characters || changesMap(after)._start || commentsMap(after)._start) return invalid
    // State-vector diffs include old tombstones too. Require a fresh map
    // item, its own deletion ranges and (on the server) an earlier view
    // of the shared characters. Two new claims in one update are invalid.
    const claims = new Map<number, { id: string; start: number; end: number }[]>()
    const spansOf = (rec: DeleteRecord) => {
      const anchor = Y.createRelativePositionFromJSON(rec.at).item
      return rec.spans ?? (anchor ? [{ ...anchor, length: 1 }] : [])
    }
    for (const [id, rec] of originals) if (rec.type === 'delete' && changesMap(after).has(id)) {
      for (const span of spansOf(rec)) {
        const list = claims.get(span.client) ?? []
        list.push({ id, start: span.clock, end: span.clock + span.length })
        claims.set(span.client, list)
      }
    }
    for (const [id, rec] of changesMap(after)) {
      if (!rec || typeof rec.userId !== 'string' || !Number.isFinite(rec.ts) ||
          (rec.type !== 'delete' && rec.type !== 'insert')) return invalid
      if (rec.spans !== undefined && (!Array.isArray(rec.spans) || rec.spans.some(s => !s ||
          !Number.isSafeInteger(s.client) || s.client < 0 || !Number.isSafeInteger(s.clock) || s.clock < 0 ||
          !Number.isSafeInteger(s.length) || s.length <= 0))) return invalid
      if (rec.type === 'insert' && (!rec.start || !rec.end)) return invalid
      if (rec.type !== 'delete' || rec.userId !== userId || rec === originals.get(id)) continue
      if (!rec.at || typeof rec.text !== 'string' || !rec.text) return invalid
      for (const span of spansOf(rec)) {
        const list = claims.get(span.client) ?? []
        for (const claim of list) {
          const start = Math.max(span.clock, claim.start)
          const end = Math.min(span.clock + span.length, claim.end)
          if (claim.id === id || start >= end) continue
          const item = changesMap(after)._map.get(id)
          if (!originals.has(claim.id) || originals.has(id) || !rec.spans || !item ||
              rec.created?.client !== item.id.client || rec.created.clock !== item.id.clock ||
              !decoded.ds.clients.get(span.client)?.some(d => d.clock <= span.clock && d.clock + d.len >= span.clock + span.length) ||
              (couldHaveSeen && !couldHaveSeen(span.client, start, end, claim.id, item.id))) return invalid
        }
        list.push({ id, start: span.clock, end: span.clock + span.length })
        claims.set(span.client, list)
      }
    }
    // Foreign proposals may only split around newly inserted text. Compare
    // each surviving fragment against the old anchors on the updated text.
    const foreign = new Map([...changesMap(after)].filter(([, r]) => r.userId !== userId))
    const denied = 'Reviewers can only suggest changes in their own name'
    // A nested edit can split many foreign records. Resolve the original
    // and candidate fragments together, lazily, only when a split is seen.
    let fragments: ReturnType<typeof positions> | undefined
    for (const [id, raw] of recordsBefore) {
      const rec = originals.get(id)!
      if (JSON.stringify(foreign.get(id)) === raw) { foreign.delete(id); continue }
      if (rec.type !== 'insert') return denied
      if (!fragments) {
        const anchors: RelPos[] = []
        for (const r of [...originals.values(), ...foreign.values()]) {
          if (r.type === 'insert' && r.userId !== userId) anchors.push(r.start, r.end)
        }
        fragments = positions(text, anchors)
      }
      const batch = fragments
      const a = batch.at(rec.start)
      const b = batch.at(rec.end)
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
          JSON.stringify(r.spans) === JSON.stringify(rec.spans ?? legacySpans.get(rec)) &&
          batch.at(r.start) === cursor && batch.at(r.end) === gap.from)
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
        copyPins(doc, before)
        docBase = baseTextOfCopy(before)
      } finally {
        before.destroy()
      }
    }
    if (afterBase !== docBase) return 'Reviewers can only suggest changes; this edit was not tracked'
    baseTextCache.set(doc, { snapshot, text: afterBase })
    // Exclude in-place rejection, legacy pins and order-sensitive deletes.
    if (replica && docState.length >= 128 * 1024 && !doc.store.pendingDs && !doc.store.pendingStructs &&
        !decoded.ds.clients.size &&
        [...changesMap(after).values()].every(rec => rec.type === 'insert' && rec.spans) &&
        Y.equalSnapshots(snapshot, Y.snapshot(after))) {
      replica.offer(doc, after)
      offered = true
    }
    return null
  } catch (error) {
    if (error instanceof ReviewConflict) return error.message
    if (error instanceof TypeError || error instanceof RangeError) return 'Invalid suggestion data'
    throw error
  } finally {
    if (!offered) after.destroy()
  }
}
