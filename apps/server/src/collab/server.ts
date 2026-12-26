import { setTimeout as sleep } from 'node:timers/promises'
import { liveAccess } from '../auth/live.ts'
import type { Db } from '../db/client.ts'
import { contentHash, SaveJournal } from './journal.ts'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { Hocuspocus, type Document, type WebSocketLike } from '@hocuspocus/server'
import crossws from 'crossws/adapters/node'
import * as Y from 'yjs'
import { startTiming, finishTiming, countSoakEvent, sampleReviewMemory } from '../soak-metrics.ts'
import { checkSuggestionUpdate, changesMap, pinLegacyInsertions, separateUntracked, prepareDecision, DecisionReplica, ReviewConflict } from '@coltex/review'
import type { ProjectRole } from '@coltex/shared'
import type { Auth } from '../auth/auth.ts'
import type { ProjectService } from '../projects/service.ts'
import { ConflictError, ForbiddenError, UnauthorizedError, reviewStorageError } from '../errors.ts'
import { isUtf8 } from 'node:buffer'
import { editableText, encodingError, isTextPath, TextEncodingError } from '../storage/paths.ts'
import type { ProjectStore } from '../storage/types.ts'
import type { DocService } from './docs.ts'
import { applyTextDiff } from './text-diff.ts'
import { ReviewPresenceCache } from './review-presence.ts'

export const COLLAB_PATH = '/api/collab'
/** The Y.Text holding a file's content inside its Yjs document. */
export const TEXT_KEY = 'content'
/** Per-project document for presence and change notifications; never persisted. */
export const PROJECT_DOC = '~project'

type Context = { sessionId: string; expires: number; unwatch?: () => void; revoked?: boolean; userId: string; name: string; role: ProjectRole; projectId: string; docId: string }

/**
 * Prefix of the close reason when a reviewer's update is refused (Hocuspocus
 * passes only the reason to clients). The client drops its local copy and
 * reloads the document, so the refused edit isn't sent again.
 */
export const SUGGESTION_REFUSED = 'coltex/suggestion-refused'

/** Origin for changes the server makes (disk sync, uploads), as opposed to clients. */
const SERVER_ORIGIN = Symbol('coltex-server')

function observeReview(document: Y.Doc) {
  const ytext = document.getText(TEXT_KEY)
  pinLegacyInsertions(document)
  changesMap(document).observe(event => pinLegacyInsertions(document, event.keysChanged))
  // Keep the panel and the stored ranges aligned after untracked
  // typing, offline merges and file reconciliation.
  ytext.observe(event => {
    if (changesMap(document).size) {
      document.transact(() => separateUntracked(document, event))
    }
  })
}

type PersistState = {
  /** Y.Text changed since the last persisted snapshot. */
  textDirty: boolean
  base: string
  staged?: boolean
  /** Bumped on every text change, so an edit during an await keeps persist dirty. */
  textVersion: number
  /** Hash and verified storage version of the last known disk content. */
  diskHash?: string
  diskVersion?: string
}

function parseName(documentName: string): { projectId: string; docId: string } | undefined {
  const [projectId, docId, ...rest] = documentName.split('/')
  if (!projectId || !docId || rest.length) return undefined
  return { projectId, docId }
}

export type DirectWriter = { userId: string } & (
  | { sessionId: string; minRole?: ProjectRole }
  | { authorize: (role: ProjectRole) => Promise<void> }
  | { internal: true }
)

/**
 * The project-facing side of collaboration that file routes call into. Kept
 * as an interface so tests (and future multi-instance setups) can swap it.
 */
export interface CollabHooks {
  /** Write every open document of the project to disk now (before compile/export). */
  flushProject(projectId: string): Promise<void>
  /**
   * Run a file-tree mutation exclusively with document persistence: open docs
   * are flushed first, and no debounced write can land on a path mid-move or
   * resurrect a deleted file.
   */
  mutate<T>(projectId: string, fn: () => Promise<T>, freeze?: boolean): Promise<T>
  removeProject<T>(projectId: string, fn: () => Promise<T>): Promise<T>
  removeFile<T>(projectId: string, path: string, fn: () => Promise<T>): Promise<T>
  withBackup<T>(ids: string[], fn: () => Promise<T>): Promise<T>
  checkReplacement(projectId: string, path: string, content: Buffer): Promise<void>
  afterDeleteFiles(projectId: string, paths: string[]): Promise<void>
  /** A text file was written through the API: push the new content into the live doc, if any. */
  afterWrite(projectId: string, path: string, content: string | Buffer, expected?: string): Promise<void>
  afterMove(projectId: string, from: string, to: string): Promise<void>
  afterDelete(projectId: string, path: string): Promise<void>
  /** The file tree changed: tell connected clients to refresh. */
  treeChanged(projectId: string): Promise<void>
  /** Disconnect everyone from a project's documents (project deleted). */
  closeProject(projectId: string): void
  /** Disconnect one person from a project (their role changed or was removed); they reconnect with the new role. */
  closeUser(projectId: string, userId: string): void
  closeSessions(userId: string, sessionId?: string): void
  /** Review data (comments, tracked changes) changed: tell connected clients to refresh. */
  reviewChanged(projectId: string): Promise<void>
  /** The project's chat changed: tell connected clients to refresh. */
  chatChanged(projectId: string): Promise<void>
  resolveDoc(projectId: string, path: string): Promise<string>
  listDocs(projectId: string): Promise<{ id: string; path: string }[]>
  /**
   * Change a file's live Yjs document (loading it if nobody has it open). Edits
   * reach connected clients and are persisted like theirs; `userId` attributes
   * them in the history.
   */
  editDoc<T>(projectId: string, docId: string, writer: DirectWriter, fn: (doc: Y.Doc) => T, beforeEdit?: () => Promise<void>): Promise<T>
  editReviews<T>(projectId: string, ids: string[], actor: { userId: string; sessionId: string },
    prepare: (doc: Y.Doc, id: string, role: ProjectRole) => T, publish: (results: T[]) => void, validate?: () => void): Promise<void>
  /**
   * Read a file's Yjs document. `filter` sees the persisted state first, so
   * documents without anything of interest are skipped without loading them.
   */
  readDoc<T>(projectId: string, docId: string, fn: (doc: Y.Doc) => T, filter?: (stored: Y.Doc) => boolean): Promise<T | undefined>
  /**
   * Read several documents. Live documents are read from memory; persisted
   * states of offline documents are fetched in bounded batches and filtered
   * before Hocuspocus loads the ones that matched.
   */
  readDocs<T>(projectId: string, docs: readonly { id: string }[], fn: (doc: Y.Doc) => T, filter?: (stored: Y.Doc) => boolean): Promise<Map<string, T>>
}

