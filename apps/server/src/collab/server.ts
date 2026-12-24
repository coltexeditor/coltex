import { createHash } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { Hocuspocus, type Document, type WebSocketLike } from '@hocuspocus/server'
import crossws from 'crossws/adapters/node'
import * as Y from 'yjs'
import { checkSuggestionUpdate } from '@coltex/review'
import type { ProjectRole } from '@coltex/shared'
import type { Auth } from '../auth/auth.ts'
import type { ProjectService } from '../projects/service.ts'
import { ConflictError } from '../errors.ts'
import { isTextPath } from '../storage/paths.ts'
import type { ProjectStore } from '../storage/types.ts'
import type { DocService } from './docs.ts'
import { applyTextDiff } from './text-diff.ts'
import { ReviewPresenceCache } from './review-presence.ts'

export const COLLAB_PATH = '/api/collab'
/** The Y.Text holding a file's content inside its Yjs document. */
export const TEXT_KEY = 'content'
/** Per-project document for presence and change notifications; never persisted. */
export const PROJECT_DOC = '~project'

type Context = { userId: string; name: string; role: ProjectRole; projectId: string; docId: string }

/**
 * Prefix of the close reason when a reviewer's update is refused (Hocuspocus
 * passes only the reason to clients). The client drops its local copy and
 * reloads the document, so the refused edit isn't sent again.
 */
export const SUGGESTION_REFUSED = 'coltex/suggestion-refused'

/** Origin for changes the server makes (disk sync, uploads), as opposed to clients. */
const SERVER_ORIGIN = Symbol('coltex-server')

const contentHash = (content: string | Uint8Array) => createHash('sha256').update(content).digest('hex')

