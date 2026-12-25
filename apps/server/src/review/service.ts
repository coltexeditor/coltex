import { startTiming, finishTiming } from '../soak-metrics.ts'
import { asc, eq, inArray } from 'drizzle-orm'
import { customAlphabet } from 'nanoid'
import type * as Y from 'yjs'
import {
  TEXT_KEY,
  acceptChanges,
  changesMap,
  commentsMap,
  LineIndex,
  isValidRelPos,
  normalizeRelPos,
  rejectChanges,
  projectReview,
  type resolveReview,
  restoreDecision,
  ReviewConflict,
  guardWithdrawal,
  type DecisionUndo,
} from '@coltex/review'
import type { CommentThread, ProjectRole, ReviewState, TrackChangesState, TrackedChange } from '@coltex/shared'
import type { CollabHooks, DirectWriter } from '../collab/server.ts'
import type { Db } from '../db/client.ts'
import { commentMessages, commentThreads, projects, user } from '../db/schema.ts'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, ReviewUncertainError, reviewStorageError } from '../errors.ts'
import type { HistoryService } from '../history/service.ts'
import type { NotificationService } from '../notifications/service.ts'

const newId = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 16)
const QUOTE_LIMIT = 500
const DELETED_USER = 'Deleted user'

const canModerate = (role: ProjectRole) => role === 'owner' || role === 'editor'
const hasReviewData = (doc: Y.Doc) => changesMap(doc).size > 0 || commentsMap(doc).size > 0

type ResolvedDoc = {
  text: string
  review: ReturnType<typeof resolveReview>
  lines: LineIndex
  comments: Map<string, ReturnType<typeof resolveReview>['comments'][number]>
}

// Only the Yjs projection is reusable. Fetch messages, authors, paths and
// permissions anew. A pure deletion need not advance a client clock.
const projections = new WeakMap<Y.Doc, ResolvedDoc>()
function resolveDocument(doc: Y.Doc): ResolvedDoc | undefined {
  const cached = projections.get(doc)
  if (cached && !doc._transaction) return cached
  if (!hasReviewData(doc)) return
  const start = startTiming()
  const { text, review } = projectReview(doc)
  finishTiming('resolve', start)
  if (!review.changes.length && !review.comments.length) return
  const result = { text, review, lines: new LineIndex(text), comments: new Map(review.comments.map(c => [c.id, c])) }
  if (!doc._transaction) {
    projections.set(doc, result)
    doc.once('beforeTransaction', () => { projections.delete(doc) })
  }
  return result
}

type Actor = { userId: string; role: ProjectRole }
type DecisionActor = Actor & { sessionId: string }

/** How long an accept or reject can be taken back (the toast's Undo). */
const UNDO_TTL_MS = 15 * 60_000
const newUndoId = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 16)
type PendingUndo = { sessionId: string; busy?: boolean; projectId: string; userId: string; decision: 'accept' | 'reject'; at: number; docs: { docId: string; undo: DecisionUndo[] }[] }

/**
 * Comments and tracked changes. Anchors and change records live in each file's
 * Yjs document (see @coltex/review); comment conversations live in Postgres.
 * Every mutation bumps the project's review counter so open editors refresh.
 */
export class ReviewService {
  private readonly db: Db
  private readonly collab: CollabHooks
  private readonly history: HistoryService
  private readonly notifications: NotificationService
  /** Recent decisions, in memory: a restart forgets them (the history still has the state before). */
  private readonly undos = new Map<string, PendingUndo>()

  constructor(deps: { db: Db; collab: CollabHooks; history: HistoryService; notifications: NotificationService }) {
    this.db = deps.db
    this.collab = deps.collab
    this.history = deps.history
    this.notifications = deps.notifications
  }