export type CollabOptions = {
  db: Db
  auth: Auth
  projects: ProjectService
  store: ProjectStore
  docs: DocService
  journalDir: string
  onAccessChanged?: (userId: string, projectId?: string) => void
  /** A user edited a document (for version history attribution). */
  onEdit?: (projectId: string, userId: string) => void
  /** Debounce for writing edits to disk and DB. */
  debounceMs?: number
  maxDebounceMs?: number
}

export class CollabServer implements CollabHooks {
  readonly hocuspocus: Hocuspocus<Context>
  private readonly ws: ReturnType<typeof crossws>
  private readonly opts: CollabOptions
  private readonly journal: SaveJournal
  private readonly deferred = new Map<string, Uint8Array>()
  private readonly receipts = new WeakMap<object, string>()
  private readonly retries = new Map<Y.Doc, NodeJS.Timeout>()
  private readonly sockets = new Set<Duplex>()
  private closing = false
  private barrier?: { token: string; waiting: Set<object>; frozen: Set<object> }
  private pauseAt = 0

  startCountdown(until: number) {
    this.pauseAt = until
    this.notifyUpgrade('coltex/countdown:' + Math.max(0, until - Date.now()))
  }

  notifyUpgrade(message: string) {
    for (const doc of this.hocuspocus.documents.values()) {
      for (const c of doc.getConnections()) c.sendStateless(message)
    }
  }

  pauseEditing() {
    this.pauseAt = 0
    const barrier = { token: crypto.randomUUID(), waiting: new Set<object>(), frozen: new Set<object>() }
    this.barrier = barrier
    for (const document of this.hocuspocus.documents.values()) {
      for (const c of document.getConnections()) {
        if (!c.readOnly && parseName(document.name)?.docId !== PROJECT_DOC) barrier.waiting.add(c)
        c.sendStateless('coltex/pause:' + barrier.token)
      }
    }
    // A closed, unacknowledged connection deliberately remains outstanding.
    return () => this.barrier === barrier && barrier.waiting.size === 0
  }

  resumeEditing() {
    this.barrier = undefined
    this.pauseAt = 0
    this.notifyUpgrade('coltex/resume')
  }

  async flushForUpgrade() {
    const ids = new Set([...this.hocuspocus.documents.keys()].map(name => parseName(name)!.projectId))
    for (const id of ids) await this.flushProject(id)
    if (this.retries.size) throw new Error('Pending document writes')
  }
  private readonly expiry: NodeJS.Timeout
  /** Cleared synchronously by any Yjs update, including review-only edits. */
  private readonly saved = new WeakSet<Y.Doc>()
  private readonly persistState = new WeakMap<Y.Doc, PersistState>()
  private readonly decisionReplica = new DecisionReplica()
  private readonly reviewPresence = new ReviewPresenceCache()
  // A reviewer can bring back competing deletions only in the initial
  // sync reply of a reconnect. Never carry a first-open view forward to
  // later writes or let a second tab inherit a live connection's view.
  private readonly offlineViews = new Map<string, Uint8Array>()
  private readonly handshakes = new WeakMap<object, { snapshot?: Uint8Array; vector?: Map<number, number> }>()
  private viewBytes = 0

  private takeView(key: string) {
    const bytes = this.offlineViews.get(key)
    if (bytes) {
      this.offlineViews.delete(key)
      this.viewBytes -= bytes.length
    }
    return bytes
  }

  private rememberDisconnect(context: Context, name: string, doc: Document) {
    const key = JSON.stringify([context.sessionId, name])
    this.takeView(key)
    if (context.revoked || context.expires <= Date.now() || !this.handshakes.has(context)) return
    if (doc.getConnections().some(c => c.context !== context && c.context?.sessionId === context.sessionId)) return
    // Snapshot at disconnect, including all deletes that arrived while
    // online. Keep both ids and tombstones so unseen text is never claimed.
    const bytes = Y.encodeSnapshot(Y.snapshot(doc))
    if (bytes.length > 8 * 1024 * 1024) return
    this.offlineViews.set(key, bytes)
    this.viewBytes += bytes.length
    while (this.offlineViews.size > 2048 || this.viewBytes > 8 * 1024 * 1024) {
      this.takeView(this.offlineViews.keys().next().value!)
    }
  }

  // Only the documents being journalled pause incoming updates. The
  // connection queue keeps them ordered and unacknowledged until rechecked.
  private readonly reviewWrites = new WeakMap<Y.Doc, Promise<void>>()
  private readonly locks = new Map<string, Promise<unknown>>()

  /** Serialise persistence and tree mutations per project. */
  private withLock<T>(projectId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(projectId) ?? Promise.resolve()
    const queued = startTiming()
    const next = prev.catch(() => {}).then(() => {
      finishTiming('lockWait', queued)
      return fn()
    })
    this.locks.set(projectId, next)
    void next.finally(() => {
      if (this.locks.get(projectId) === next) this.locks.delete(projectId)
    }).catch(() => {})
    return next
  }