type PersistState = {
  /** Y.Text changed since the last persisted snapshot. */
  textDirty: boolean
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
  mutate<T>(projectId: string, fn: () => Promise<T>): Promise<T>
  /** A text file was written through the API: push the new content into the live doc, if any. */
  afterWrite(projectId: string, path: string, text: string, expected?: string): Promise<void>
  afterMove(projectId: string, from: string, to: string): Promise<void>
  afterDelete(projectId: string, path: string): Promise<void>
  /** The file tree changed: tell connected clients to refresh. */
  treeChanged(projectId: string): Promise<void>
  /** Disconnect everyone from a project's documents (project deleted). */
  closeProject(projectId: string): void
  /** Disconnect one person from a project (their role changed or was removed); they reconnect with the new role. */
  closeUser(projectId: string, userId: string): void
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
  editDoc<T>(projectId: string, docId: string, userId: string, fn: (doc: Y.Doc) => T): Promise<T>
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
  auth: Auth
  projects: ProjectService
  store: ProjectStore
  docs: DocService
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
  /** Cleared synchronously by any Yjs update, including review-only edits. */
  private readonly saved = new WeakSet<Y.Doc>()
  private readonly persistState = new WeakMap<Y.Doc, PersistState>()
  private readonly reviewPresence = new ReviewPresenceCache()
  private readonly locks = new Map<string, Promise<unknown>>()

  /** Serialise persistence and tree mutations per project. */
  private withLock<T>(projectId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(projectId) ?? Promise.resolve()
    const next = prev.catch(() => {}).then(fn)
    this.locks.set(projectId, next)
    void next.finally(() => {
      if (this.locks.get(projectId) === next) this.locks.delete(projectId)
    }).catch(() => {})
    return next
  }

  constructor(opts: CollabOptions) {
    this.opts = opts
    const { auth, projects, store, docs } = opts

    this.hocuspocus = new Hocuspocus<Context>({
      name: 'coltex-collab',
      quiet: true,
      debounce: opts.debounceMs ?? 2000,
      maxDebounce: opts.maxDebounceMs ?? 10_000,

      onAuthenticate: async ({ documentName, requestHeaders, token, connectionConfig }) => {
        const target = parseName(documentName)
        if (!target) throw new Error('Unknown document')
        // Browsers authenticate with the session cookie on the upgrade request;
        // other clients may pass the cookie string as the provider token.
        const headers = new Headers(requestHeaders)
        if (token && token !== 'cookie') headers.set('cookie', token)
        const session = await auth.api.getSession({ headers })
        if (!session) throw new Error('Sign in required')
        const { role } = await projects.requireAccess(target.projectId, session.user.id, 'viewer')
        if (target.docId !== PROJECT_DOC) {
          const row = await docs.location(target.docId)
          if (!row || row.projectId !== target.projectId) throw new Error('Unknown document')
        }
        // Viewers may follow along but their updates are rejected by the server.
        // Reviewers may write, but only tracked suggestions (checked in beforeSync).
        connectionConfig.readOnly = role === 'viewer' && target.docId !== PROJECT_DOC
        return { userId: session.user.id, name: session.user.name, role, ...target } satisfies Context
      },

      // Send the effective role only to this authenticated session, never via shared Yjs state.
      connected: async ({ connection, context }) => {
        if (context.docId === PROJECT_DOC) connection.sendStateless('coltex/role:' + context.role)
      },

      beforeSync: async ({ context, document, documentName, type, payload }) => {
        // 1 = sync step 2 (a client's pending changes), 2 = update.
        if (context?.role !== 'reviewer' || (type !== 1 && type !== 2)) return
        if (parseName(documentName)?.docId === PROJECT_DOC) return
        const reason = checkSuggestionUpdate(document, payload, context.userId)
        if (reason) throw Object.assign(new Error(reason), { reason: `${SUGGESTION_REFUSED}: ${reason}` })
      },

      onLoadDocument: async ({ document, documentName }) => {
        const target = parseName(documentName)!
        if (target.docId === PROJECT_DOC) return document
        const row = await docs.get(target.docId)
        if (!row) return document
        if (row.state) Y.applyUpdate(document, row.state, SERVER_ORIGIN)
        const disk = (await store.readFile(target.projectId, row.path)).toString('utf8')
        // The file may have changed while nobody had it open (upload, import, AI):
        // reconcile as edits so reconnecting clients merge instead of duplicating.
        const ytext = document.getText(TEXT_KEY)
        if (ytext.toString() !== disk) document.transact(() => applyTextDiff(ytext, disk), SERVER_ORIGIN)
        else if (row.state) this.saved.add(document)
        const state: PersistState = { textDirty: false, textVersion: 0 }
        this.persistState.set(document, state)
        document.on('update', (_update, origin, _doc, transaction) => {
          this.saved.delete(document)
          if (origin === SERVER_ORIGIN) {
            // A server write/reconciliation already matched disk to the new Y.Text.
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
    void this.ws.handleUpgrade(request, socket, head)
    return true
  }

  /** Write a document's text to disk (if changed) and save its Yjs state. Call under the project lock. */
  private async persist(projectId: string, docId: string, document: Y.Doc): Promise<void> {
    const { docs, store, projects } = this.opts
    if (this.saved.has(document)) return
    const row = await docs.location(docId)
    if (!row || row.projectId !== projectId) return // deleted while open
    const info = this.persistState.get(document)
    const textDirty = info?.textDirty ?? true
    const textVersion = info?.textVersion ?? 0
    // Capture both parts of the same revision before awaiting storage, even
    // on metadata saves. An edit during I/O belongs to the next flush.
    const text = document.getText(TEXT_KEY).toString()
    const stateBytes = Y.encodeStateAsUpdate(document)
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
        write = disk.toString('utf8') !== text
        if (!write && info) {
          info.diskHash = contentHash(text)
          info.diskVersion = version && version === await versionOf() ? version : undefined
        }
      }
      if (write) {
        // An open document may outlive its source in external storage.
        await store.writeFile(projectId, row.path, text, { updateOnly: true })
        await projects.touch(projectId)
        if (info) {
          info.diskHash = undefined
          info.diskVersion = undefined
        }
      }
      await docs.saveState(docId, stateBytes)
      if (info && info.textVersion === textVersion) info.textDirty = false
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

  mutate<T>(projectId: string, fn: () => Promise<T>): Promise<T> {
    return this.withLock(projectId, async () => {
      await this.flushUnlocked(projectId)
      return fn()
    })
  }

  async afterWrite(projectId: string, path: string, text: string, expected?: string): Promise<void> {
    if (!isTextPath(path)) return
    const id = await this.opts.docs.findId(projectId, path)
    const document = id && this.hocuspocus.documents.get(`${projectId}/${id}`)
    // A collaborator can type while a linked-file write awaits storage.
    if (document && expected !== undefined && document.getText(TEXT_KEY).toString() !== expected) {
      await this.opts.store.writeFile(projectId, path, document.getText(TEXT_KEY).toString())
      throw new ConflictError('Local changes')
    }
    if (document) document.transact(() => applyTextDiff(document.getText(TEXT_KEY), text), SERVER_ORIGIN)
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

  async editDoc<T>(projectId: string, docId: string, userId: string, fn: (doc: Y.Doc) => T): Promise<T> {
    const connection = await this.hocuspocus.openDirectConnection(`${projectId}/${docId}`, { userId } as Context)
    try {
      let result: T | undefined
      await connection.transact(doc => {
        result = fn(doc)
      })
      return result as T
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

  closeProject(projectId: string): void {
    for (const [name] of this.openDocuments(projectId)) this.hocuspocus.closeConnections(name)
  }

  closeUser(projectId: string, userId: string): void {
    for (const [, document] of this.openDocuments(projectId)) {
      for (const connection of document.getConnections()) {
        if ((connection.context as Context | undefined)?.userId === userId) {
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
    this.hocuspocus.flushPendingStores()
    this.hocuspocus.closeConnections()
  }
}