  async state(projectId: string): Promise<ReviewState> {
    const [project] = await this.db.select({ trackChanges: projects.trackChanges }).from(projects).where(eq(projects.id, projectId))
    if (!project) throw new NotFoundError('Project not found')

    const docs = await this.collab.listDocs(projectId)
    const found = await this.collab.readDocs(
      projectId,
      docs,
      resolveDocument,
      hasReviewData,
    )
    const resolved = new Map<string, ResolvedDoc>()
    for (const d of docs) {
      const r = found.get(d.id)
      if (r) resolved.set(d.id, r)
    }

    const threads = await this.db.select().from(commentThreads).where(eq(commentThreads.projectId, projectId)).orderBy(asc(commentThreads.createdAt))
    const messages = threads.length
      ? await this.db
          .select()
          .from(commentMessages)
          .where(inArray(commentMessages.threadId, threads.map(t => t.id)))
          .orderBy(asc(commentMessages.createdAt))
      : []
    const messagesByThread = new Map<string, typeof messages>()
    for (const m of messages) {
      const list = messagesByThread.get(m.threadId)
      if (list) list.push(m)
      else messagesByThread.set(m.threadId, [m])
    }

    const userIds = new Set<string>()
    for (const t of threads) for (const id of [t.createdBy, t.resolvedBy]) if (id) userIds.add(id)
    for (const m of messages) if (m.userId) userIds.add(m.userId)
    for (const r of resolved.values()) for (const c of r.review.changes) userIds.add(c.userId)
    const names = new Map(
      userIds.size
        ? (await this.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, [...userIds]))).map(u => [u.id, u.name])
        : [],
    )
    const nameOf = (id: string | null) => (id && names.get(id)) || DELETED_USER

    const paths = new Map(docs.map(d => [d.id, d.path]))
    const changes: TrackedChange[] = []
    for (const [docId, r] of resolved) {
      for (const c of r.review.changes) {
        changes.push({
          id: c.id,
          docId,
          path: paths.get(docId)!,
          type: c.type,
          // An insertion that starts with a line break belongs to the line it adds.
          line: r.lines.lineAt(c.type === 'insert' ? c.from + (c.text.match(/^\n*/)?.[0].length ?? 0) : c.from),
          text: c.text,
          userId: c.userId,
          name: nameOf(c.userId),
          at: new Date(c.ts).toISOString(),
        })
      }
    }

    const out: CommentThread[] = threads.map(t => {
      const r = resolved.get(t.docId)
      const anchor = r?.comments.get(t.id)
      return {
        id: t.id,
        docId: t.docId,
        path: paths.get(t.docId) ?? '',
        line: anchor && r ? r.lines.lineAt(anchor.from) : null,
        quote: anchor && r ? r.text.slice(anchor.from, Math.min(anchor.to, anchor.from + QUOTE_LIMIT)) : '',
        createdBy: t.createdBy,
        createdAt: t.createdAt.toISOString(),
        resolved: t.resolvedAt ? { by: t.resolvedBy, name: nameOf(t.resolvedBy), at: t.resolvedAt.toISOString() } : null,
        messages: (messagesByThread.get(t.id) ?? []).map(m => ({
          id: m.id,
          userId: m.userId,
          name: nameOf(m.userId),
          content: m.content,
          createdAt: m.createdAt.toISOString(),
          editedAt: m.editedAt?.toISOString() ?? null,
        })),
      }
    })

    return {
      trackChanges: project.trackChanges,
      threads: out,
      changes,
      users: Object.fromEntries(names),
    }
  }

  async setTrackChanges(projectId: string, state: TrackChangesState): Promise<TrackChangesState> {
    const value = { everyone: state.everyone, users: [...new Set(state.users)] }
    await this.db.update(projects).set({ trackChanges: value }).where(eq(projects.id, projectId))
    await this.collab.reviewChanged(projectId)
    return value
  }

  private async requireDoc(projectId: string, docId: string): Promise<void> {
    const docs = await this.collab.listDocs(projectId)
    if (!docs.some(d => d.id === docId)) throw new NotFoundError('File not found')
  }

  async createThread(
    projectId: string,
    actor: Actor & DirectWriter,
    body: { docId: string; start: Record<string, unknown>; end: Record<string, unknown>; content: string },
  ): Promise<string> {
    await this.requireDoc(projectId, body.docId)
    const id = newId()
    // Anchor first: if the positions are invalid nothing is stored.
    const ok = await this.collab.editDoc(projectId, body.docId, actor, doc => {
      const ytext = doc.getText(TEXT_KEY)
      if (!isValidRelPos(ytext, body.start) || !isValidRelPos(ytext, body.end)) return false
      commentsMap(doc).set(id, { start: normalizeRelPos(body.start), end: normalizeRelPos(body.end) })
      return true
    })
    if (!ok) throw new BadRequestError('The commented text no longer exists')
    const messageId = newId()
    try {
      await this.db.transaction(async tx => {
        await tx.insert(commentThreads).values({ id, projectId, docId: body.docId, createdBy: actor.userId })
        await tx.insert(commentMessages).values({ id: messageId, threadId: id, userId: actor.userId, content: body.content })
      })
    } catch (err) {
      await this.collab.editDoc(projectId, body.docId, { userId: actor.userId, internal: true }, doc => {
        commentsMap(doc).delete(id)
      }).catch(() => console.error('Review connection cleanup failed'))
      throw err
    }
    await this.collab.reviewChanged(projectId)
    await this.notifications.commentMessage(projectId, actor.userId, { threadId: id, messageId }, body.content)
    return id
  }

  private async thread(projectId: string, threadId: string) {
    const [t] = await this.db.select().from(commentThreads).where(eq(commentThreads.id, threadId))
    if (!t || t.projectId !== projectId) throw new NotFoundError('Comment not found')
    return t
  }

  private async message(threadId: string, messageId: string) {
    const [m] = await this.db.select().from(commentMessages).where(eq(commentMessages.id, messageId))
    if (!m || m.threadId !== threadId) throw new NotFoundError('Message not found')
    return m
  }

  async reply(projectId: string, threadId: string, actor: Actor, content: string): Promise<void> {
    await this.thread(projectId, threadId)
    const messageId = newId()
    await this.db.insert(commentMessages).values({ id: messageId, threadId, userId: actor.userId, content })
    await this.collab.reviewChanged(projectId)
    await this.notifications.commentMessage(projectId, actor.userId, { threadId, messageId }, content, { reply: true })
    // Replying means having read the thread.
    await this.notifications.markSeen(actor.userId, { projectId, threadId })
  }

  async editMessage(projectId: string, threadId: string, messageId: string, actor: Actor, content: string): Promise<void> {
    await this.thread(projectId, threadId)
    const m = await this.message(threadId, messageId)
    if (m.userId !== actor.userId) throw new ForbiddenError('You can only edit your own messages')
    await this.db.update(commentMessages).set({ content, editedAt: new Date() }).where(eq(commentMessages.id, messageId))
    await this.collab.reviewChanged(projectId)
    await this.notifications.commentMessage(projectId, actor.userId, { threadId, messageId }, content, { previous: m.content })
  }

  async deleteMessage(projectId: string, threadId: string, messageId: string, actor: DecisionActor): Promise<void> {
    const t = await this.thread(projectId, threadId)
    const m = await this.message(threadId, messageId)
    if (m.userId !== actor.userId && !canModerate(actor.role)) throw new ForbiddenError('You can only delete your own messages')
    let empty = false
    const minRole = m.userId === actor.userId ? 'viewer' : 'editor'
    await this.collab.editDoc(projectId, t.docId, { ...actor, minRole }, doc => {
      if (empty) commentsMap(doc).delete(threadId)
    }, () => this.db.transaction(async tx => {
      await tx.delete(commentMessages).where(eq(commentMessages.id, messageId))
      const rest = await tx.select({ id: commentMessages.id }).from(commentMessages).where(eq(commentMessages.threadId, threadId)).limit(1)
      empty = rest.length === 0
      if (empty) await tx.delete(commentThreads).where(eq(commentThreads.id, threadId))
    }))
    await this.collab.reviewChanged(projectId)
  }

  async setResolved(projectId: string, threadId: string, actor: Actor, resolved: boolean): Promise<void> {
    const t = await this.thread(projectId, threadId)
    if (t.createdBy !== actor.userId && !canModerate(actor.role)) throw new ForbiddenError('Only editors and the author can resolve comments')
    await this.db
      .update(commentThreads)
      .set(resolved ? { resolvedAt: new Date(), resolvedBy: actor.userId } : { resolvedAt: null, resolvedBy: null })
      .where(eq(commentThreads.id, threadId))
    await this.collab.reviewChanged(projectId)
  }

  async deleteThread(projectId: string, threadId: string, actor: DecisionActor): Promise<void> {
    const t = await this.thread(projectId, threadId)
    if (t.createdBy !== actor.userId && !canModerate(actor.role)) throw new ForbiddenError('Only editors and the author can delete comments')
    const minRole = t.createdBy === actor.userId ? 'viewer' : 'editor'
    await this.collab.editDoc(projectId, t.docId, { ...actor, minRole }, doc => {
      commentsMap(doc).delete(threadId)
    }, async () => {
      await this.db.delete(commentThreads).where(eq(commentThreads.id, threadId))
    })
    await this.collab.reviewChanged(projectId)
  }

  /**
   * Accept or reject tracked changes: the listed ids (in `docId`, or searched
   * across the project), everything in `docId`, or everything. Returns how
   * many changes were decided.
   */
  async decide(projectId: string, actor: DecisionActor, decision: 'accept' | 'reject', target: { docId?: string; ids?: string[] }): Promise<{ count: number; undoId: string | null }> {
    const docs = await this.collab.listDocs(projectId)
    // Reviewers can't decide, except to withdraw (reject) their own suggestions.
    if (!canModerate(actor.role)) {
      if (decision !== 'reject' || !target.ids) throw new ForbiddenError('Only editors can accept or reject changes')
      const ids = target.ids
      for (const d of target.docId ? docs.filter(x => x.id === target.docId) : docs) {
        const foreign = await this.collab.readDoc(projectId, d.id, doc => ids.some(id => {
          const rec = changesMap(doc).get(id)
          return rec !== undefined && rec.userId !== actor.userId
        }), doc => changesMap(doc).size > 0)
        if (foreign) throw new ForbiddenError('Reviewers can only withdraw their own suggestions')
      }
    }
    if (target.docId && !docs.some(d => d.id === target.docId)) throw new NotFoundError('File not found')
    const candidates = target.docId ? docs.filter(d => d.id === target.docId) : docs
    const bulk = !target.ids
    // A bulk decision is a big change: keep the state before it as a version of its own.
    if (bulk && decision === 'reject') await this.history.checkpoint(projectId).catch(reviewStorageError)

    const selected: string[] = []
    for (const d of candidates) {
      const has = await this.collab.readDoc(projectId, d.id, doc => {
        const map = changesMap(doc)
        return target.ids ? target.ids.some(id => map.has(id)) : map.size > 0
      }, doc => changesMap(doc).size > 0)
      if (has) selected.push(d.id)
    }
    this.pruneUndos()
    let count = 0
    let undoId: string | null = null
    let uncertain: ReviewUncertainError | undefined
    if (selected.length) await this.collab.editReviews(projectId, selected, actor, (doc, docId, role) => {
      // Recheck ownership on the exact snapshot used for the decision.
      const reviewer = !canModerate(role) || !canModerate(actor.role)
      if (reviewer && (decision !== 'reject' || !target.ids || target.ids.some(id => {
        const rec = changesMap(doc).get(id)
        return rec && rec.userId !== actor.userId
      }))) throw new ForbiddenError('Reviewers can only withdraw their own suggestions')
      const verify = reviewer ? guardWithdrawal(doc, target.ids!) : undefined
      const undo: DecisionUndo[] = []
      const done = decision === 'accept' ? acceptChanges(doc, target.ids ?? 'all', undefined, undo)
        : rejectChanges(doc, target.ids ?? 'all', undefined, undo)
      verify?.()
      return { docId, undo, count: done.length }
    }, results => {
      count = results.reduce((total, d) => total + d.count, 0)
      const undone = results.filter(d => d.undo.length)
      if (undone.length) {
        undoId = newUndoId()
        this.undos.set(undoId, { projectId, sessionId: actor.sessionId, userId: actor.userId, decision, at: Date.now(), docs: undone })
      }
    }).catch(error => {
      if (!(error instanceof ReviewUncertainError) || !error.applied) throw error
      uncertain = error
    })
    if (count > 0) {
      if (decision === 'reject') this.history.noteChange(projectId, actor.userId, 'review')
      await this.notifyDecision(projectId)
    }
    if (uncertain) {
      if (undoId) uncertain.undoId = undoId
      throw uncertain
    }
    return { count, undoId }
  }

  private async notifyDecision(projectId: string) {
    // Notification failure must not invite a second, unscoped bulk decision.
    try { await this.collab.reviewChanged(projectId) }
    catch { console.error('Review notification failed') }
  }

  invalidate(userId: string, projectId?: string) {
    for (const [id, pending] of this.undos) {
      if (pending.userId === userId && (!projectId || projectId === pending.projectId)) this.undos.delete(id)
    }
  }

  /** Reserve once, then consume only after all documents have been applied. */
  async undoDecision(projectId: string, actor: DecisionActor, undoId: string): Promise<number> {
    this.pruneUndos()
    const pending = this.undos.get(undoId)
    if (!pending || pending.busy || pending.projectId !== projectId || pending.userId !== actor.userId || pending.sessionId !== actor.sessionId) {
      throw new NotFoundError('This can no longer be undone')
    }
    const checkRole = (role: ProjectRole) => {
      if (!canModerate(role) && (pending.decision !== 'reject' ||
          pending.docs.some(d => d.undo.some(u => u.rec.userId !== actor.userId)))) {
        throw new ForbiddenError('Reviewers can only undo their own withdrawals')
      }
    }
    checkRole(actor.role)
    pending.busy = true
    try {
      const docs = new Map(pending.docs.map(d => [d.docId, d.undo]))
      const existing = new Set((await this.collab.listDocs(projectId)).map(d => d.id))
      if ([...docs.keys()].some(id => !existing.has(id))) throw new ConflictError('A reviewed file no longer exists')
      let count = 0
      const validate = () => {
        if (this.undos.get(undoId) !== pending || Date.now() - pending.at > UNDO_TTL_MS) throw new ReviewConflict()
      }
      await this.collab.editReviews(projectId, [...docs.keys()], actor, (doc, id, role) => {
        validate()
        checkRole(role)
        const verify = pending.decision === 'reject' ? guardWithdrawal(doc, docs.get(id)!.map(u => u.id)) : undefined
        const restored = restoreDecision(doc, docs.get(id)!)
        verify?.()
        return restored
      }, results => {
        count = results.reduce((total, n) => total + n, 0)
        this.undos.delete(undoId)
      }, validate).catch(async error => {
        if (error instanceof ReviewUncertainError && error.applied) {
          if (pending.decision === 'reject') this.history.noteChange(projectId, actor.userId, 'review')
          await this.notifyDecision(projectId)
        }
        throw error
      })
      if (pending.decision === 'reject') this.history.noteChange(projectId, actor.userId, 'review')
      await this.notifyDecision(projectId)
      return count
    } finally {
      pending.busy = false
    }
  }

  private pruneUndos(): void {
    const cutoff = Date.now() - UNDO_TTL_MS
    for (const [id, u] of this.undos) if (u.at < cutoff) this.undos.delete(id)
  }
}