  constructor(opts: CollabOptions) {
    this.opts = opts
    const access = liveAccess(opts.db)
    // Long-lived sockets reconnect with their refreshed cookie on expiry.
    this.expiry = setInterval(() => {
      const now = Date.now()
      this.disconnectWhere(c => c.expires <= now)
      void access.reconcile().catch(() => {})
    }, 2000)
    this.expiry.unref()
    this.journal = new SaveJournal(opts.journalDir)
    const { auth, projects, store, docs } = opts

    this.hocuspocus = new Hocuspocus<Context>({
      name: 'coltex-collab',
      quiet: true,
      debounce: opts.debounceMs ?? 2000,
      maxDebounce: opts.maxDebounceMs ?? 7500,

      onAuthenticate: async ({ documentName, requestHeaders, token, connectionConfig }) => {
        if (this.barrier) throw new Error('Maintenance')
        const target = parseName(documentName)
        if (!target) throw new Error('Unknown document')
        // Browsers authenticate with the session cookie on the upgrade request;
        // other clients may pass the cookie string as the provider token.
        const headers = new Headers(requestHeaders)
        if (token && token !== 'cookie') headers.set('cookie', token)
        const session = await auth.api.getSession({ headers }).catch(() => { throw new Error('Session service unavailable') })
        if (!session) throw new Error('Sign in required')
        const { role } = await projects.requireAccess(target.projectId, session.user.id, 'viewer')
        if (target.docId !== PROJECT_DOC) {
          const row = await docs.location(target.docId)
          if (!row || row.projectId !== target.projectId) throw new Error('Unknown document')
          this.journal.checkProject(target.projectId)
          // An authentication refusal reaches the UI with its reason. A load
          // failure alone would leave the provider reconnecting indefinitely.
          if (!this.hocuspocus.documents.has(documentName)) {
            const bytes = await store.readFile(target.projectId, row.path)
            if (!isUtf8(bytes)) {
              // Only this public diagnosis belongs in the provider's auth response.
              const reason = encodingError
              throw Object.assign(new Error(reason), { reason })
            }
          }
        }
        // Viewers may follow along but their updates are rejected by the server.
        // Reviewers may write, but only tracked suggestions (checked in beforeSync).
        connectionConfig.readOnly = role === 'viewer' && target.docId !== PROJECT_DOC
        return { sessionId: session.session.id, expires: session.session.expiresAt.getTime(), userId: session.user.id, name: session.user.name, role, ...target } satisfies Context
      },

      // Send the effective role only to this authenticated session, never via shared Yjs state.
      connected: async ({ connection, context }) => {
        // An invalidation may race the two asynchronous handshake checks.
        const revoke = () => {
          context.revoked = true
          connection.close({ code: 1000, reason: 'coltex/access-changed' })
        }
        context.unwatch = access.watch(context, revoke)
        const role = await projects.requireAccess(context.projectId, context.userId, 'viewer').catch(() => null)
        if (context.revoked || this.barrier || role?.role !== context.role || !await access.active(context).catch(() => false)) return revoke()
        if (context.docId === PROJECT_DOC) connection.sendStateless('coltex/role:' + context.role)
        if (this.pauseAt) connection.sendStateless('coltex/countdown:' + Math.max(0, this.pauseAt - Date.now()))
      },

      onDisconnect: async ({ context, documentName, document }) => {
        context?.unwatch?.()
        if (context?.role === 'reviewer' && context.docId !== PROJECT_DOC) {
          this.rememberDisconnect(context, documentName, document)
        }
      },

      // The client requests a receipt only after the transport has acknowledged its updates.
      // Serialize the clean check with persistence, including a write already in flight.
      onStateless: async ({ connection, documentName, document, payload }) => {
        const barrier = this.barrier
        if (barrier && payload === 'coltex/paused:' + barrier.token && barrier.waiting.delete(connection)) {
          barrier.frozen.add(connection.context)
          return
        }
        const match = /^coltex\/(watch|flush):(\d{1,16})$/.exec(payload)
        const target = parseName(documentName)
        if (!match || !target || target.docId === PROJECT_DOC || connection.readOnly) return
        const id = match[2]!
        this.receipts.set(connection, id)
        await this.withLock(target.projectId, async () => {
          if (this.receipts.get(connection) !== id) return
          if (this.saved.has(document)) {
            this.receipts.delete(connection)
            connection.sendStateless('coltex/saved:' + id)
          } else if (match[1] === 'flush') {
            await this.persist(target.projectId, target.docId, document)
          }
        }).catch(() => {}) // persist already notified this connection and scheduled a retry
      },

      beforeSync: async ({ context, connection, document, documentName, type, payload }) => {
        const reviewer = context?.role === 'reviewer' && context.docId !== PROJECT_DOC
        const handshake = reviewer && this.handshakes.get(context)
        if (reviewer && !handshake) {
          const snapshot = this.takeView(JSON.stringify([context.sessionId, documentName]))
          this.handshakes.set(context, type === 0 && snapshot
            ? { snapshot, vector: Y.decodeStateVector(payload) } : {})
        } else if (handshake) {
          // Consume even an empty reply. Repeating SyncStep1 cannot rearm it.
          this.handshakes.set(context, {})
        }
        // Claims arriving during the asynchronous access check are concurrent.
        const incoming = reviewer && type === 2
          ? Y.decodeStateVector(Y.encodeStateVector(document)) : undefined
        // A failed lookup is not a revoked session. Keep this connection's
        // message queue ordered and unacknowledged until we can verify it.
        if (context?.sessionId && (type === 1 || type === 2)) {
          const deadline = Date.now() + 20000
          let delay = 100
          for (;;) {
            if (context.revoked || context.expires <= Date.now() || this.closing) throw new Error('Session expired')
            const writing = this.reviewWrites.get(document)
            if (writing) {
              await writing
              continue
            }
            let valid: boolean
            try {
              valid = await access.active(context)
            } catch {
              if (Date.now() >= deadline) {
                // A logical close alone does not reattach a multiplexed provider.
                connection.webSocket.close(1013, 'Session service unavailable')
                throw new Error('Session service unavailable')
              }
              await sleep(delay)
              delay = Math.min(1000, delay * 2)
              continue
            }
            // A review may have started while the session lookup was in flight.
            if (this.reviewWrites.has(document)) continue
            if (!valid || context.revoked || context.expires <= Date.now()) {
              connection.close({ code: 1000, reason: 'coltex/access-changed' })
              throw new Error('Session expired')
            }
            break
          }
        }
        if (this.barrier && (type === 1 || type === 2) &&
            (!this.barrier.waiting.size || this.barrier.frozen.has(context) || context.docId === PROJECT_DOC)) {
          throw new Error('Maintenance')
        }
        if (!reviewer || (type !== 1 && type !== 2)) return
        // Yjs v1 empty sync response, no structs and no deletions.
        if (payload.length === 2 && payload[0] === 0 && payload[1] === 0) return
        const start = startTiming()
        let prior: Y.Snapshot | undefined
        const reason = checkSuggestionUpdate(document, payload, context.userId, (client, start, end, claim, record) => {
          const existing = changesMap(document)._map.get(claim)?.id
          if (!existing) return false
          if (incoming) return (incoming.get(existing.client) ?? 0) <= existing.clock
          if (!handshake || !handshake.snapshot || !handshake.vector) return false
          if ((handshake.vector.get(existing.client) ?? 0) > existing.clock ||
              (handshake.vector.get(record.client) ?? 0) <= record.clock) return false
          prior ??= Y.decodeSnapshot(handshake.snapshot)
          return (prior.sv.get(client) ?? 0) >= end &&
            !prior.ds.clients.get(client)?.some(d => d.clock < end && d.clock + d.len > start)
        }, this.decisionReplica)
        finishTiming('permission', start)
        if (reason) throw Object.assign(new Error(reason), { reason: `${SUGGESTION_REFUSED}: ${reason}` })
      },

      onLoadDocument: async ({ document, documentName }) => {
        const target = parseName(documentName)!
        if (target.docId === PROJECT_DOC) return document
        // First-open identity and offline backup reconciliation must publish one shared state.
        return this.withLock(target.projectId, async () => {
          const row = await docs.get(target.docId)
          if (!row || row.projectId !== target.projectId) throw new Error('Unknown document')
          const redo = this.deferred.get(target.docId)
          const initial = redo ?? row.state
          if (initial) Y.applyUpdate(document, initial, SERVER_ORIGIN)
          this.journal.checkProject(target.projectId)
          const bytes = await store.readFile(target.projectId, row.path)
          const disk = editableText(bytes)
          // The file may have changed while nobody had it open (upload, import, AI):
          // reconcile as edits so reconnecting clients merge instead of duplicating.
          const ytext = document.getText(TEXT_KEY)
          observeReview(document)
          const documentWasReconciled = !redo && ytext.toString() !== disk
          if (documentWasReconciled) document.transact(() => applyTextDiff(ytext, disk), SERVER_ORIGIN)
          // A read-only first open must establish the same item ids for every future session.
          if (!redo && (!row.state || documentWasReconciled)) {
            await docs.saveState(target.docId, Y.encodeStateAsUpdate(document))
          }
          if (!redo) this.saved.add(document)
          const state: PersistState = { textDirty: !!redo, staged: !!redo, textVersion: 0, base: contentHash(bytes) }
          this.persistState.set(document, state)
          document.on('update', (_update, origin, _doc, transaction) => {
            this.saved.delete(document)
            if (origin === SERVER_ORIGIN) {
              // A server write/reconciliation already matched disk to the new Y.Text.
              state.base = contentHash(ytext.toString())
              state.textDirty = false
              state.textVersion++
              state.diskHash = undefined
              state.diskVersion = undefined
              return
            }
            if ((transaction.changed as Map<unknown, unknown> | undefined)?.has(ytext)) {
              state.textDirty = true
              state.textVersion++
            }
          })
          return document
        })
      },

      beforeUnloadDocument: async ({ document }) => {
        if (this.retries.has(document)) throw new Error('Waiting for storage recovery')
      },

      onChange: async ({ context, documentName }) => {
        // Server-side changes (disk sync, uploads) have no connection context.
        const target = parseName(documentName)
        if (context?.userId && target && target.docId !== PROJECT_DOC) opts.onEdit?.(target.projectId, context.userId)
      },

      onStoreDocument: async ({ document, documentName }) => {
        const target = parseName(documentName)!
        if (target.docId !== PROJECT_DOC) {
          await this.withLock(target.projectId, () => this.persist(target.projectId, target.docId, document))
            .catch(() => { throw new Error('Document save failed, retrying') })
        }
      },
    })

    this.ws = crossws({
      hooks: {
        open: peer => {
          const connection = this.hocuspocus.handleConnection(
            peer.websocket as unknown as WebSocketLike,
            peer.request as Request,
          )
          ;(peer as unknown as { _hp: typeof connection })._hp = connection
          ;(peer.websocket as unknown as { on?: (e: string, l: () => void) => void }).on?.('pong', () =>
            connection.touch(),
          )
        },
        message: (peer, message) => {
          ;(peer as unknown as { _hp?: { handleMessage(m: Uint8Array): void } })._hp?.handleMessage(message.uint8Array())
        },
        close: (peer, event) => {
          ;(peer as unknown as { _hp?: { handleClose(e: { code?: number; reason?: string }): void } })._hp?.handleClose({
            code: event.code,
            reason: event.reason,
          })
        },
      },
    })
  }

  /** Route WebSocket upgrades for the collaboration path; leave others alone. */
  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    if (!request.url?.startsWith(COLLAB_PATH)) return false
    if (this.closing) { socket.destroy(); return true }
    this.sockets.add(socket)
    socket.once('close', () => this.sockets.delete(socket))
    void this.ws.handleUpgrade(request, socket, head)
    return true
  }

  async recover(): Promise<void> {
    const blocked = await this.journal.recover(this.opts.docs, this.opts.store)
    for (const [id, { projectId, state }] of blocked) {
      this.deferred.set(id, state)
      const connection = await this.hocuspocus.openDirectConnection(projectId + '/' + id)
      this.deferred.delete(id)
      await connection.disconnect()
    }
  }

  private async persist(projectId: string, docId: string, document: Document): Promise<void> {
    if (this.saved.has(document)) return
    const pending = document.getConnections().map(c => [c, this.receipts.get(c)] as const)
    try {
      const start = startTiming()
      const stored = await this.commit(projectId, docId, document)
      finishTiming('commit', start)
      clearTimeout(this.retries.get(document))
      this.retries.delete(document)
      if (!stored) return
      for (const [client, id] of pending) {
        if (id && this.receipts.get(client) === id) {
          this.receipts.delete(client)
          client.sendStateless('coltex/saved:' + id)
        }
      }
    } catch (err) {
      countSoakEvent('saveFailure')
      const code = (err as NodeJS.ErrnoException | null)?.code
      const storage = code === 'ENOSPC' || code === 'EDQUOT' ? 'full' : code === 'EROFS' ? 'readonly' : undefined
      for (const [client, id] of pending) {
        if (!id || this.receipts.get(client) !== id) continue
        // Keep the generic receipt for older clients. Never forward storage paths or raw errors.
        client.sendStateless('coltex/failed:' + id)
        if (storage) client.sendStateless('coltex/storage-' + storage + ':' + id)
      }
      if (!this.closing && !this.retries.has(document)) {
        this.retries.set(document, setTimeout(() => {
          this.retries.delete(document)
          if (this.hocuspocus.documents.get(document.name) !== document) return
          countSoakEvent('saveRetry')
          void this.withLock(projectId, () => this.persist(projectId, docId, document))
            .then(() => this.hocuspocus.unloadDocument(document)).catch(() => {})
        }, 3000).unref())
      }
      throw err
    }
  }

  /** Write a document's text to disk (if changed) and save its Yjs state. Call under the project lock. */
  private async commit(projectId: string, docId: string, document: Y.Doc): Promise<boolean> {
    const { docs, store, projects } = this.opts
    const row = await docs.location(docId)
    if (!row || row.projectId !== projectId) return false // deleted before a delayed store
    const info = this.persistState.get(document)
    const textDirty = info?.textDirty ?? true
    const textVersion = info?.textVersion ?? 0
    // Capture both parts of the same revision before awaiting storage, even
    // on metadata saves. An edit during I/O belongs to the next flush.
    const text = document.getText(TEXT_KEY).toString()
    const encoding = startTiming()
    const stateBytes = Y.encodeStateAsUpdate(document)
    finishTiming('encode', encoding)
    this.saved.add(document)
    const versionOf = async (): Promise<string | undefined> => {
      if (!store.fileVersion) return undefined
      try {
        return (await store.fileVersion(projectId, row.path)) ?? undefined
      } catch {
        // Preserve readFile's error semantics by falling through when a version
        // cannot be read (misspelled/deleted/unreadable files included).
        return undefined
      }
    }
    try {
      const version = !textDirty || info?.diskVersion ? await versionOf() : undefined
      const verified = info && version && version === info.diskVersion
      let write = textDirty
      if (verified && (!textDirty || contentHash(text) === info.diskHash)) {
        write = false
      } else if (!textDirty) {
        const disk = await store.readFile(projectId, row.path)
        write = editableText(disk) !== text
        if (!write && info) {
          info.diskHash = contentHash(text)
          info.diskVersion = version && version === await versionOf() ? version : undefined
        }
      }
      if (write) {
        if (info) {
          await this.journal.stage(projectId, docId, info.base, stateBytes)
          info.staged = true
        }
        // An open document may outlive its source in external storage.
        await store.writeFile(projectId, row.path, text, { updateOnly: true })
        if (info) info.base = contentHash(text)
        await projects.touch(projectId)
        if (info) {
          info.diskHash = undefined
          info.diskVersion = undefined
        }
      }
      const writing = startTiming()
      await docs.saveState(docId, stateBytes)
      finishTiming('saveDatabase', writing)
      if (info?.staged) {
        await this.journal.finish(projectId, docId)
        info.staged = false
      }
      if (info && info.textVersion === textVersion) info.textDirty = false
      return true
    } catch (err) {
      this.saved.delete(document)
      throw err
    }
  }

  private openDocuments(projectId: string): [string, Document][] {
    return [...this.hocuspocus.documents].filter(([name]) => name.startsWith(`${projectId}/`))
  }

  private async flushUnlocked(projectId: string): Promise<void> {
    for (const [name, document] of this.openDocuments(projectId)) {
      const target = parseName(name)
      if (target && target.docId !== PROJECT_DOC) await this.persist(projectId, target.docId, document)
    }
  }

  flushProject(projectId: string): Promise<void> {
    return this.withLock(projectId, () => this.flushUnlocked(projectId))
  }

  mutate<T>(projectId: string, fn: () => Promise<T>, freeze = false): Promise<T> {
    return this.withLock(projectId, async () => {
      this.journal.checkProject(projectId)
      const docs = freeze ? this.openDocuments(projectId).map(([, doc]) => doc) : []
      const gate = Promise.withResolvers<void>()
      for (const doc of docs) this.reviewWrites.set(doc, gate.promise)
      try {
        await this.flushUnlocked(projectId)
        return await fn()
      } finally {
        for (const doc of docs) this.reviewWrites.delete(doc)
        gate.resolve()
      }
    })
  }

  // Explicit owner deletion may be the only way to free space. Do not
  // require an unrelated pending save to succeed before deleting its project.
  removeProject<T>(projectId: string, fn: () => Promise<T>): Promise<T> {
    return this.withLock(projectId, fn)
  }

  // Deletion of an unrelated file must remain possible when the volume is full.
  async removeFile<T>(projectId: string, path: string, fn: () => Promise<T>): Promise<T> {
    return this.withLock(projectId, async () => {
      this.journal.checkProject(projectId)
      const id = await this.opts.docs.findId(projectId, path)
      const doc = id && this.hocuspocus.documents.get(projectId + '/' + id)
      if (doc) await this.persist(projectId, id!, doc)
      const result = await fn()
      if (this.retries.size) void this.flushProject(projectId).catch(() => {})
      return result
    })
  }

  async withBackup<T>(ids: string[], fn: () => Promise<T>): Promise<T> {
    const ordered = [...new Set(ids)].sort()
    const lock = (i: number): Promise<T> => {
      const id = ordered[i]
      if (!id) return fn()
      return this.withLock(id, async () => {
        this.journal.checkProject(id)
        await this.flushUnlocked(id)
        // A closed file may have been replaced through an import or API.
        // Reconcile existing ids before pg_dump just as on first open.
        for (const entry of await this.opts.docs.list(id)) {
          if (this.hocuspocus.documents.has(id + '/' + entry.id)) continue
          const row = await this.opts.docs.get(entry.id)
          if (!row?.state) continue
          const doc = new Y.Doc()
          try {
            Y.applyUpdate(doc, row.state)
            const current = doc.getText(TEXT_KEY)
            const bytes = await this.opts.store.readFile(id, entry.path)
            if (!isUtf8(bytes)) continue
            const text = bytes.toString()
            if (current.toString() !== text) {
              observeReview(doc)
              doc.transact(() => applyTextDiff(current, text), SERVER_ORIGIN)
              await this.opts.docs.saveState(entry.id, Y.encodeStateAsUpdate(doc))
            }
          } finally { doc.destroy() }
        }
        return lock(i + 1)
      })
    }
    return lock(0)
  }

  /** Check before touching storage while mutate holds the document load lock. */
  async checkReplacement(projectId: string, path: string, content: Buffer): Promise<void> {
    if (!isTextPath(path) || isUtf8(content)) return
    const id = await this.opts.docs.findId(projectId, path)
    if (id && this.hocuspocus.documents.has(`${projectId}/${id}`)) throw new TextEncodingError()
  }

  async afterDeleteFiles(projectId: string, paths: string[]): Promise<void> {
    for (const id of await this.opts.docs.removeFiles(projectId, paths)) {
      // The transaction has committed. A broken peer cannot undo it.
      try { this.hocuspocus.closeConnections(`${projectId}/${id}`) }
      catch { console.warn('Deleted document connection cleanup failed', id) }
    }
  }

  async afterWrite(projectId: string, path: string, content: string | Buffer, expected?: string): Promise<void> {
    if (!isTextPath(path)) return
    const id = await this.opts.docs.findId(projectId, path)
    const document = id && this.hocuspocus.documents.get(`${projectId}/${id}`)
    // A collaborator can type while a linked-file write awaits storage.
    if (document && expected !== undefined && document.getText(TEXT_KEY).toString() !== expected) {
      await this.opts.store.writeFile(projectId, path, document.getText(TEXT_KEY).toString())
      throw new ConflictError('Local changes')
    }
    if (document) {
      const text = typeof content === 'string' ? content : editableText(content)
      document.transact(() => applyTextDiff(document.getText(TEXT_KEY), text), SERVER_ORIGIN)
      // Publish ids of server-side replacements before the mutation lock is released.
      await this.persist(projectId, id!, document)
    }
  }

  /** Call inside `mutate`, after the storage move. */
  async afterMove(projectId: string, from: string, to: string): Promise<void> {
    await this.opts.docs.move(projectId, from, to)
    await this.treeChanged(projectId)
  }

  /** Call inside `mutate`, after the storage delete. */
  async afterDelete(projectId: string, path: string): Promise<void> {
    for (const id of await this.opts.docs.remove(projectId, path)) {
      this.hocuspocus.closeConnections(`${projectId}/${id}`)
    }
    await this.treeChanged(projectId)
  }

  treeChanged(projectId: string): Promise<void> {
    return this.bump(projectId, 'treeVersion')
  }

  reviewChanged(projectId: string): Promise<void> {
    return this.bump(projectId, 'reviewVersion')
  }

  chatChanged(projectId: string): Promise<void> {
    return this.bump(projectId, 'chatVersion')
  }

  /** Increment a counter in the project document's `meta` map; clients observe it. */
  private async bump(projectId: string, key: string): Promise<void> {
    const name = `${projectId}/${PROJECT_DOC}`
    // Only notify if someone is connected; don't spin up an empty document.
    if (!this.hocuspocus.documents.has(name)) return
    const connection = await this.hocuspocus.openDirectConnection(name)
    await connection.transact(doc => {
      const meta = doc.getMap('meta')
      meta.set(key, ((meta.get(key) as number | undefined) ?? 0) + 1)
    })
    await connection.disconnect()
  }

  // Pin the entire set before taking the project lock (opening a cold
  // document itself needs that lock). No await separates the last validation
  // from application of all precomputed deltas. Network edits cannot interleave.
  async editReviews<T>(projectId: string, ids: string[], actor: { userId: string; sessionId: string },
    prepare: (doc: Y.Doc, id: string, role: ProjectRole) => T, publish: (results: T[]) => void, validate?: () => void): Promise<void> {
    const { userId } = actor
    const checkAccess = async () => {
      const { role } = await this.opts.projects.requireAccess(projectId, userId, 'reviewer')
      if (!await liveAccess(this.opts.db).active(actor)) throw new UnauthorizedError('Session expired')
      return role
    }
    const connections = new Map<string, Awaited<ReturnType<typeof this.hocuspocus.openDirectConnection>>>()
    try {
      for (const id of ids) {
        connections.set(id, await this.hocuspocus.openDirectConnection(projectId + '/' + id, { userId } as Context))
      }
      const queued = startTiming()
      await this.withLock(projectId, async () => {
        finishTiming('reviewLockWait', queued)
        const locked = startTiming()
        // Finish earlier journal entries before publishing a new group.
        // A previously dirty file can otherwise supersede the new group on replay.
        if (connections.size > 1 || this.journal.hasReviewBatch(projectId)) await this.flushUnlocked(projectId)
        else {
          for (const [id, conn] of connections) {
            if (this.persistState.get(conn.document!)?.staged) await this.persist(projectId, id, conn.document!)
          }
        }
        finishTiming('reviewFlush', locked)
        const checking = startTiming()
        const existing = new Set((await this.listDocs(projectId)).map(d => d.id))
        const role = await checkAccess()
        finishTiming('reviewAccess', checking)
        const plans = [...connections].map(([id, connection]) => {
          const doc = connection.document!
          if (!existing.has(id) || this.hocuspocus.documents.get(projectId + '/' + id) !== doc) throw new ReviewConflict()
          const preparing = startTiming()
          const { update, result } = prepareDecision(doc, copy => {
            finishTiming('reviewReplica', preparing)
            const deciding = startTiming()
            const outcome = prepare(copy, id, role)
            finishTiming('reviewDecision', deciding)
            const encoding = startTiming()
            const state = Y.encodeStateAsUpdate(copy)
            finishTiming('reviewEncode', encoding)
            sampleReviewMemory()
            return { outcome, state }
          }, this.decisionReplica)
          return { id, doc, ...result, update, snapshot: Y.snapshot(doc) }
        })
        const commit = () => {
          const applying = startTiming()
          for (const { doc, update } of plans) {
            this.persistState.get(doc)!.staged = true
            this.saved.delete(doc)
            Y.applyUpdate(doc, update, { source: 'local', context: { userId } })
          }
          publish(plans.map(plan => plan.outcome))
          finishTiming('reviewApply', applying)
        }
        // Even a single acceptance may change only the map. A successful
        // response needs a replayable state before save hooks can defer I/O.
        const gate = Promise.withResolvers<void>()
        const start = startTiming()
        for (const { doc } of plans) this.reviewWrites.set(doc, gate.promise)
        try {
          await this.journal.batch(projectId, plans.map(({ id, doc, state }) =>
            ({ id, previous: this.persistState.get(doc)!.base, state })), async () => {
            finishTiming('reviewStage', start)
            const verifying = startTiming()
            const current = await checkAccess()
            validate?.()
            if (plans.some(p => !Y.equalSnapshots(p.snapshot, Y.snapshot(p.doc)))) throw new ReviewConflict()
            // Upgrades retain the original, stricter checks. After a downgrade
            // prove ownership and base equality on the exact unchanged input.
            if (current !== role && current === 'reviewer') {
              for (const { doc, id } of plans) prepareDecision(doc, copy => prepare(copy, id, current))
            }
            finishTiming('reviewRecheck', verifying)
          }, commit)
        } finally {
          for (const { doc } of plans) this.reviewWrites.delete(doc)
          gate.resolve()
          finishTiming('reviewLockHeld', locked)
          finishTiming(plans.length === 1 ? 'reviewSingle' : 'reviewBatch', start)
        }
      })
    } catch (error) {
      if (error instanceof ReviewConflict) throw new ConflictError(error.message)
      reviewStorageError(error)
    } finally {
      // Each disconnect goes through the normal journal and retry queue.
      const cleanup = startTiming()
      const results = await Promise.allSettled([...connections.values()].map(c => c.disconnect()))
      finishTiming('reviewDisconnect', cleanup)
      if (results.some(r => r.status === 'rejected')) {
        countSoakEvent('reviewCleanupFailure')
        console.error('Review connection cleanup failed')
      }
    }
  }

  async editDoc<T>(projectId: string, docId: string, writer: DirectWriter, fn: (doc: Y.Doc) => T, beforeEdit?: () => Promise<void>): Promise<T> {
    const name = projectId + '/' + docId
    const { userId } = writer
    // Opening a cold document and disconnecting can themselves acquire the
    // project lock. Only hold it for the final checks and the actual edit.
    const connection = await this.hocuspocus.openDirectConnection(name, { userId } as Context)
    try {
      return await this.withLock(projectId, async () => {
        const row = await this.opts.docs.location(docId)
        if (row?.projectId !== projectId || this.hocuspocus.documents.get(name) !== connection.document) {
          throw new ConflictError('The document has changed')
        }
        if (!('internal' in writer)) {
          const required = 'minRole' in writer ? writer.minRole ?? 'viewer' : 'viewer'
          const { role } = await this.opts.projects.requireAccess(projectId, userId, required)
          if ('authorize' in writer) await writer.authorize(role)
          else if (!await liveAccess(this.opts.db).active(writer)) throw new UnauthorizedError('Session expired')
        }
        // A comment deletion commits in Postgres first. Its matching anchor
        // cleanup must finish even if the caller disconnects afterwards.
        if (beforeEdit) await beforeEdit()
        let result!: T
        await connection.transact(doc => { result = fn(doc) })
        return result
      })
    } finally {
      await connection.disconnect()
    }
  }

  async readDocs<T>(projectId: string, docs: readonly { id: string }[], fn: (doc: Y.Doc) => T, filter?: (stored: Y.Doc) => boolean): Promise<Map<string, T>> {
    const out = new Map<string, T>()
    const offline: { id: string }[] = []
    const readLive = (id: string) => {
      const live = this.hocuspocus.documents.get(`${projectId}/${id}`)
      if (!live) return false
      const result = fn(live)
      if (result !== undefined) out.set(id, result)
      return true
    }
    for (const d of docs) if (!readLive(d.id)) offline.push(d)
    if (!offline.length) return out
    if (!filter) {
      for (const d of offline) {
        const connection = await this.hocuspocus.openDirectConnection(`${projectId}/${d.id}`)
        try {
          const result = fn(connection.document!)
          if (result !== undefined) out.set(d.id, result)
        } finally {
          await connection.disconnect()
        }
      }
      return out
    }
    // 1) Ask Postgres for each state's exact digest and size. No state bytes
    // travel yet, and unchanged no-review states can be skipped without decoding.
    const offlineIds = offline.map(d => d.id)
    const summary = new Map<string, { hash: string; size: number }>()
    for (let i = 0; i < offlineIds.length; i += 500) {
      const part = await this.opts.docs.stateSummary(offlineIds.slice(i, i + 500))
      for (const [id, info] of part) summary.set(id, info)
    }
    const skipped: string[] = []
    const toLoad: string[] = []
    const waitingLoads: { id: string; promise: Promise<boolean> }[] = []
    const pending: { id: string; size: number; owner: Extract<ReturnType<ReviewPresenceCache['lookup']>, { kind: 'owner' }> }[] = []
    for (const d of offline) {
      if (readLive(d.id)) continue
      const info = summary.get(d.id)
      if (!info) {
        skipped.push(d.id)
        continue
      }
      const key = `${projectId}/${d.id}:${info.hash}`
      const lookup = this.reviewPresence.lookup(key)
      if (lookup.kind === 'value') {
        if (lookup.value) toLoad.push(d.id)
        else skipped.push(d.id)
      } else if (lookup.kind === 'wait') {
        waitingLoads.push({ id: d.id, promise: lookup.promise })
      } else {
        pending.push({ id: d.id, size: info.size, owner: lookup })
      }
    }

    // 2) Fetch/decode states only for misses, bounded by bytes per query so a
    // batch of very large documents cannot spike memory. Concurrent requests
    // with the same state hash share the owner's in-flight promise.
    const MAX_BATCH_BYTES = 4 * 1024 * 1024
    const MAX_BATCH_DOCS = 50
    let index = 0
    try {
      while (index < pending.length) {
        const chunk: typeof pending = []
        let bytes = 0
        while (index < pending.length && chunk.length < MAX_BATCH_DOCS) {
          const next = pending[index]!
          if (chunk.length > 0 && bytes + next.size > MAX_BATCH_BYTES) break
          chunk.push(next)
          bytes += next.size
          index++
        }
        const states = await this.opts.docs.statesWithHashes(chunk.map(p => p.id))
        for (const item of chunk) {
          // A collaborator may have opened this file while we awaited queries.
          if (readLive(item.id)) {
            // Waiters must read the document too, even if it goes offline
            // before they resume. We learned nothing about the stored bytes.
            item.owner.settle(true)
            continue
          }
          const row = states.get(item.id)
          states.delete(item.id)
          if (!row) {
            item.owner.settle(false)
            skipped.push(item.id)
            continue
          }
          const stored = new Y.Doc()
          let wanted: boolean
          try {
            Y.applyUpdate(stored, row.state)
            wanted = filter(stored)
          } finally {
            stored.destroy()
          }
          // A write may have occurred since the summary query.
          this.reviewPresence.remember(`${projectId}/${item.id}:${row.hash}`, wanted)
          item.owner.settle(wanted)
          if (wanted) toLoad.push(item.id)
          else skipped.push(item.id)
        }
      }
    } catch (err) {
      for (const item of pending) item.owner.fail(err)
      throw err
    }

    // Requests that joined another request's in-flight hash wait for its result.
    if (waitingLoads.length) {
      const results = await Promise.all(waitingLoads.map(async item => {
        const wanted = await item.promise
        return wanted ? item.id : undefined
      }))
      for (let i = 0; i < results.length; i++) {
        const id = results[i]
        if (id) toLoad.push(id)
        else skipped.push(waitingLoads[i]!.id)
      }
    }

    // 3) Only documents with review data load through Hocuspocus (disk
    // reconciliation and live-document precedence stay unchanged).
    for (const id of toLoad) {
      const live = this.hocuspocus.documents.get(`${projectId}/${id}`)
      if (!live) {
        const connection = await this.hocuspocus.openDirectConnection(`${projectId}/${id}`)
        try {
          const result = fn(connection.document!)
          if (result !== undefined) out.set(id, result)
        } finally {
          await connection.disconnect()
        }
      } else {
        const result = fn(live)
        if (result !== undefined) out.set(id, result)
      }
    }
    // Earlier batches may have come online while later batches loaded.
    // Only recheck the live map, never the database or a second Yjs decode.
    for (const id of skipped) readLive(id)
    return out
  }

  async readDoc<T>(projectId: string, docId: string, fn: (doc: Y.Doc) => T, filter?: (stored: Y.Doc) => boolean): Promise<T | undefined> {
    const live = this.hocuspocus.documents.get(`${projectId}/${docId}`)
    if (live) return fn(live)
    if (filter) {
      const row = await this.opts.docs.get(docId)
      if (!row?.state) return undefined
      const stored = new Y.Doc()
      try {
        Y.applyUpdate(stored, row.state)
        if (!filter(stored)) return undefined
      } finally {
        stored.destroy()
      }
    }
    // Load properly so the text is reconciled with the file on disk.
    const connection = await this.hocuspocus.openDirectConnection(`${projectId}/${docId}`)
    try {
      return fn(connection.document!)
    } finally {
      await connection.disconnect()
    }
  }

  deleteJournal(projectId: string) {
    return this.journal.deleteProject(projectId)
  }

  closeProject(projectId: string): void {
    for (const [name] of this.openDocuments(projectId)) this.hocuspocus.closeConnections(name)
  }

  private disconnectWhere(matches: (context: Context) => boolean) {
    for (const document of this.hocuspocus.documents.values()) {
      for (const connection of document.getConnections()) {
        const c = connection.context as Context | undefined
        if (c && matches(c)) {
          c.revoked = true
          connection.close({ code: 1000, reason: 'coltex/access-changed' })
        }
      }
    }
  }

  closeSessions(userId: string, sessionId?: string): void {
    liveAccess(this.opts.db).close(userId, sessionId)
    this.disconnectWhere(c => c.userId === userId && (sessionId === undefined || c.sessionId === sessionId))
    if (sessionId === undefined) this.opts.onAccessChanged?.(userId)
  }

  closeUser(projectId: string, userId: string): void {
    liveAccess(this.opts.db).close(userId, undefined, projectId)
    this.opts.onAccessChanged?.(userId, projectId)
    for (const [, document] of this.openDocuments(projectId)) {
      for (const connection of document.getConnections()) {
        if ((connection.context as Context | undefined)?.userId === userId) {
          connection.context.revoked = true
          connection.close({ code: 1000, reason: 'coltex/access-changed' })
        }
      }
    }
  }

  resolveDoc(projectId: string, path: string): Promise<string> {
    return this.opts.docs.resolve(projectId, path)
  }

  listDocs(projectId: string) {
    return this.opts.docs.list(projectId)
  }

  async close(): Promise<void> {
    this.closing = true
    clearInterval(this.expiry)
    for (const timer of this.retries.values()) clearTimeout(timer)
    this.retries.clear()
    const ids = new Set([...this.hocuspocus.documents.keys()].map(name => parseName(name)!.projectId))
    this.hocuspocus.closeConnections()
    for (const socket of this.sockets) socket.destroy()
    this.hocuspocus.flushPendingStores()
    await Promise.all([...ids].map(id => this.flushProject(id)))
  }
}
